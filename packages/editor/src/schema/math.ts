// 自写的公式节点。节点名、属性、HTML 形态与官方 @tiptap/extension-mathematics 相同
//（inlineMath / blockMath，属性 latex，<span data-type="inline-math" data-latex>），文档 JSON 可以互换。
// 不用官方扩展的原因（docs/13-editor-spec.md 4.5 节）：
//   1. 官方扩展在模块顶层引入 KaTeX，做不到按需加载；
//   2. 官方的输入规则是 $$…$$（行内）和 $$$…$$$（块），与规范的 $…$ 和「$$ 回车」不一致；
//   3. 官方的 Markdown 规则会把「花了 $5 和 $6」当成公式，公式里也不能有 \$。
//
// 这个文件只有节点定义和 Markdown 规则，不碰 DOM，所以能进 Worker。
// 显示（NodeView）在 rich/node-views.ts 里接上。
import { InputRule, Node, mergeAttributes, type MarkdownToken } from '@tiptap/core';
import { NodeSelection } from '@tiptap/pm/state';

const latexAttr = {
    default: '',
    parseHTML: (el: HTMLElement) => el.getAttribute('data-latex') ?? '',
    renderHTML: (attrs: Record<string, unknown>) => ({ 'data-latex': String(attrs.latex ?? '') }),
};

/**
 * 行内公式的匹配（pandoc 的 tex_math_dollars 规则）：
 *  - 开头的 $ 后面不能是空白；结尾的 $ 前面不能是空白，后面不能是数字；
 *  - 公式里可以有 \$（以及任意反斜杠转义），不能有裸的 $，不能有空行。
 * 「花了 $5 和 $6」因此不是公式：第二个 $ 前面是空白。
 */
const INLINE_MATH = /^\$(?!\s)((?:\\[^\n]|[^\\$\n]|\n(?!\n))+?)\$(?!\d)/;

export function matchInlineMath(src: string): { raw: string; latex: string } | null {
    if (src.startsWith('$$')) {
        // 写在行内的 $$…$$（很多工具当作独立公式）：这里按行内公式处理，不拆段落
        const double = /^\$\$(?!\$)([^\n$]*[^\s$])\$\$(?!\$)/.exec(src);
        return double && double[1]!.trim() ? { raw: double[0], latex: double[1]! } : null;
    }
    const match = INLINE_MATH.exec(src);
    if (!match) return null;
    const latex = match[1]!;
    if (/\s$/.test(latex) && !/\\\s$/.test(latex)) return null;
    return { raw: match[0], latex };
}

/**
 * 输入时多一层判断。上面的规则靠「结尾的 $ 后面不能是数字」排除「$5，$6」这样的金额，
 * 但输入的时候后面的字还没有敲出来。所以这里把「数字开头、以分隔符结尾」的内容也当作金额：
 * 「$5，$」「$5-$」「$1,000、$」。真要输入这样的公式，可以用命令插入。
 */
const LOOKS_LIKE_AMOUNT = /^\d.*[\s，,、;；。.：:?？~～—–/-]$/su;

/**
 * 输入规则用：text 是光标前的文字，刚敲下的是最后那个 $。
 * 从后往前找一个能和它配对的开头 $，找到则返回公式在 text 里的位置。
 */
export function findTypedInlineMath(text: string): { index: number; raw: string; latex: string } | null {
    if (!text.endsWith('$')) return null;
    for (let i = text.lastIndexOf('$', text.length - 2); i >= 0; i = text.lastIndexOf('$', i - 1)) {
        const before = text[i - 1];
        if (before !== '\\' && before !== '$') {
            const match = matchInlineMath(text.slice(i));
            if (match && match.raw.length === text.length - i && !LOOKS_LIKE_AMOUNT.test(match.latex)) {
                return { index: i, raw: match.raw, latex: match.latex.trim() };
            }
        }
        if (i === 0) break;
    }
    return null;
}

export const InlineMath = Node.create({
    name: 'inlineMath',
    group: 'inline',
    inline: true,
    atom: true,
    addAttributes() {
        return { latex: latexAttr };
    },
    parseHTML() {
        return [{ tag: 'span[data-type="inline-math"]' }];
    },
    renderHTML({ HTMLAttributes }) {
        return ['span', mergeAttributes(HTMLAttributes, { 'data-type': 'inline-math' })];
    },
    parseMarkdown: (token: MarkdownToken) => ({ type: 'inlineMath', attrs: { latex: token.latex } }),
    renderMarkdown: (node: { attrs?: Record<string, unknown> }) => {
        // 行内公式不能跨空行；裸的 $ 无法表达（LaTeX 里 \text{$x$} 这种写法），退化成 \$
        const latex = String(node.attrs?.latex ?? '')
            .trim()
            .replace(/\n\s*\n/g, '\n')
            .replace(/(\\[\s\S])|\$/g, (_match, escaped?: string) => escaped ?? '\\$');
        return latex ? `$${latex}$` : '';
    },
    markdownTokenizer: {
        name: 'inlineMath',
        level: 'inline',
        start: (src: string) => {
            // 跳过被反斜杠转义的 \$
            let i = src.indexOf('$');
            while (i > 0 && src[i - 1] === '\\') i = src.indexOf('$', i + 1);
            return i;
        },
        tokenize: (src: string) => {
            const match = matchInlineMath(src);
            return match ? { type: 'inlineMath', raw: match.raw, latex: match.latex.trim() } : undefined;
        },
    },
    addInputRules() {
        return [
            // 规范 4.5：输入 $…$ 自动变成行内公式
            new InputRule({
                find: (text: string) => {
                    const found = findTypedInlineMath(text);
                    return found ? { index: found.index, text: found.raw, data: { latex: found.latex } } : null;
                },
                handler: ({ state, range, match }) => {
                    const latex = (match as { data?: { latex?: string } }).data?.latex;
                    if (!latex) return null;
                    state.tr.replaceWith(range.from, range.to, this.type.create({ latex }));
                },
            }),
        ];
    },
});

export const BlockMath = Node.create({
    name: 'blockMath',
    group: 'block',
    atom: true,
    addAttributes() {
        return { latex: latexAttr };
    },
    parseHTML() {
        return [{ tag: 'div[data-type="block-math"]' }];
    },
    renderHTML({ HTMLAttributes }) {
        return ['div', mergeAttributes(HTMLAttributes, { 'data-type': 'block-math' })];
    },
    parseMarkdown: (token: MarkdownToken) => ({ type: 'blockMath', attrs: { latex: token.latex } }),
    renderMarkdown: (node: { attrs?: Record<string, unknown> }) => {
        // 公式里不能有独占一行的 $$，否则会提前结束
        const latex = String(node.attrs?.latex ?? '')
            .replace(/^\s*\n|\n\s*$/g, '')
            .replace(/^[ \t]*\$\$[ \t]*$/gm, '\\$\\$');
        return `$$\n${latex}\n$$`;
    },
    markdownTokenizer: {
        name: 'blockMath',
        level: 'block',
        // marked 调用 start 时传入的是「当前位置之后」的文本，返回值用来截断正在累积的段落。
        // 只认换行之后的 $$：返回行内的位置会把一个段落从中间劈开。
        // 同时只看到当前段落结束（下一个空行）为止：扫描整个剩余源码会让长文档的解析变成平方级。
        start: (src: string) => {
            const end = src.indexOf('\n\n');
            const i = (end < 0 ? src : src.slice(0, end + 1)).search(/\n {0,3}\$\$/);
            return i < 0 ? -1 : i + 1;
        },
        tokenize: (src: string) => {
            // 形式一：$$ 独占一行开始，$$ 独占一行结束，中间可以有 $ 和空行
            // 形式二：单行 $$ … $$
            const match =
                /^ {0,3}\$\$[ \t]*\n([\s\S]*?)\n[ \t]*\$\$[ \t]*(?:\n|$)/.exec(src) ??
                /^ {0,3}\$\$(?!\$)([^\n]+?)\$\$[ \t]*(?:\n|$)/.exec(src);
            return match ? { type: 'blockMath', raw: match[0], latex: match[1]!.trim() } : undefined;
        },
    },
    addKeyboardShortcuts() {
        return {
            // 规范 4.5：在空行输入 $$ 回车变成公式块
            Enter: ({ editor }) => {
                const { $from, empty } = editor.state.selection;
                if (!empty || $from.depth !== 1) return false;
                if ($from.parent.type.name !== 'paragraph' || $from.parent.textContent !== '$$') return false;
                return editor.commands.command(({ tr, dispatch }) => {
                    if (dispatch) {
                        const pos = $from.before();
                        tr.replaceWith(pos, $from.after(), this.type.create({ latex: '' }));
                        // 选中新建的公式块：富文本编辑器据此打开源码编辑
                        tr.setSelection(NodeSelection.create(tr.doc, pos));
                    }
                    return true;
                });
            },
        };
    },
});
