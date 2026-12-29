// 需要 DOM 的测试共用的东西：jsdom 缺的几个布局接口、取编辑器实例、把 DOM 规范化成可比较的文本。
import type { Editor } from '@tiptap/core';

/**
 * jsdom 不做布局，ProseMirror 和浮层定位用到的这几个接口不存在。
 * 测试只关心文档和 DOM 结构，给它们一个全零的矩形即可。
 */
export function stubLayout() {
    const rect = () => ({ x: 0, y: 0, left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON: () => ({}) });
    const rects = () => Object.assign([rect()], { item: () => rect() });
    Range.prototype.getBoundingClientRect = rect as never;
    Range.prototype.getClientRects = rects as never;
    Element.prototype.getClientRects = rects as never;
    Element.prototype.scrollIntoView = () => {};
    document.elementFromPoint = () => null;
    // ProseMirror 的 pasteHTML 会构造一个剪贴板事件
    globalThis.ClipboardEvent ??= class extends Event {} as never;
}

/** Tiptap 把编辑器实例挂在它的可编辑元素上；测试需要它来设置选区、模拟输入 */
export function tiptapOf(root: HTMLElement): Editor {
    const dom = root.querySelector('.ProseMirror') as (HTMLElement & { editor?: Editor }) | null;
    if (!dom?.editor) throw new Error('没有找到编辑器实例');
    return dom.editor;
}

/** 模拟逐字输入：先走输入规则（Markdown 快捷输入），没被处理的再作为普通文字插入 */
export function typeText(editor: Editor, text: string) {
    for (const char of text) {
        const { from, to } = editor.state.selection;
        const handled = editor.view.someProp('handleTextInput', (handle) =>
            handle(editor.view, from, to, char, () => editor.state.tr.insertText(char, from, to)),
        );
        if (!handled) editor.view.dispatch(editor.state.tr.insertText(char, from, to));
    }
}

export function pressKey(editor: Editor, key: string, init: KeyboardEventInit = {}) {
    const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init });
    return editor.view.someProp('handleKeyDown', (handle) => handle(editor.view, event)) ?? false;
}

const DROP_ELEMENTS = 'colgroup, .ProseMirror-trailingBreak, .ProseMirror-separator, .ProseMirror-gapcursor';
const DROP_ATTRS = new Set(['contenteditable', 'draggable', 'spellcheck', 'translate', 'tabindex', 'disabled']);

function canonical(node: Node): string {
    if (node.nodeType === Node.TEXT_NODE)
        return (node.textContent ?? '').replace(/[<>&]/g, (c) => `&#${c.charCodeAt(0)};`);
    if (!(node instanceof Element)) return '';
    const tag = node.tagName.toLowerCase();
    const attrs = [...node.attributes]
        .filter((attr) => !DROP_ATTRS.has(attr.name))
        // 表格的 min-width 是编辑器为调整列宽准备的，只读渲染器不需要
        .filter((attr) => !(attr.name === 'style' && tag === 'table'))
        .map((attr) => {
            let value = attr.value;
            if (attr.name === 'class') {
                value = value
                    .split(/\s+/)
                    .filter((name) => name && !name.startsWith('ProseMirror') && name !== 'sn-content')
                    .sort()
                    .join(' ');
            }
            if (attr.name === 'style') value = value.replace(/\s+/g, '').replace(/;$/, '');
            return [attr.name, value] as const;
        })
        .filter(([name, value]) => !(name === 'class' && value === ''))
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([name, value]) => ` ${name}="${value}"`)
        .join('');
    return `<${tag}${attrs}>${canonicalChildren(node)}</${tag}>`;
}

/**
 * 子节点的规范形式。两处差别在这里抹平：
 *  - 高亮：编辑器用装饰（平铺的 span），只读渲染器用嵌套的 span。去掉 span 的壳，只比较文字；
 *  - 标记：ProseMirror 会把相邻的、带同一个标记的文字合并到一个元素里，只读渲染器每个文字节点各包一层。
 *    相邻的、标签和属性都相同的行内元素合并后再比较。
 */
function canonicalChildren(parent: Element): string {
    const parts: string[] = [];
    for (const child of parent.childNodes) {
        if (child instanceof Element && child.matches(DROP_ELEMENTS)) continue;
        if (child instanceof Element && child.tagName === 'SPAN' && /(^|\s)hljs-/.test(child.className)) {
            parts.push(canonicalChildren(child));
            continue;
        }
        parts.push(canonical(child));
    }
    const merged: string[] = [];
    for (const part of parts) {
        const previous = merged[merged.length - 1];
        const open = /^<(strong|em|s|u|mark|sup|sub|code|a)( [^>]*)?>/.exec(part)?.[0];
        if (previous !== undefined && open && previous.startsWith(open)) {
            const close = `</${open.slice(1).split(/[ >]/)[0]}>`;
            if (previous.endsWith(close) && part.endsWith(close)) {
                merged[merged.length - 1] = previous.slice(0, -close.length) + part.slice(open.length);
                continue;
            }
        }
        merged.push(part);
    }
    return merged.join('');
}

/** 把一棵 DOM 规范化成文本，用来比较编辑器和只读渲染器的输出 */
export function canonicalDom(root: Element): string {
    return canonicalChildren(root);
}
