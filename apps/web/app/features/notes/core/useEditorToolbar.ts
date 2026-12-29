// 编辑器工具栏的视图模型：两套界面共用。
//
// 选区状态（哪些格式开着、哪些命令此刻能用）、标题级别、文字颜色和高亮、上传、插入图片的对话框，
// 以及每种笔记有哪些按钮，都在这里；界面只负责把它们画出来（桌面一排按钮，移动端键盘上方一条可以横向滑动的栏）。
import {
    type CommandArgs,
    type CommandName,
    HIGHLIGHT_COLORS,
    PRESET_SWATCHES,
    type SelectionState,
    swatchColor,
    TEXT_COLORS,
    type ViewMode,
} from '@securenote/editor';
import { useFileDialog } from '@vueuse/core';
import { computed, type Ref, ref, watch } from 'vue';
import { formatShortcut } from '../../../utils/helper/shortcut';
import { useAppColorMode } from '../../shell/core/color-mode';
import { SHORTCUTS } from '../../shell/core/shortcuts';
import { LIBRARY_TEXT } from './texts';

type MarkName = keyof SelectionState['marks'];
type BlockName = keyof SelectionState['blocks'];

/** 一个普通的按钮：点了执行一条编辑器命令。 */
export interface ToolbarButton {
    command: CommandName;
    args?: CommandArgs;
    /** @nuxt/icon 的图标名 */
    icon: string;
    title: string;
    /** 选区处在这种格式里时按钮显示为选中 */
    activeWhen?: MarkName | BlockName;
    /** 编辑器报告这条命令此刻不能执行时按钮不可点 */
    disableWhenUnavailable?: boolean;
    testId: string;
}

export interface ToolbarProps {
    /** 笔记类型 */
    format: Ref<'rich' | 'markdown'>;
    /** 编辑器报告的选区状态。还没有时为 null */
    selection: Ref<SelectionState | null>;
    view: Ref<ViewMode>;
    /** 实例是否启用了附件。未启用时没有上传 */
    attachments: Ref<boolean>;
}

const t = LIBRARY_TEXT.editor.toolbar;

/** 测试标识是命令名换成短横线的写法：tool-bold、tool-inline-math…… */
const button = (
    command: CommandName,
    icon: string,
    title: string,
    extra: Pick<ToolbarButton, 'args' | 'activeWhen' | 'disableWhenUnavailable'> = {},
): ToolbarButton => ({
    command,
    icon,
    title,
    testId: `tool-${command.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`)}`,
    ...extra,
});

/**
 * 按钮分组，按显示的顺序。几个要单独处理的（标题级别、高亮、文字颜色、清除格式、图片、上传）不在里面，
 * 由界面放在对应的组旁边：它们点了要弹出选择，或者只在某种笔记、启用了附件时才有。
 */
export const TOOLBAR_GROUPS = {
    history: [
        button('undo', 'lucide:undo-2', t.undo, { disableWhenUnavailable: true }),
        button('redo', 'lucide:redo-2', t.redo, { disableWhenUnavailable: true }),
    ],
    /** 后面跟着「高亮」 */
    marks: [
        button('bold', 'lucide:bold', t.bold, { activeWhen: 'bold' }),
        button('italic', 'lucide:italic', t.italic, { activeWhen: 'italic' }),
        button('strike', 'lucide:strikethrough', t.strike, { activeWhen: 'strike' }),
        button('code', 'lucide:code', t.code, { activeWhen: 'code' }),
    ],
    lists: [
        button('bulletList', 'lucide:list', t.bulletList, { activeWhen: 'bulletList' }),
        button('orderedList', 'lucide:list-ordered', t.orderedList, { activeWhen: 'orderedList' }),
        button('taskList', 'lucide:list-checks', t.taskList, { activeWhen: 'taskList' }),
        button('blockquote', 'lucide:text-quote', t.blockquote, { activeWhen: 'blockquote' }),
    ],
    /** 后面跟着「图片」和「上传」 */
    inserts: [
        button('codeBlock', 'lucide:square-code', t.codeBlock),
        button('table', 'lucide:table', t.table, { args: { rows: 3, cols: 3, withHeaderRow: true } }),
        button('horizontalRule', 'lucide:minus', t.horizontalRule),
        button('link', 'lucide:link', t.link, { activeWhen: 'link' }),
    ],
    math: [
        button('inlineMath', 'lucide:sigma', t.inlineMath),
        button('blockMath', 'lucide:square-sigma', t.blockMath),
        button('diagram', 'lucide:workflow', t.diagram),
    ],
} as const satisfies Record<string, readonly ToolbarButton[]>;

/** 标题级别的选项：0 是正文。 */
export const HEADING_OPTIONS: readonly { key: number; label: string }[] = [
    { key: 0, label: t.paragraph },
    ...[1, 2, 3, 4].map((level) => ({ key: level, label: t.heading(level) })),
];

export function useEditorToolbar(props: ToolbarProps, exec: (command: CommandName, args?: CommandArgs) => void) {
    const run = (command: CommandName, args?: CommandArgs) => exec(command, args);

    const active = (name: MarkName | BlockName): boolean => {
        const state = props.selection.value;
        if (!state) return false;
        return name in state.marks ? state.marks[name as MarkName] : state.blocks[name as BlockName];
    };
    /** 选区状态还没来时（刚打开）按钮先可用，由编辑器自己决定执行不执行 */
    const can = (command: CommandName): boolean => props.selection.value?.can[command] ?? true;

    const isActive = (item: ToolbarButton): boolean => (item.activeWhen ? active(item.activeWhen) : false);
    const isDisabled = (item: ToolbarButton): boolean => (item.disableWhenUnavailable ? !can(item.command) : false);
    const press = (item: ToolbarButton) => run(item.command, item.args);

    const rich = computed(() => props.format.value === 'rich');
    /** 预览视图里没有光标，格式按钮不起作用 */
    const formatting = computed(() => rich.value || props.view.value !== 'preview');

    // ---------------------------------------------------------------- 标题级别

    const headingLevel = computed(() => props.selection.value?.headingLevel ?? 0);
    const headingLabel = computed(() => (headingLevel.value ? t.heading(headingLevel.value) : t.paragraph));
    function setHeading(level: number): void {
        if (level === 0) run('paragraph');
        else run('heading', { level });
    }

    // ---------------------------------------------------------------- 颜色

    /**
     * 色块和按钮图标的颜色跟着当前的明暗主题，和笔记里显示的一样：
     * 预设用这个主题的那组色值；自定义的在浅色主题下是原色，深色主题下按对比度调整过（@securenote/editor 的 core/colors.ts）
     */
    const { isDark } = useAppColorMode();
    const theme = computed(() => (isDark.value ? 'dark' : 'light'));
    const currentColor = computed(() => props.selection.value?.textColor ?? null);
    const currentHighlight = computed(() => props.selection.value?.highlightColor ?? null);
    const textColorOpen = ref(false);
    const highlightOpen = ref(false);

    /** 文字颜色和高亮的选择面板要用的东西 */
    const colorMenus = computed(() => ({
        text: {
            presets: TEXT_COLORS,
            swatches: PRESET_SWATCHES.text[theme.value],
            labels: t.colors as Record<string, string>,
            current: currentColor.value,
            customLabel: t.customColor,
            noneLabel: t.textColorDefault,
            testId: 'text-color',
        },
        highlight: {
            presets: HIGHLIGHT_COLORS,
            swatches: PRESET_SWATCHES.highlight[theme.value],
            labels: t.highlightColors as Record<string, string>,
            current: currentHighlight.value,
            customLabel: t.customColor,
            noneLabel: t.highlightNone,
            testId: 'highlight',
        },
    }));

    // 按钮上的图标是一支笔：高亮的背景色太淡（浅色主题）或太暗（深色主题），画在图标上看不清，
    // 所以图标用同色系的文字色值（预设的名字两边都有；自定义的按文字颜色调整），面板里的色块才是高亮本来的样子
    const iconStyle = (color: string | null) =>
        color ? { color: swatchColor(color, 'text', theme.value) } : undefined;
    const textColorIcon = computed(() => iconStyle(currentColor.value));
    const highlightIcon = computed(() => iconStyle(currentHighlight.value));

    function pickColor(color: string | null): void {
        run('textColor', { color });
        textColorOpen.value = false;
    }
    function pickHighlight(color: string | null): void {
        run('highlight', { color });
        highlightOpen.value = false;
    }

    // ---------------------------------------------------------------- 上传和图片

    const canUpload = computed(() => props.attachments.value && can('upload'));

    // 系统的文件选择框，可以一次选多个。选完交给编辑器，它逐个调用宿主的上传接口
    const fileDialog = useFileDialog({ multiple: true, reset: true });
    fileDialog.onChange((files) => {
        if (files && files.length > 0) run('upload', { files: Array.from(files) });
    });

    // 图片：对话框里可以上传本机的图片（启用了附件时），也可以填外部图片的地址
    const imageFileDialog = useFileDialog({ multiple: true, reset: true, accept: 'image/*' });
    imageFileDialog.onChange((files) => {
        if (files && files.length > 0) run('upload', { files: Array.from(files) });
    });
    const imageDialog = ref(false);
    const imageUrl = ref('');
    watch(imageDialog, (show) => {
        if (!show) imageUrl.value = '';
    });

    function openImageDialog(): void {
        imageDialog.value = true;
    }
    function uploadImage(): void {
        imageDialog.value = false;
        imageFileDialog.open();
    }
    /** 插入外部图片。返回 false：对话框由这里关，不让界面库再关一次 */
    function insertImage(): boolean {
        const src = imageUrl.value.trim();
        if (src) run('image', { src });
        imageDialog.value = false;
        return false;
    }

    return {
        text: LIBRARY_TEXT.editor,
        groups: TOOLBAR_GROUPS,
        headingOptions: HEADING_OPTIONS,
        run,
        active,
        can,
        isActive,
        isDisabled,
        press,
        rich,
        formatting,
        headingLevel,
        headingLabel,
        setHeading,
        theme,
        colorMenus,
        textColorOpen,
        highlightOpen,
        currentColor,
        currentHighlight,
        textColorIcon,
        highlightIcon,
        pickColor,
        pickHighlight,
        clearFormatTitle: `${t.clearFormat}（${formatShortcut(SHORTCUTS.clearFormat).join(' + ')}）`,
        canUpload,
        openUpload: () => fileDialog.open(),
        imageDialog,
        imageUrl,
        openImageDialog,
        uploadImage,
        insertImage,
    };
}

/** 颜色面板里「自定义颜色」那一格：此刻是自定义的就显示它，否则给一个中性的起点。 */
export function useCustomColor(current: Ref<string | null>) {
    const isCustom = (value: string | null): value is string => value !== null && /^#[0-9a-f]{6}$/i.test(value);
    const custom = ref(isCustom(current.value) ? current.value : '#3366cc');
    watch(current, (value) => {
        if (isCustom(value)) custom.value = value;
    });
    return custom;
}
