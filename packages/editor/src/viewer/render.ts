// 手写的只读渲染器：文档 JSON → DOM（docs/13-editor-spec.md 1.1 节）。
//
// 不依赖 Tiptap 和 ProseMirror。官方的静态渲染包实测只比完整编辑器小 6%，不适合要尽量轻的分享页。
// 只用 createElement / textContent / setAttribute，不拼 HTML 字符串，所以没有注入面。
// 它与编辑器的显示是否一致，由 test/render-parity.jsdom.test.ts 的对比测试保证。
import { isAllowedLinkHref } from '../core/media-kind';
import { headingLevel } from '../core/outline';
import { customColorStyle, DARK_COLOR_VAR } from '../core/colors';
import { HIGHLIGHT_COLORS, isCustomColor, normalizeColor, TEXT_COLORS } from '../core/types';
import { TEXT } from '../core/strings';
import type { DocMark, DocNode } from '../core/types';
import { codeLanguageLabel, highlightLanguage } from './languages';
import { renderDiagram, renderMath } from './lazy';
import type { MediaContext } from './media';

type Attrs = Record<string, string | null | undefined>;

function element<K extends keyof HTMLElementTagNameMap>(
    tag: K,
    attrs: Attrs = {},
    children: (Node | string)[] = [],
): HTMLElementTagNameMap[K] {
    const el = document.createElement(tag);
    for (const [name, value] of Object.entries(attrs)) if (value != null) el.setAttribute(name, value);
    el.append(...children);
    return el;
}

// ---------------------------------------------------------------------------
// 公式、图表、代码块：富文本编辑器的节点视图也用这几个函数，两边的 DOM 因此相同
// ---------------------------------------------------------------------------

/** 公式。库加载完之前先显示源码 */
export function createMathElement(latex: string, display: boolean): HTMLElement {
    const el = element(display ? 'div' : 'span', {
        class: 'sn-math',
        'data-type': display ? 'block-math' : 'inline-math',
        'data-latex': latex,
    });
    el.contentEditable = 'false';
    updateMathElement(el, latex, display);
    return el;
}

export function updateMathElement(el: HTMLElement, latex: string, display: boolean) {
    el.setAttribute('data-latex', latex);
    if (!el.firstChild) el.textContent = latex;
    void renderMath(el, latex, display);
}

/**
 * 代码块：外面包一层，上面一条放语言名和「复制」（桌面上浮在右上角、鼠标移上去才出现，触屏是代码上方的一行）。
 * 这两处的字由 CSS 从 data-label 画出来，选中、复制正文时不会带上。点「复制」由 setupRoot 统一接管（viewer/index.ts）
 */
export function createCodeBlockElement(language: unknown): {
    dom: HTMLElement;
    code: HTMLElement;
    setLanguage(language: unknown): void;
} {
    const code = element('code');
    const label = element('span', { class: 'sn-code-lang' });
    const copy = element('button', {
        type: 'button',
        class: 'sn-code-copy',
        'data-label': TEXT.code.copy,
        'aria-label': TEXT.code.copyLabel,
    });
    const bar = element('div', { class: 'sn-code-bar', contenteditable: 'false' }, [label, copy]);
    const dom = element('div', { class: 'sn-code' }, [bar, element('pre', {}, [code])]);
    const setLanguage = (value: unknown) => {
        const name = codeLanguageClass(value);
        if (name) code.className = name;
        else code.removeAttribute('class');
        label.setAttribute('data-label', codeLanguageLabel(value));
    };
    setLanguage(language);
    return { dom, code, setLanguage };
}

/** 代码块的 class。语言名只留安全的字符 */
export function codeLanguageClass(language: unknown): string | null {
    const name = String(language ?? '').replace(/[^\w+#.-]/g, '');
    return name ? `language-${name}` : null;
}

/**
 * 图表（language 为 mermaid 的代码块）：源码仍然是一个普通的代码块，下面多一个画图的区域。
 * 图画出来之后源码隐藏（见样式里的 .sn-diagram-ready）；画不出来时源码就是它的显示。
 */
export function createDiagramElement(): { dom: HTMLElement; code: HTMLElement; view: HTMLElement } {
    const code = element('code', { class: 'language-mermaid' });
    const view = element('div', { class: 'sn-diagram-view' });
    view.contentEditable = 'false';
    const dom = element('div', { class: 'sn-diagram' }, [element('pre', {}, [code]), view]);
    return { dom, code, view };
}

/** 任务项：一个复选框加内容区。只读渲染器里复选框不可点，编辑器里点击会修改文档 */
export function createTaskItemElement(checked: boolean): {
    dom: HTMLElement;
    box: HTMLInputElement;
    content: HTMLElement;
} {
    const box = element('input', { type: 'checkbox' });
    box.checked = checked;
    const label = element('label', {}, [box]);
    label.contentEditable = 'false';
    const content = element('div');
    const dom = element('li', { 'data-type': 'taskItem', 'data-checked': String(checked) }, [label, content]);
    return { dom, box, content };
}

/** 按需加载高亮的代码，把 code 里的纯文本换成带颜色的片段 */
function highlightLater(code: HTMLElement, language: string, text: string) {
    void import('./highlight')
        .then(({ highlightToDom }) => {
            // 等待期间内容可能已经被换掉
            if (code.textContent !== text) return;
            const highlighted = highlightToDom(language, text);
            if (highlighted) code.replaceChildren(highlighted);
        })
        .catch(() => {
            // 高亮的代码没加载成功：保持纯文本
        });
}

// ---------------------------------------------------------------------------
// 节点与标记
// ---------------------------------------------------------------------------

export interface RenderEnv {
    media: MediaContext;
    /** 当前的嵌套深度。调用方不用传 */
    depth?: number;
}

/** 自定义颜色：属性写原来的颜色（浅色主题下原样显示），深色主题的放在变量里（按对比度调整过） */
function applyCustomColor(target: HTMLElement, color: string, kind: 'text' | 'highlight'): void {
    const { property, light, dark } = customColorStyle(color, kind);
    target.style.setProperty(property, light);
    target.style.setProperty(DARK_COLOR_VAR, dark);
}

const MARKS: Record<string, (mark: DocMark) => HTMLElement | null> = {
    bold: () => element('strong'),
    italic: () => element('em'),
    strike: () => element('s'),
    code: () => element('code'),
    underline: () => element('u'),
    // 颜色和编辑器里的写法一致：预设只写 data-color，自定义的再加行内样式（见 schema/extensions.ts 的 colorAttribute）
    highlight: (mark) => {
        const mark$ = element('mark');
        const color = normalizeColor(
            mark.attrs?.color,
            HIGHLIGHT_COLORS.filter((name) => name !== 'yellow'),
        );
        if (color) {
            mark$.dataset.color = color;
            if (isCustomColor(color)) applyCustomColor(mark$, color, 'highlight');
        }
        return mark$;
    },
    textColor: (mark) => {
        const color = normalizeColor(mark.attrs?.color, TEXT_COLORS);
        if (!color) return null;
        const span = element('span');
        span.className = 'sn-color';
        span.dataset.color = color;
        if (isCustomColor(color)) applyCustomColor(span, color, 'text');
        return span;
    },
    superscript: () => element('sup'),
    subscript: () => element('sub'),
    // 协议白名单在解析和渲染两处各检查一次；不在白名单内的只显示文字
    link: (mark) => {
        const href = mark.attrs?.href;
        return isAllowedLinkHref(href)
            ? element('a', { href, rel: 'noopener noreferrer nofollow', target: '_blank' })
            : null;
    },
};

/** 嵌套超过这个深度的内容不再往下画：正常的文档到不了，防的是故意构造的数据把调用栈撑爆 */
const MAX_DEPTH = 100;

/**
 * 只读渲染器面对的文档不一定合法：可能来自更新版本的客户端，也可能是损坏的数据
 *（校验失败的笔记正是用它来只读显示的）。结构不对的地方一律按「没有」处理，不抛错。
 */
function tidy(input: unknown): DocNode {
    if (!input || typeof input !== 'object') return {};
    const raw = input as Record<string, unknown>;
    return {
        type: typeof raw.type === 'string' ? raw.type : undefined,
        attrs: raw.attrs && typeof raw.attrs === 'object' ? (raw.attrs as Record<string, unknown>) : undefined,
        content: Array.isArray(raw.content) ? (raw.content as DocNode[]) : undefined,
        marks: Array.isArray(raw.marks)
            ? (raw.marks as DocMark[]).filter(
                  (mark) => mark && typeof mark === 'object' && typeof mark.type === 'string',
              )
            : undefined,
        text: typeof raw.text === 'string' ? raw.text : undefined,
    };
}

function children(node: DocNode, env: RenderEnv): Node[] {
    const content = node.content ?? [];
    // 不认识的节点要知道自己在行内还是块里，才能选对占位用的元素
    const inline = content.some((child) => tidy(child).type === 'text');
    return content.map((child) => renderNode(child, { ...env, depth: (env.depth ?? 0) + 1 }, inline));
}

const textOf = (input: unknown, depth = 0): string => {
    const node = tidy(input);
    if (node.type === 'text') return node.text ?? '';
    return depth > MAX_DEPTH ? '' : (node.content ?? []).map((child) => textOf(child, depth + 1)).join('');
};

function cell(tag: 'th' | 'td', node: DocNode, env: RenderEnv): HTMLElement {
    const attrs = node.attrs ?? {};
    const el = element(tag, {
        colspan: attrs.colspan > 1 ? String(attrs.colspan) : null,
        rowspan: attrs.rowspan > 1 ? String(attrs.rowspan) : null,
    });
    if (attrs.align === 'left' || attrs.align === 'center' || attrs.align === 'right') {
        el.style.textAlign = attrs.align;
    }
    el.append(...children(node, env));
    return el;
}

const NODES: Record<string, (node: DocNode, env: RenderEnv) => Node> = {
    doc: (node, env) => {
        const fragment = document.createDocumentFragment();
        fragment.append(...children(node, env));
        return fragment;
    },
    paragraph: (node, env) => element('p', {}, children(node, env)),
    heading: (node, env) => element(`h${headingLevel(node.attrs?.level)}` as 'h1', {}, children(node, env)),
    blockquote: (node, env) => element('blockquote', {}, children(node, env)),
    bulletList: (node, env) => element('ul', {}, children(node, env)),
    orderedList: (node, env) => {
        const start = Number(node.attrs?.start);
        return element(
            'ol',
            { start: Number.isInteger(start) && start !== 1 ? String(start) : null },
            children(node, env),
        );
    },
    listItem: (node, env) => element('li', {}, children(node, env)),
    taskList: (node, env) => element('ul', { 'data-type': 'taskList' }, children(node, env)),
    taskItem: (node, env) => {
        const { dom, box, content } = createTaskItemElement(!!node.attrs?.checked);
        box.disabled = true;
        content.append(...children(node, env));
        return dom;
    },
    codeBlock: (node) => {
        const text = textOf(node);
        if (node.attrs?.language === 'mermaid') {
            const { dom, code, view } = createDiagramElement();
            code.textContent = text;
            void renderDiagram(view, text);
            return dom;
        }
        const { dom, code } = createCodeBlockElement(node.attrs?.language);
        code.textContent = text;
        const language = highlightLanguage(node.attrs?.language);
        if (language && text) highlightLater(code, language, text);
        return dom;
    },
    horizontalRule: () => element('hr'),
    // 外面包一层，表格比页面宽时在这一层里横向滚动（编辑器的输出也是这个结构）
    table: (node, env) =>
        element('div', { class: 'tableWrapper' }, [element('table', {}, [element('tbody', {}, children(node, env))])]),
    tableRow: (node, env) => element('tr', {}, children(node, env)),
    tableHeader: (node, env) => cell('th', node, env),
    tableCell: (node, env) => cell('td', node, env),
    hardBreak: () => element('br'),
    image: (node, env) => env.media.create('image', node.attrs ?? {}),
    video: (node, env) => env.media.create('video', node.attrs ?? {}),
    audio: (node, env) => env.media.create('audio', node.attrs ?? {}),
    file: (node, env) => env.media.create('file', node.attrs ?? {}),
    inlineMath: (node) => createMathElement(String(node.attrs?.latex ?? ''), false),
    blockMath: (node) => createMathElement(String(node.attrs?.latex ?? ''), true),
};

export function renderNode(input: DocNode, env: RenderEnv, inline = false): Node {
    const node = tidy(input);
    if (node.type === 'text') {
        let result: Node = document.createTextNode(node.text ?? '');
        // marks 数组里靠前的在外层，所以从后往前包。不认识的标记只显示文字
        for (const mark of [...(node.marks ?? [])].reverse()) {
            // 用 hasOwn 查表：类型名是数据，不能让 "constructor" 这样的名字查到对象原型上的东西
            const wrapper = Object.hasOwn(MARKS, mark.type) ? MARKS[mark.type]!(mark) : null;
            if (wrapper) {
                wrapper.append(result);
                result = wrapper;
            }
        }
        return result;
    }
    const known = node.type !== undefined && Object.hasOwn(NODES, node.type) && (env.depth ?? 0) <= MAX_DEPTH;
    if (!known) {
        // 规范第 3 节：只读渲染器对不认识的节点显示占位文字，不报错
        return element(inline ? 'span' : 'div', { class: 'sn-unknown' }, [TEXT.unknownNode(node.type ?? '?')]);
    }
    return NODES[node.type!]!(node, env);
}
