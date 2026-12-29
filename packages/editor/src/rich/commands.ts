// 富文本编辑器的命令与状态（docs/13-editor-spec.md 1.1、6 节）。
// 宿主的工具栏只认命令名：exec(名字, 参数) 执行，onSelectionChange 里的状态决定按钮的样子。
import type { ChainedCommands, Editor } from '@tiptap/core';
import { NodeSelection, TextSelection } from '@tiptap/pm/state';

import { isAllowedLinkHref, isLoadableExternalUrl } from '../core/media-kind';
import {
    type BlockName,
    type CommandArgs,
    type CommandName,
    HIGHLIGHT_COLORS,
    normalizeColor,
    TEXT_COLORS,
    type MarkName,
    type SelectionState,
} from '../core/types';
import { type UploadContext, canUpload, requestUploader } from '../core/upload';
import { uploadFiles } from './upload';
import { TEXT } from '../core/strings';

/** 新建图表时放进去的示例，让用户一眼看到图和源码的对应关系 */
export const DIAGRAM_TEMPLATE = TEXT.diagramTemplate;

export interface CommandContext extends UploadContext {
    /** 「插入链接」没带地址时打开链接浮层 */
    editLink(): boolean;
}

/** 返回 null 表示这个命令在当前参数下不能执行 */
type Build = (chain: ChainedCommands, args: CommandArgs, editor: Editor) => ChainedCommands | null;

const headingLevel = (args: CommandArgs) => Math.min(4, Math.max(1, Math.round(args.level ?? 1))) as 1 | 2 | 3 | 4;

/** 光标在任务列表里时缩进的是任务项，否则是普通列表项 */
const listItemType = (editor: Editor) => (editor.isActive('taskItem') ? 'taskItem' : 'listItem');

/**
 * 插入一个不能在里面打字的块（图片、公式块……），然后把光标放到它后面。
 * 不这样做的话插入之后选中的是这个块本身，接着打字或再插入一个就会把它替换掉。
 */
function insertBlock(chain: ChainedCommands, node: { type: string; attrs: Record<string, unknown> }) {
    return chain.insertContent(node).command(({ tr, dispatch }) => {
        const { selection } = tr;
        if (!dispatch || !(selection instanceof NodeSelection)) return true;
        const after = selection.to;
        // 后面没有可以打字的地方就补一个空段落
        if (!tr.doc.resolve(after).nodeAfter?.isTextblock) {
            const paragraph = tr.doc.type.schema.nodes.paragraph?.create();
            if (paragraph) tr.insert(after, paragraph);
        }
        tr.setSelection(TextSelection.create(tr.doc, after + 1));
        return true;
    });
}

const media =
    (type: 'image' | 'video' | 'audio'): Build =>
    (chain, args) => {
        if (!isLoadableExternalUrl(args.src)) return null;
        const src = args.src.trim();
        const attrs = type === 'image' ? { src, alt: args.alt || null } : { src, title: args.title || null };
        return insertBlock(chain, { type, attrs });
    };

/** 清除格式时去掉的行内格式。链接不在其列：它是内容，不是格式 */
const FORMAT_MARKS = [
    'bold',
    'italic',
    'strike',
    'code',
    'underline',
    'highlight',
    'superscript',
    'subscript',
    'textColor',
];

/** 去掉选中文字的行内格式（光标处则是接下来要输入的文字）。快捷键 Mod-\ 和工具栏的按钮共用 */
export function clearFormat(chain: ChainedCommands): ChainedCommands {
    return FORMAT_MARKS.reduce((next, mark) => next.unsetMark(mark), chain);
}

const BUILDERS: Record<CommandName, Build> = {
    bold: (chain) => chain.toggleBold(),
    italic: (chain) => chain.toggleItalic(),
    strike: (chain) => chain.toggleStrike(),
    code: (chain) => chain.toggleCode(),
    underline: (chain) => chain.toggleUnderline(),
    highlight: (chain, args) => {
        // 不给颜色：在默认的黄色高亮和没有之间切换（快捷键 Mod-Shift-h 就是这样）
        if (args.color === undefined) return chain.toggleHighlight();
        if (args.color === null) return chain.unsetHighlight();
        if (args.color === 'yellow') return chain.setHighlight({ color: null as unknown as string });
        const color = normalizeColor(args.color, HIGHLIGHT_COLORS);
        return color ? chain.setHighlight({ color }) : null;
    },
    superscript: (chain) => chain.toggleSuperscript(),
    textColor: (chain, args) => {
        if (args.color === null || args.color === undefined) return chain.unsetMark('textColor');
        const color = normalizeColor(args.color, TEXT_COLORS);
        return color ? chain.setMark('textColor', { color }) : null;
    },
    clearFormat: (chain) => clearFormat(chain),
    subscript: (chain) => chain.toggleSubscript(),
    paragraph: (chain) => chain.setParagraph(),
    heading: (chain, args) => chain.toggleHeading({ level: headingLevel(args) }),
    blockquote: (chain) => chain.toggleBlockquote(),
    bulletList: (chain) => chain.toggleBulletList(),
    orderedList: (chain) => chain.toggleOrderedList(),
    taskList: (chain) => chain.toggleTaskList(),
    codeBlock: (chain, args) => chain.toggleCodeBlock(args.language ? { language: args.language } : undefined),
    horizontalRule: (chain) => chain.setHorizontalRule(),
    link: (chain, args) =>
        isAllowedLinkHref(args.href) ? chain.extendMarkRange('link').setLink({ href: args.href.trim() }) : null,
    unlink: (chain) => chain.extendMarkRange('link').unsetLink(),
    table: (chain, args) =>
        chain.insertTable({
            rows: Math.min(50, Math.max(1, args.rows ?? 3)),
            cols: Math.min(20, Math.max(1, args.cols ?? 3)),
            withHeaderRow: args.withHeaderRow ?? true,
        }),
    addRowBefore: (chain) => chain.addRowBefore(),
    addRowAfter: (chain) => chain.addRowAfter(),
    deleteRow: (chain) => chain.deleteRow(),
    addColumnBefore: (chain) => chain.addColumnBefore(),
    addColumnAfter: (chain) => chain.addColumnAfter(),
    deleteColumn: (chain) => chain.deleteColumn(),
    toggleHeaderRow: (chain) => chain.toggleHeaderRow(),
    deleteTable: (chain) => chain.deleteTable(),
    inlineMath: (chain, args, editor) => {
        // 没给公式时把选中的文字当作公式源码
        const { from, to } = editor.state.selection;
        const latex = args.latex ?? editor.state.doc.textBetween(from, to, ' ');
        return chain.insertContent({ type: 'inlineMath', attrs: { latex } });
    },
    // 没给公式时保持选中新建的公式块：节点视图据此打开源码编辑
    blockMath: (chain, args) =>
        args.latex
            ? insertBlock(chain, { type: 'blockMath', attrs: { latex: args.latex } })
            : chain.insertContent({ type: 'blockMath', attrs: { latex: '' } }),
    diagram: (chain, args) =>
        chain.insertContent({
            type: 'codeBlock',
            attrs: { language: 'mermaid' },
            content: [{ type: 'text', text: args.code || DIAGRAM_TEMPLATE }],
        }),
    image: media('image'),
    video: media('video'),
    audio: media('audio'),
    // 上传不是一步能做完的事，在 execCommand 里单独处理；能否执行在 selectionState 里另算
    upload: () => null,
    indent: (chain, _args, editor) => chain.sinkListItem(listItemType(editor)),
    outdent: (chain, _args, editor) => chain.liftListItem(listItemType(editor)),
    undo: (chain) => chain.undo(),
    redo: (chain) => chain.redo(),
    // 查找是源码编辑器的功能，富文本编辑器没有
    find: () => null,
};

/** 判断「能否执行」时给需要参数的命令用的示例参数 */
const PROBE_ARGS: Partial<Record<CommandName, CommandArgs>> = {
    link: { href: 'https://example.com' },
    textColor: { color: 'red' },
    image: { src: 'https://example.com/a.png' },
    video: { src: 'https://example.com/a.mp4' },
    audio: { src: 'https://example.com/a.mp3' },
};

export function execCommand(
    editor: Editor,
    context: CommandContext,
    command: CommandName,
    args: CommandArgs = {},
): boolean {
    const build = BUILDERS[command];
    if (!build || !editor.isEditable) return false;

    if (command === 'link' && !args.href) return context.editLink();
    if (command === 'upload') return uploadFiles(editor, context, args.files ?? []);
    if (command === 'image' || command === 'video' || command === 'audio') {
        if (!args.src) {
            // 这三个命令只插入外部媒体，上传走 upload 命令。没给外部地址多半是想上传：
            // 不能上传时请宿主提示原因（与 upload 命令相同），能上传时什么都不做
            requestUploader(context);
            return false;
        }
        if (!isLoadableExternalUrl(args.src)) {
            context.notify('external-media-rejected');
            return false;
        }
    }
    return build(editor.chain().focus(), args, editor)?.run() ?? false;
}

const MARKS: MarkName[] = [
    'bold',
    'italic',
    'strike',
    'code',
    'underline',
    'highlight',
    'superscript',
    'subscript',
    'link',
];
const BLOCKS: BlockName[] = [
    'paragraph',
    'heading',
    'blockquote',
    'bulletList',
    'orderedList',
    'taskList',
    'codeBlock',
    'table',
];

export function selectionState(editor: Editor, context: UploadContext): SelectionState {
    const editable = editor.isEditable;
    const can = {} as Record<CommandName, boolean>;
    for (const command of Object.keys(BUILDERS) as CommandName[]) {
        const chain = editable ? BUILDERS[command](editor.can().chain(), PROBE_ARGS[command] ?? {}, editor) : null;
        can[command] = chain?.run() ?? false;
    }
    can.upload = editable && canUpload(context);
    const href = editor.getAttributes('link').href;
    const color = normalizeColor(editor.getAttributes('textColor').color, TEXT_COLORS);
    const highlight = editor.isActive('highlight')
        ? (normalizeColor(editor.getAttributes('highlight').color, HIGHLIGHT_COLORS) ?? 'yellow')
        : null;
    return {
        empty: editor.state.selection.empty,
        marks: Object.fromEntries(MARKS.map((name) => [name, editor.isActive(name)])) as Record<MarkName, boolean>,
        blocks: Object.fromEntries(BLOCKS.map((name) => [name, editor.isActive(name)])) as Record<BlockName, boolean>,
        headingLevel: editor.isActive('heading') ? Number(editor.getAttributes('heading').level) || null : null,
        linkHref: typeof href === 'string' && href ? href : null,
        textColor: color,
        highlightColor: highlight,
        can,
    };
}
