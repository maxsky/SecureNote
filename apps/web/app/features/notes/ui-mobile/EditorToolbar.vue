<!--
    移动端的编辑器工具栏：编辑页最下面的一条，键盘弹出时就在键盘上方（编辑页整页摆在可见区域里，见 NoteEditorPage.vue）。
    按钮一排，放不下时横向滑动；标题级别、颜色、图片点了从底部弹出选择。
    按钮、选区状态、颜色、上传和图片对话框都在 notes/core/useEditorToolbar.ts，和桌面的工具栏是同一份。

    直接执行命令的按钮按下时不抢焦点（mousedown 阻止默认行为），键盘不会收起又弹出；
    要弹出选择的按钮照常拿走焦点，让键盘收起来，弹出的面板才不会被键盘挡住。选好之后命令会把焦点还给编辑器。

    右端固定着「目录」和「全屏阅读」（D49），不跟着格式按钮横向滑走；不能编辑（只读、Markdown 的预览）时只剩它们两个。
    它们点了都要弹出东西，照常拿走焦点让键盘收起来。
-->
<script setup lang="ts">
import type { CommandArgs, CommandName, SelectionState, ViewMode } from '@securenote/editor';
import { computed, ref, toRef } from 'vue';
import { LIBRARY_TEXT } from '../core/texts';
import { useEditorToolbar } from '../core/useEditorToolbar';
import ColorSheet from './ColorSheet.vue';

const props = defineProps<{
    format: 'rich' | 'markdown';
    selection: SelectionState | null;
    view: ViewMode;
    attachments: boolean;
    /** 能编辑：没有格式按钮时只有目录和全屏阅读 */
    editable: boolean;
    /** 内容能显示：目录、全屏阅读可以用 */
    readable: boolean;
}>();
const emit = defineEmits<{
    exec: [command: CommandName, args?: CommandArgs];
    outline: [];
    read: [];
}>();

const {
    text,
    groups,
    headingOptions,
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
    colorMenus,
    textColorOpen,
    highlightOpen,
    currentColor,
    textColorIcon,
    highlightIcon,
    pickColor,
    pickHighlight,
    canUpload,
    openUpload,
    imageDialog,
    imageUrl,
    openImageDialog,
    uploadImage,
    insertImage,
} = useEditorToolbar(
    {
        format: toRef(props, 'format'),
        selection: toRef(props, 'selection'),
        view: toRef(props, 'view'),
        attachments: toRef(props, 'attachments'),
    },
    (command, args) => emit('exec', command, args),
);
const t = text.toolbar;

/** 一排里的分组：每组之间有一道分隔线 */
const rows = computed(() => [groups.history, groups.marks, groups.lists, groups.inserts, groups.math]);

const headingSheet = ref(false);
const headingActions = computed(() =>
    headingOptions.map((option) => ({
        name: option.label,
        key: option.key,
        color: option.key === headingLevel.value ? 'var(--van-primary-color)' : undefined,
    })),
);
function onHeading(action: { key: number }): void {
    headingSheet.value = false;
    setHeading(action.key);
}

/** 按钮的样式：选中的是主色，其余是普通的；都不要边框，在横向滑动的一排里不被压窄（否则「标题 2」会折成几行） */
const buttonProps = (on: boolean) => ({
    size: 'small' as const,
    type: on ? ('primary' as const) : ('default' as const),
    plain: on,
    style: 'border: none; min-width: 36px; flex: none',
});

/** 图片对话框：确定插入外部图片，取消直接关 */
function beforeImageClose(action: string): boolean {
    if (action === 'confirm') insertImage();
    else imageDialog.value = false;
    return true;
}
</script>

<template>
    <van-config-provider :theme-vars="{ buttonSmallHeight: '36px' }">
        <!-- 一条：左边是横向滑动的格式按钮，右端固定着目录和全屏阅读。Vant 没有工具栏组件，这里只有最少的样式 -->
        <div
            role="toolbar"
            data-testid="editor-toolbar"
            style="
                display: flex;
                align-items: center;
                border-top: 1px solid var(--van-border-color);
                background: var(--van-background-2);
            "
        >
            <div
                v-if="editable && formatting"
                style="
                    flex: 1;
                    min-width: 0;
                    display: flex;
                    align-items: center;
                    gap: 2px;
                    overflow-x: auto;
                    padding: 4px 8px;
                    scrollbar-width: none;
                "
                data-testid="format-buttons"
            >
                <template v-for="(row, index) in rows" :key="index">
                    <van-button
                        v-for="item in row"
                        :key="item.command"
                        v-bind="buttonProps(isActive(item))"
                        :aria-label="item.title"
                        :disabled="isDisabled(item)"
                        :data-testid="item.testId"
                        @mousedown.prevent
                        @click="press(item)"
                    >
                        <template #icon><Icon :name="item.icon" size="18" /></template>
                    </van-button>
                    <!-- 标题级别跟在撤销、重做后面 -->
                    <van-button
                        v-if="index === 0"
                        v-bind="buttonProps(headingLevel > 0)"
                        :aria-label="t.headingLevel"
                        data-testid="tool-heading"
                        @click="headingSheet = true"
                    >
                        {{ headingLabel }}
                    </van-button>
                    <!-- 格式后面是高亮（富文本可以选颜色，Markdown 里点一下加上或去掉 <mark>）、文字颜色和清除格式 -->
                    <template v-if="index === 1">
                        <van-button
                            v-if="rich"
                            v-bind="buttonProps(active('highlight'))"
                            :aria-label="t.highlight"
                            data-testid="tool-highlight"
                            @click="highlightOpen = true"
                        >
                            <template #icon
                                ><Icon name="lucide:highlighter" size="18" :style="highlightIcon"
                            /></template>
                        </van-button>
                        <van-button
                            v-else
                            v-bind="buttonProps(active('highlight'))"
                            :aria-label="t.highlight"
                            data-testid="tool-highlight"
                            @mousedown.prevent
                            @click="run('highlight')"
                        >
                            <template #icon><Icon name="lucide:highlighter" size="18" /></template>
                        </van-button>
                        <template v-if="rich">
                            <van-button
                                v-bind="buttonProps(currentColor !== null)"
                                :aria-label="t.textColor"
                                :disabled="!can('textColor')"
                                data-testid="tool-text-color"
                                @click="textColorOpen = true"
                            >
                                <template #icon
                                    ><Icon name="lucide:baseline" size="18" :style="textColorIcon"
                                /></template>
                            </van-button>
                            <van-button
                                v-bind="buttonProps(false)"
                                :aria-label="t.clearFormat"
                                :disabled="!can('clearFormat')"
                                data-testid="tool-clear-format"
                                @mousedown.prevent
                                @click="run('clearFormat')"
                            >
                                <template #icon><Icon name="lucide:remove-formatting" size="18" /></template>
                            </van-button>
                        </template>
                    </template>
                    <!-- 插入的后面是图片和上传 -->
                    <template v-if="index === 3">
                        <van-button
                            v-bind="buttonProps(false)"
                            :aria-label="t.image"
                            data-testid="tool-image"
                            @click="openImageDialog"
                        >
                            <template #icon><Icon name="lucide:image" size="18" /></template>
                        </van-button>
                        <van-button
                            v-if="attachments"
                            v-bind="buttonProps(false)"
                            :aria-label="t.upload"
                            :disabled="!can('upload')"
                            data-testid="tool-upload"
                            @click="openUpload"
                        >
                            <template #icon><Icon name="lucide:paperclip" size="18" /></template>
                        </van-button>
                    </template>
                    <van-divider v-if="index < rows.length - 1" vertical />
                </template>
            </div>
            <div
                style="
                    flex: none;
                    margin-left: auto;
                    display: flex;
                    align-items: center;
                    gap: 2px;
                    padding: 4px 8px 4px 0;
                "
            >
                <van-divider v-if="editable && formatting" vertical />
                <van-button
                    v-bind="buttonProps(false)"
                    :aria-label="LIBRARY_TEXT.editor.outline.title"
                    :disabled="!readable"
                    data-testid="toggle-outline"
                    @click="emit('outline')"
                >
                    <template #icon><Icon name="lucide:table-of-contents" size="18" /></template>
                </van-button>
                <van-button
                    v-bind="buttonProps(false)"
                    :aria-label="LIBRARY_TEXT.editor.reading.open"
                    aria-haspopup="dialog"
                    :disabled="!readable"
                    data-testid="open-reading"
                    @click="emit('read')"
                >
                    <template #icon><Icon name="lucide:book-open" size="18" /></template>
                </van-button>
            </div>
        </div>
    </van-config-provider>

    <van-action-sheet
        v-model:show="headingSheet"
        :title="t.headingLevel"
        :actions="headingActions"
        :cancel-text="LIBRARY_TEXT.cancel"
        safe-area-inset-bottom
        @select="onHeading"
    />
    <ColorSheet v-model:show="highlightOpen" :title="t.highlight" v-bind="colorMenus.highlight" @pick="pickHighlight" />
    <ColorSheet v-model:show="textColorOpen" :title="t.textColor" v-bind="colorMenus.text" @pick="pickColor" />
    <van-dialog
        v-model:show="imageDialog"
        :title="t.imageTitle"
        show-cancel-button
        :confirm-button-text="LIBRARY_TEXT.confirm"
        :cancel-button-text="LIBRARY_TEXT.cancel"
        :before-close="beforeImageClose"
        data-testid="image-dialog"
    >
        <van-cell-group inset style="margin: 0 0 16px">
            <template v-if="canUpload">
                <van-cell
                    :title="t.imageUpload"
                    is-link
                    title-style="color: var(--van-primary-color)"
                    data-testid="image-upload"
                    @click="uploadImage"
                >
                    <template #icon>
                        <Icon
                            name="lucide:upload"
                            style="margin-right: 8px; align-self: center; color: var(--van-primary-color)"
                        />
                    </template>
                </van-cell>
                <van-cell :title="t.imageOr" title-style="color: var(--van-text-color-2)" />
            </template>
            <van-field
                v-model="imageUrl"
                type="url"
                name="image-url"
                autocomplete="off"
                :placeholder="t.imagePlaceholder"
                data-testid="image-url"
                @keydown.enter.prevent="insertImage"
            />
        </van-cell-group>
    </van-dialog>
</template>
