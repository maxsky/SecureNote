// 代码高亮的结果拍平成一串「颜色名 + 文字」。颜色的归类和 styles/editor.css 里 .hljs-* 的规则一样，改了要一起改。
import { lowlight } from '../viewer/highlight';
import { highlightLanguage } from '../viewer/languages';

export type TokenName =
    'text' | 'comment' | 'keyword' | 'string' | 'number' | 'title' | 'type' | 'attr' | 'builtin' | 'meta';
/** [颜色, 文字]，注释之类的斜体和小标题的加粗跟在后面 */
export type CodeRun = [TokenName, string, ('i' | 'b')?];

/** 按样式表里的先后：同一个元素上有几个类时，后面的盖过前面的 */
const RULES: [TokenName, string[]][] = [
    ['comment', ['hljs-comment', 'hljs-quote']],
    ['keyword', ['hljs-keyword', 'hljs-selector-tag', 'hljs-doctag', 'language_', 'hljs-name']],
    ['string', ['hljs-string', 'hljs-addition', 'hljs-code']],
    ['number', ['hljs-number', 'hljs-literal', 'hljs-bullet']],
    ['title', ['hljs-title', 'hljs-section', 'hljs-selector-id']],
    ['type', ['hljs-type', 'class_', 'hljs-selector-class']],
    [
        'attr',
        ['hljs-attr', 'hljs-attribute', 'hljs-property', 'hljs-variable', 'hljs-template-variable', 'hljs-deletion'],
    ],
    [
        'builtin',
        [
            'hljs-built_in',
            'hljs-symbol',
            'hljs-regexp',
            'hljs-link',
            'hljs-meta',
            'escape_',
            'hljs-selector-attr',
            'hljs-selector-pseudo',
        ],
    ],
    ['meta', ['hljs-punctuation', 'hljs-tag', 'hljs-operator']],
    ['text', ['hljs-subst', 'hljs-params']],
];

function tokenOf(classes: string[]): TokenName | null {
    // .hljs-variable.language_（this、self）比 .hljs-variable 更具体，按关键字
    if (classes.includes('language_')) return 'keyword';
    let found: TokenName | null = null;
    for (const [name, names] of RULES) if (names.some((item) => classes.includes(item))) found = name;
    return found;
}

interface HastNode {
    type: string;
    value?: string;
    properties?: { className?: string[] };
    children?: HastNode[];
}

/** 语言不在列表里时为 null，按纯文本显示 */
export function highlightRuns(language: unknown, text: string): CodeRun[] | null {
    const name = highlightLanguage(language);
    if (!name || !text) return null;
    const runs: CodeRun[] = [];
    const walk = (node: HastNode, token: TokenName, style: 'i' | 'b' | undefined) => {
        if (node.type === 'text') {
            if (!node.value) return;
            let value = node.value;
            const last = runs.at(-1);
            // 有的语言会从表情的中间切开（Ruby 的 `$😀`）：半个字符过不了 JSON，后一半还给前一段
            if (last && /[\uD800-\uDBFF]$/.test(last[1]) && /^[\uDC00-\uDFFF]/.test(value)) {
                last[1] += value[0];
                value = value.slice(1);
            }
            if (value) runs.push(style ? [token, value, style] : [token, value]);
            return;
        }
        const classes = node.properties?.className ?? [];
        const own = tokenOf(classes) ?? token;
        const has = (...names: string[]) => names.some((item) => classes.includes(item));
        const ownStyle = has('hljs-comment', 'hljs-quote', 'hljs-emphasis')
            ? 'i'
            : has('hljs-section', 'hljs-strong')
              ? 'b'
              : style;
        for (const child of node.children ?? []) walk(child, own, ownStyle);
    };
    walk(lowlight.highlight(name, text) as HastNode, 'text', undefined);
    return runs;
}
