// Markdown 源码编辑器的命令（docs/13-editor-spec.md 10.2 节）。
// 命令名与富文本编辑器相同，宿主的工具栏可以共用；这里的实现是插入或包裹对应的语法。
import { indentLess, indentMore, redo, redoDepth, undo, undoDepth } from '@codemirror/commands';
import { syntaxTree } from '@codemirror/language';
import { openSearchPanel } from '@codemirror/search';
import { EditorSelection, type EditorState, type Line } from '@codemirror/state';
import type { EditorView, KeyBinding } from '@codemirror/view';

import { escapeLabel } from '../core/attachments';
import { isAllowedLinkHref, isLoadableExternalUrl } from '../core/media-kind';
import type { BlockName, CommandArgs, CommandName, MarkName, SelectionState } from '../core/types';
import { type UploadContext, canUpload, requestUploader } from '../core/upload';
import { uploadFiles } from './upload';
import { TEXT } from '../core/strings';

/** 命令里只有上传需要编辑器之外的东西 */
export type CommandContext = UploadContext;

type Run = (view: EditorView, args: CommandArgs, context: CommandContext) => boolean;

const DIAGRAM_TEMPLATE = TEXT.diagramTemplate;

/** 源码里的换行一律写成这篇文档自己的换行符（\r\n 的文档里不能混进 \n） */
const breaks = (state: EditorState, text: string) => text.split('\n').join(state.lineBreak);

// ---------------------------------------------------------------------------
// 行内：在选区两侧加上或去掉定界符
// ---------------------------------------------------------------------------

/** pos 的 direction 方向上连续有几个 char */
function runLength(state: EditorState, pos: number, direction: -1 | 1, char: string): number {
    let count = 0;
    for (;;) {
        const at = direction < 0 ? pos - count - 1 : pos + count;
        if (at < 0 || at >= state.doc.length || state.doc.sliceString(at, at + 1) !== char) return count;
        count += 1;
    }
}

/** 选区外面是不是已经包着这对定界符 */
function isWrapped(state: EditorState, from: number, to: number, open: string, close: string): boolean {
    const repeated = open === close && [...open].every((char) => char === open[0]);
    if (!repeated) {
        return (
            from >= open.length &&
            state.doc.sliceString(from - open.length, from) === open &&
            state.doc.sliceString(to, to + close.length) === close
        );
    }
    // 定界符是同一个字符重复：** 里面也有 *，不能只看紧挨着的那一个。
    // 两侧各有几个就知道：一个 * 是斜体，两个是粗体，三个是又粗又斜
    const char = open[0]!;
    const count = Math.min(runLength(state, from, -1, char), runLength(state, to, 1, char));
    return open === '*' ? count % 2 === 1 : count >= open.length;
}

function toggleWrap(view: EditorView, open: string, close = open): boolean {
    const { state } = view;
    view.dispatch(
        state.changeByRange((range) => {
            const { from, to } = range;
            if (isWrapped(state, from, to, open, close)) {
                return {
                    changes: [
                        { from: from - open.length, to: from },
                        { from: to, to: to + close.length },
                    ],
                    range: EditorSelection.range(from - open.length, to - open.length),
                };
            }
            const inner = state.sliceDoc(from, to);
            // 选区把定界符也选进去了
            if (inner.length >= open.length + close.length && inner.startsWith(open) && inner.endsWith(close)) {
                return {
                    changes: [
                        { from, to: from + open.length },
                        { from: to - close.length, to },
                    ],
                    range: EditorSelection.range(from, to - open.length - close.length),
                };
            }
            return {
                changes: [
                    { from, insert: open },
                    { from: to, insert: close },
                ],
                range: EditorSelection.range(from + open.length, to + open.length),
            };
        }),
        { scrollIntoView: true, userEvent: 'input' },
    );
    return true;
}

// ---------------------------------------------------------------------------
// 块：改每一行的行首
// ---------------------------------------------------------------------------

const HEADING = /^(\s{0,3})#{1,6}(?:\s+|$)/;
const QUOTE = /^(\s*)>\s?/;
const TASK = /^(\s*)[-*+]\s+\[[ xX]\]\s+/;
const BULLET = /^(\s*)[-*+]\s+/;
const ORDERED = /^(\s*)\d{1,9}[.)]\s+/;
/** 任何一种列表的行首。任务要排在无序列表前面：任务项的开头也是 `- ` */
const stripList = (text: string) => text.replace(TASK, '$1').replace(BULLET, '$1').replace(ORDERED, '$1');

function selectedLines(state: EditorState): Line[] {
    const lines: Line[] = [];
    for (const range of state.selection.ranges) {
        const last = state.doc.lineAt(range.to).number;
        for (let number = state.doc.lineAt(range.from).number; number <= last; number += 1) {
            if (!lines.some((line) => line.number === number)) lines.push(state.doc.line(number));
        }
    }
    return lines;
}

/** 把选中的每一行改写一遍。rewrite 的第二个参数是这一行在选中的行里排第几 */
function rewriteLines(view: EditorView, rewrite: (text: string, index: number) => string): boolean {
    const { state } = view;
    const lines = selectedLines(state);
    // 选了多行时跳过空行（不给空行加列表符号）；只有一行时空行也处理，方便先点按钮再打字
    const targets = lines.length > 1 ? lines.filter((line) => line.text.trim() !== '') : lines;
    const changes = targets
        .map((line, index) => ({ from: line.from, to: line.to, insert: rewrite(line.text, index) }))
        .filter((change, index) => change.insert !== targets[index]!.text);
    if (!changes.length) return false;
    view.dispatch(state.update({ changes, scrollIntoView: true, userEvent: 'input' }));
    return true;
}

/** 已经全是这种行首就去掉，否则换成这种行首 */
function toggleLinePrefix(
    view: EditorView,
    has: RegExp,
    strip: (text: string) => string,
    prefix: (index: number) => string,
): boolean {
    const lines = selectedLines(view.state).filter((line, _index, all) => all.length === 1 || line.text.trim());
    const all = lines.length > 0 && lines.every((line) => has.test(line.text));
    return rewriteLines(view, (text, index) => {
        const bare = strip(text);
        if (all) return bare;
        const indent = /^\s*/.exec(bare)?.[0] ?? '';
        return `${indent}${prefix(index)}${bare.slice(indent.length)}`;
    });
}

// ---------------------------------------------------------------------------
// 插入
// ---------------------------------------------------------------------------

/**
 * 把 text 作为独立的块插到光标处（替换选区），前后按需要补空行。
 * select 是插入之后要选中的那一段在 text 里的位置；不给就把光标放在末尾。
 */
function insertBlock(view: EditorView, text: string, select?: { from: number; to: number }): boolean {
    const { state } = view;
    const { from, to } = state.selection.main;
    const startLine = state.doc.lineAt(from);
    const endLine = state.doc.lineAt(to);
    const textBefore = state.sliceDoc(startLine.from, from).trim();
    const textAfter = state.sliceDoc(to, endLine.to).trim();
    const previous = startLine.number > 1 ? state.doc.line(startLine.number - 1).text.trim() : '';
    const next = endLine.number < state.doc.lines ? state.doc.line(endLine.number + 1).text.trim() : '';
    const before = textBefore ? '\n\n' : previous ? '\n' : '';
    const after = textAfter ? '\n\n' : next ? '\n' : '';
    const insert = breaks(state, before + text + after);
    // 文档里的位置把一个换行算作一个字符，与换行符实际写成几个字符无关
    const offset = (index: number) => from + before.length + index;
    view.dispatch(
        state.update({
            changes: { from, to, insert },
            selection: select
                ? EditorSelection.range(offset(select.from), offset(select.to))
                : EditorSelection.cursor(offset(text.length)),
            scrollIntoView: true,
            userEvent: 'input',
        }),
    );
    return true;
}

function insertInline(view: EditorView, text: string, select?: { from: number; to: number }): boolean {
    const { state } = view;
    const { from, to } = state.selection.main;
    view.dispatch(
        state.update({
            changes: { from, to, insert: text },
            selection: select
                ? EditorSelection.range(from + select.from, from + select.to)
                : EditorSelection.cursor(from + text.length),
            scrollIntoView: true,
            userEvent: 'input',
        }),
    );
    return true;
}

const selectedText = (state: EditorState) => state.sliceDoc(state.selection.main.from, state.selection.main.to);

const destination = (url: string) => (/[\s()<>]/.test(url) ? `<${url.replace(/[<>]/g, encodeURIComponent)}>` : url);

/** 光标所在的链接语法 `[文字](地址)` 在源码里的范围和文字 */
function linkAt(state: EditorState): { from: number; to: number; label: string } | null {
    const { head } = state.selection.main;
    for (
        let node: ReturnType<typeof syntaxTree>['topNode'] | null = syntaxTree(state).resolveInner(head, -1);
        node;
        node = node.parent
    ) {
        if (node.name !== 'Link') continue;
        const match = /^\[((?:\\.|[^\]\\])*)\]\(/.exec(state.sliceDoc(node.from, node.to));
        return match ? { from: node.from, to: node.to, label: match[1]!.replace(/\\([\\[\]])/g, '$1') } : null;
    }
    return null;
}

const media =
    (kind: 'image' | 'video' | 'audio'): Run =>
    (view, args, context) => {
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
        const label = (kind === 'image' ? args.alt : args.title) ?? selectedText(view.state);
        // 视频和音频也用图片语法，预览按地址的扩展名识别
        return insertInline(view, `![${escapeLabel(label)}](${destination(args.src.trim())})`);
    };

function table(rows: number, cols: number, withHeader: boolean): string {
    const row = (cell: string) => `|${` ${cell} |`.repeat(cols)}`;
    // GFM 的表格必须有表头行；不要表头时留一行空的
    const lines = [row(withHeader ? TEXT.table.headerCell : '  '), row('---')];
    for (let i = withHeader ? 1 : 0; i < rows; i += 1) lines.push(row('  '));
    return lines.join('\n');
}

const COMMANDS: Partial<Record<CommandName, Run>> = {
    bold: (view) => toggleWrap(view, '**'),
    italic: (view) => toggleWrap(view, '*'),
    strike: (view) => toggleWrap(view, '~~'),
    code: (view) => toggleWrap(view, '`'),
    underline: (view) => toggleWrap(view, '<u>', '</u>'),
    highlight: (view) => toggleWrap(view, '<mark>', '</mark>'),
    superscript: (view) => toggleWrap(view, '<sup>', '</sup>'),
    subscript: (view) => toggleWrap(view, '<sub>', '</sub>'),
    paragraph: (view) => rewriteLines(view, (text) => stripList(text.replace(HEADING, '$1').replace(QUOTE, '$1'))),
    heading: (view, args) => {
        const marks = '#'.repeat(Math.min(4, Math.max(1, Math.round(args.level ?? 1))));
        const same = new RegExp(`^\\s{0,3}${marks}(?:\\s+|$)`);
        return toggleLinePrefix(
            view,
            same,
            (text) => text.replace(HEADING, '$1'),
            () => `${marks} `,
        );
    },
    blockquote: (view) =>
        toggleLinePrefix(
            view,
            QUOTE,
            (text) => text.replace(QUOTE, '$1'),
            () => '> ',
        ),
    bulletList: (view) => toggleLinePrefix(view, /^\s*[-*+]\s+(?!\[[ xX]\]\s)/, stripList, () => '- '),
    orderedList: (view) => toggleLinePrefix(view, ORDERED, stripList, (index) => `${index + 1}. `),
    taskList: (view) => toggleLinePrefix(view, TASK, stripList, () => '- [ ] '),
    codeBlock: (view, args) => {
        const language = (args.language ?? '').replace(/[`\s]/g, '');
        const body = selectedText(view.state).replace(/\r\n?/g, '\n');
        const head = `\`\`\`${language}\n`;
        return insertBlock(view, `${head}${body}\n\`\`\``, { from: head.length, to: head.length + body.length });
    },
    horizontalRule: (view) => insertBlock(view, '---\n'),
    link: (view, args) => {
        const label = escapeLabel(selectedText(view.state));
        if (args.href) {
            if (!isAllowedLinkHref(args.href)) return false;
            return insertInline(view, `[${label}](${destination(args.href.trim())})`);
        }
        // 没给地址：插入待填的链接语法，并选中地址的位置
        const placeholder = 'https://';
        const start = label.length + 3;
        return insertInline(view, `[${label}](${placeholder})`, { from: start, to: start + placeholder.length });
    },
    unlink: (view) => {
        const link = linkAt(view.state);
        if (!link) return false;
        view.dispatch(
            view.state.update({
                changes: { from: link.from, to: link.to, insert: link.label },
                selection: EditorSelection.cursor(link.from + link.label.length),
                userEvent: 'input',
            }),
        );
        return true;
    },
    table: (view, args) =>
        insertBlock(
            view,
            table(
                Math.min(50, Math.max(1, args.rows ?? 3)),
                Math.min(20, Math.max(1, args.cols ?? 3)),
                args.withHeaderRow ?? true,
            ),
        ),
    inlineMath: (view, args) => (args.latex ? insertInline(view, `$${args.latex.trim()}$`) : toggleWrap(view, '$')),
    blockMath: (view, args) => {
        const latex = args.latex ?? selectedText(view.state).replace(/\r\n?/g, '\n');
        return insertBlock(view, `$$\n${latex}\n$$`, { from: 3, to: 3 + latex.length });
    },
    diagram: (view, args) => {
        const code = args.code || DIAGRAM_TEMPLATE;
        const head = '```mermaid\n';
        return insertBlock(view, `${head}${code}\n\`\`\``, { from: head.length, to: head.length + code.length });
    },
    image: media('image'),
    video: media('video'),
    audio: media('audio'),
    upload: (view, args, context) => uploadFiles(view, context, args.files ?? []),
    indent: (view) => indentMore(view),
    outdent: (view) => indentLess(view),
    undo: (view) => undo(view),
    redo: (view) => redo(view),
    find: (view) => openSearchPanel(view),
};

/** 只读时也可以用的命令 */
const READ_ONLY_COMMANDS = new Set<CommandName>(['find']);

export function execCommand(
    view: EditorView,
    context: CommandContext,
    command: CommandName,
    args: CommandArgs = {},
): boolean {
    const run = COMMANDS[command];
    if (!run || (view.state.readOnly && !READ_ONLY_COMMANDS.has(command))) return false;
    const done = run(view, args, context);
    if (done) view.focus();
    return done;
}

/** 快捷键。与富文本编辑器（Tiptap 的默认键位）一致 */
export function commandKeys(exec: (command: CommandName) => boolean): KeyBinding[] {
    const bind = (key: string, command: CommandName): KeyBinding => ({
        key,
        run: () => exec(command),
        preventDefault: true,
    });
    return [
        bind('Mod-b', 'bold'),
        bind('Mod-i', 'italic'),
        bind('Mod-u', 'underline'),
        bind('Mod-e', 'code'),
        bind('Mod-Shift-s', 'strike'),
        bind('Mod-Shift-h', 'highlight'),
        bind('Mod-k', 'link'),
    ];
}

const MARK_NODES: Record<string, MarkName> = {
    StrongEmphasis: 'bold',
    Emphasis: 'italic',
    Strikethrough: 'strike',
    InlineCode: 'code',
    Link: 'link',
};
const BLOCK_NODES: Record<string, BlockName> = {
    Blockquote: 'blockquote',
    BulletList: 'bulletList',
    OrderedList: 'orderedList',
    FencedCode: 'codeBlock',
    CodeBlock: 'codeBlock',
    Table: 'table',
};

/**
 * 给工具栏的状态。光标处生效的语法从 CodeMirror 的语法树里读；
 * 用行内 HTML 表达的几种标记（下划线、高亮、上下标）在源码里不标出生效状态。
 */
export function selectionState(view: EditorView, context: CommandContext): SelectionState {
    const { state } = view;
    const { head, empty } = state.selection.main;
    const marks: Record<MarkName, boolean> = {
        bold: false,
        italic: false,
        strike: false,
        code: false,
        underline: false,
        highlight: false,
        superscript: false,
        subscript: false,
        link: false,
    };
    const blocks: Record<BlockName, boolean> = {
        paragraph: false,
        heading: false,
        blockquote: false,
        bulletList: false,
        orderedList: false,
        taskList: false,
        codeBlock: false,
        table: false,
    };
    let headingLevel: number | null = null;
    let linkHref: string | null = null;
    for (
        let node: ReturnType<typeof syntaxTree>['topNode'] | null = syntaxTree(state).resolveInner(head, -1);
        node;
        node = node.parent
    ) {
        const mark = MARK_NODES[node.name];
        if (mark) marks[mark] = true;
        const block = BLOCK_NODES[node.name];
        if (block) blocks[block] = true;
        if (node.name === 'Paragraph') blocks.paragraph = true;
        if (node.name === 'Task') blocks.taskList = true;
        const heading = /^(?:ATXHeading|SetextHeading)(\d)$/.exec(node.name);
        if (heading) {
            blocks.heading = true;
            headingLevel = Number(heading[1]);
        }
        if (node.name === 'Link') {
            linkHref = /\]\(\s*<?([^)>\s]+)/.exec(state.sliceDoc(node.from, node.to))?.[1] ?? null;
        }
    }
    // 任务列表在语法树里是「无序列表里的任务项」
    if (blocks.taskList) blocks.bulletList = false;

    const editable = !state.readOnly;
    const can = {} as Record<CommandName, boolean>;
    for (const command of Object.keys(COMMANDS) as CommandName[]) can[command] = editable;
    // 表格的行列操作是富文本编辑器的功能；源码里直接改文字
    for (const command of [
        'addRowBefore',
        'addRowAfter',
        'deleteRow',
        'addColumnBefore',
        'addColumnAfter',
        'deleteColumn',
        'toggleHeaderRow',
        'deleteTable',
    ] as const) {
        can[command] = false;
    }
    can.upload = editable && canUpload(context);
    can.unlink = editable && marks.link;
    can.undo = editable && undoDepth(state) > 0;
    can.redo = editable && redoDepth(state) > 0;
    can.find = true;
    // 颜色和清除格式是富文本的功能：Markdown 里没有颜色，源码里的格式就是文字
    can.textColor = false;
    can.clearFormat = false;
    return { empty, marks, blocks, headingLevel, linkHref, textColor: null, highlightColor: null, can };
}
