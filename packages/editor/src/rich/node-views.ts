// 富文本编辑器里几种节点的显示：媒体、文件、公式、代码块（含图表）。
//
// schema 和 Markdown 规则在 schema/extensions.ts 里，这里只给它们接上显示逻辑。
// DOM 的生成全部复用只读渲染器的函数（viewer/），两边的显示因此一致。
import type { Editor, NodeViewRendererProps } from '@tiptap/core';
import { CodeBlockLowlight } from '@tiptap/extension-code-block-lowlight';
import { TaskItem } from '@tiptap/extension-list';
import type { Node as PMNode } from '@tiptap/pm/model';
import { TextSelection } from '@tiptap/pm/state';
import type { NodeView } from '@tiptap/pm/view';

import type { MediaKind } from '../core/types';
import { AudioNode, FileNode, ImageNode, type NodeOverrides, VideoNode, codeBlockMarkdown } from '../schema/extensions';
import { BlockMath, InlineMath } from '../schema/math';
import { editorLowlight } from '../viewer/highlight';
import { renderDiagram } from '../viewer/lazy';
import type { MediaAttrs, MediaContext } from '../viewer/media';
import {
    createCodeBlockElement,
    createDiagramElement,
    createMathElement,
    createTaskItemElement,
    updateMathElement,
} from '../viewer/render';

/** 节点视图需要的、属于某一个编辑器实例的东西 */
export interface ViewContext {
    media: MediaContext;
    /** 选中公式时打开源码编辑的浮层；返回关闭它的函数 */
    openMathPanel(options: {
        anchor: HTMLElement;
        latex: string;
        display: boolean;
        focus: boolean;
        onInput(latex: string): void;
        onDone(): void;
    }): () => void;
}

/** 图表源码停止变化多久之后重画 */
const DIAGRAM_DEBOUNCE_MS = 300;

function mediaView(context: ViewContext, kind: MediaKind | 'file') {
    return ({ node }: NodeViewRendererProps): NodeView => {
        const dom = context.media.create(kind, node.attrs as MediaAttrs);
        return {
            dom,
            // 属性变了就重建：媒体的状态（占位、已加载、失败）都是从属性算出来的
            update: (next) => next.type === node.type && next.sameMarkup(node),
            destroy: () => context.media.remove(dom),
            ignoreMutation: () => true,
            // 占位框上的按钮、链接、播放器的控件要自己处理点击，不能被编辑器当成选中节点
            stopEvent: (event) =>
                event.target instanceof Element && event.target.closest('button, a, video, audio') !== null,
        };
    };
}

function mathView(context: ViewContext, display: boolean) {
    return ({ node, getPos, editor }: NodeViewRendererProps): NodeView => {
        let current = node;
        let closePanel: (() => void) | null = null;
        const dom = createMathElement(String(node.attrs.latex ?? ''), display);
        // 用鼠标或手指点中的公式直接进入输入；用方向键经过时只是选中，不抢走焦点
        let pointed = false;
        dom.addEventListener('pointerdown', () => {
            pointed = true;
            setTimeout(() => (pointed = false), 500);
        });

        const close = () => {
            closePanel?.();
            closePanel = null;
        };
        return {
            dom,
            update(next) {
                if (next.type !== current.type) return false;
                if (next.attrs.latex !== current.attrs.latex) {
                    updateMathElement(dom, String(next.attrs.latex ?? ''), display);
                }
                current = next;
                return true;
            },
            // 点击公式（选中这个节点）进入源码编辑，公式本身就是实时预览
            selectNode() {
                dom.classList.add('ProseMirror-selectednode');
                if (!editor.isEditable || closePanel) return;
                closePanel = context.openMathPanel({
                    anchor: dom,
                    latex: String(current.attrs.latex ?? ''),
                    display,
                    // 新建的空公式也直接进入输入
                    focus: pointed || !current.attrs.latex,
                    onInput(latex) {
                        const pos = getPos();
                        if (pos === undefined) return;
                        editor.view.dispatch(editor.state.tr.setNodeAttribute(pos, 'latex', latex));
                    },
                    onDone() {
                        const pos = getPos();
                        close();
                        if (pos === undefined) return;
                        // 光标放到公式后面，继续输入。公式块后面没有可以打字的地方时补一个空段落
                        const after = pos + current.nodeSize;
                        const { tr } = editor.state;
                        if (display && !tr.doc.resolve(after).nodeAfter?.isTextblock) {
                            const paragraph = editor.schema.nodes.paragraph?.create();
                            if (paragraph) tr.insert(after, paragraph);
                        }
                        editor.view.dispatch(
                            tr.setSelection(TextSelection.create(tr.doc, display ? after + 1 : after)),
                        );
                        // 同步拿回焦点。Tiptap 的 focus 命令要等到下一帧，这期间敲的字会丢
                        editor.view.focus();
                    },
                });
            },
            deselectNode() {
                dom.classList.remove('ProseMirror-selectednode');
                close();
            },
            destroy: close,
            ignoreMutation: () => true,
        };
    };
}

/** 选区是否落在这个节点里面 */
function selectionInside(editor: Editor, getPos: () => number | undefined, node: PMNode): boolean {
    let pos: number | undefined;
    try {
        pos = getPos();
    } catch {
        return false;
    }
    if (pos === undefined) return false;
    const { from, to } = editor.state.selection;
    return from > pos && to < pos + node.nodeSize;
}

/**
 * 图表：language 为 mermaid 的代码块。源码仍然是可以直接编辑的代码块，下面是画出来的图。
 * 平时只显示图；点击图或把光标移进去时显示源码，上下分栏，停止输入后重画。
 */
function diagramView({ node, getPos, editor }: NodeViewRendererProps): NodeView {
    let current = node;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const { dom, code, view } = createDiagramElement();
    void renderDiagram(view, node.textContent);

    // 只在编辑器有焦点时才算「正在编辑」：刚打开一篇以图表开头的笔记时，光标虽然在里面，显示的应该是图
    const sync = () => {
        const editing = editor.isEditable && editor.isFocused && selectionInside(editor, getPos, current);
        dom.classList.toggle('sn-diagram-editing', editing);
    };
    view.addEventListener('mousedown', (event) => {
        if (!editor.isEditable) return;
        event.preventDefault();
        const pos = getPos();
        if (pos === undefined) return;
        editor.view.dispatch(editor.state.tr.setSelection(TextSelection.create(editor.state.doc, pos + 1)));
        editor.view.focus();
    });
    editor.on('selectionUpdate', sync);
    editor.on('focus', sync);
    editor.on('blur', sync);
    sync();

    return {
        dom,
        contentDOM: code,
        update(next) {
            if (next.type !== current.type || next.attrs.language !== 'mermaid') return false;
            if (next.textContent !== current.textContent) {
                clearTimeout(timer);
                const source = next.textContent;
                timer = setTimeout(() => void renderDiagram(view, source), DIAGRAM_DEBOUNCE_MS);
            }
            current = next;
            return true;
        },
        destroy() {
            clearTimeout(timer);
            editor.off('selectionUpdate', sync);
            editor.off('focus', sync);
            editor.off('blur', sync);
        },
        // 图是我们自己画的，它的变化不需要编辑器理会；源码区域的变化照常处理
        ignoreMutation: (mutation) => !code.contains(mutation.target),
        stopEvent: (event) => event.target instanceof Node && view.contains(event.target),
    };
}

function codeBlockView(props: NodeViewRendererProps): NodeView {
    if (props.node.attrs.language === 'mermaid') return diagramView(props);
    let current = props.node;
    // 和只读渲染器同一个外壳：上面一条是语言名和「复制」，点击由 setupRoot 接管
    const { dom, code, setLanguage } = createCodeBlockElement(current.attrs.language);
    const bar = dom.querySelector('.sn-code-bar')!;
    return {
        dom,
        contentDOM: code,
        update(next) {
            // 语言改成 mermaid（或改回来）时换一种视图
            if (next.type !== current.type || next.attrs.language === 'mermaid') return false;
            current = next;
            setLanguage(current.attrs.language);
            return true;
        },
        // 「复制」那一条不是文档的内容：它上面的点击不移动光标，按钮文字的变化编辑器不用理会
        stopEvent: (event) => event.target instanceof Node && bar.contains(event.target),
        ignoreMutation: (mutation) => mutation.type !== 'selection' && bar.contains(mutation.target),
    };
}

/** 任务项。与官方的视图相比只是 DOM 换成了与只读渲染器共用的那一份 */
function taskItemView({ node, getPos, editor }: NodeViewRendererProps): NodeView {
    let current = node;
    const { dom, box, content } = createTaskItemElement(!!node.attrs.checked);
    box.addEventListener('mousedown', (event) => event.preventDefault());
    box.addEventListener('change', () => {
        const pos = getPos();
        // 只读时不能改：把复选框恢复成文档里的状态
        if (!editor.isEditable || pos === undefined) {
            box.checked = !!current.attrs.checked;
            return;
        }
        editor.view.dispatch(editor.state.tr.setNodeAttribute(pos, 'checked', box.checked));
    });
    return {
        dom,
        contentDOM: content,
        update(next) {
            if (next.type !== current.type) return false;
            current = next;
            box.checked = !!next.attrs.checked;
            dom.setAttribute('data-checked', String(box.checked));
            return true;
        },
        // 复选框和 data-checked 是我们自己改的，不需要编辑器再从 DOM 读一遍
        ignoreMutation: (mutation) =>
            mutation.type !== 'selection' &&
            (mutation.type === 'attributes' ? mutation.target === dom : !content.contains(mutation.target)),
    };
}

/** 带显示逻辑的节点，替换 schema 里的同名节点 */
export function nodeViews(context: ViewContext): NodeOverrides {
    return {
        image: ImageNode.extend({ addNodeView: () => mediaView(context, 'image') }),
        video: VideoNode.extend({ addNodeView: () => mediaView(context, 'video') }),
        audio: AudioNode.extend({ addNodeView: () => mediaView(context, 'audio') }),
        file: FileNode.extend({ addNodeView: () => mediaView(context, 'file') }),
        taskItem: TaskItem.extend({ addNodeView: () => taskItemView }).configure({ nested: true }),
        inlineMath: InlineMath.extend({ addNodeView: () => mathView(context, false) }),
        blockMath: BlockMath.extend({ addNodeView: () => mathView(context, true) }),
        // 带高亮的代码块：只打包二十来种语言，其余按纯文本显示（规范第 9 节）
        codeBlock: CodeBlockLowlight.extend({ ...codeBlockMarkdown, addNodeView: () => codeBlockView }).configure({
            lowlight: editorLowlight,
        }),
    };
}
