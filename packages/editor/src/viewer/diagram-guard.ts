// 图表不能引用外部资源（docs/13-editor-spec.md 第 4.5 节）。
// Mermaid 边画边把图放进页面里量尺寸，图片节点、样式里的 url() 在这时就发出请求，画完再清理已经晚了，外部媒体的加载策略
// 也管不到它。所以画之前先查源码：引用了外部资源的整张不画。写法可以转义（CSS、YAML、JSON、HTML 各有各的），也可以中间
// 夹着会被去掉的内容（指令、注释、标签），先还原再查；拿不准的按有算。
// 标签文字里的 <img> 之类不在这里查：由 lazy.ts 交给 Mermaid 的 DOMPurify 配置去掉。

/** 转义最多还原几层、最多展开出几种样子。正常的图表用不到，超出的按有问题算 */
const MAX_DECODE_PASSES = 8;
const MAX_DECODE_FORMS = 200;
/** 单独成行的 --- 最多几处。正常的图表只有 front matter 首尾两处 */
const MAX_FENCES = 8;

function fromCodePoint(code: number): string {
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '\ufffd';
}

const STRING_ESCAPES: Record<string, string> = {
    n: '\n',
    t: '\t',
    r: '\r',
    f: '\f',
    v: '\v',
    b: '\b',
    e: '\x1b',
    a: '\x07',
    '0': '\0',
    _: '\u00a0',
    N: '\u0085',
    L: '\u2028',
    P: '\u2029',
};

/** 还原一层 YAML、JSON 字符串的转义：\xNN、\uNNNN、\UNNNNNNNN（区分大小写）、\n 之类、行尾的续行，其余的去掉反斜杠 */
function decodeString(text: string): string {
    return text.replace(
        /\\(?:\r?\n[ \t]*|x([0-9a-fA-F]{2})|u([0-9a-fA-F]{4})|U([0-9a-fA-F]{8})|([^]))/g,
        (_match, x?: string, u?: string, long?: string, plain?: string) => {
            const hex = x ?? u ?? long;
            if (hex !== undefined) return fromCodePoint(Number.parseInt(hex, 16));
            return plain === undefined ? '' : (STRING_ESCAPES[plain] ?? plain);
        },
    );
}

/** 还原一层 CSS 的转义：\NN 后面可以跟一个空白，其余的去掉反斜杠 */
function decodeCss(text: string): string {
    return text.replace(
        /\\(?:([0-9a-f]{1,6})(?:\r\n|[ \t\n\r\f])?|\r?\n|([^]))/gi,
        (_match, hex?: string, plain?: string) =>
            hex === undefined ? (plain ?? '') : fromCodePoint(Number.parseInt(hex, 16)),
    );
}

/** 能拼出地址、样式、标签的命名实体。字母和数字没有命名实体 */
const NAMED_ENTITIES: Record<string, string> = {
    amp: '&',
    lt: '<',
    gt: '>',
    quot: '"',
    apos: "'",
    lpar: '(',
    rpar: ')',
    colon: ':',
    semi: ';',
    sol: '/',
    bsol: '\\',
    num: '#',
    commat: '@',
    percnt: '%',
    period: '.',
    comma: ',',
    lbrace: '{',
    lcub: '{',
    rbrace: '}',
    rcub: '}',
    hyphen: '-',
    dash: '-',
    ast: '*',
    midast: '*',
    Tab: '\t',
    NewLine: '\n',
};

/** 还原一层 HTML 实体。数字实体末尾的分号可以省；Mermaid 自己的写法是 #40;，前面没有 & */
function decodeEntities(text: string): string {
    return text.replace(
        /&#x([0-9a-f]+);?|&#(\d+);?|#(\d+);|[&#]([a-z]+);/gi,
        (match, hex?: string, dec?: string, bare?: string, name?: string) => {
            if (name !== undefined) return NAMED_ENTITIES[name] ?? match;
            return fromCodePoint(hex === undefined ? Number.parseInt((dec ?? bare)!, 10) : Number.parseInt(hex, 16));
        },
    );
}

/** 原文和每还原一层的样子，几种转义可以互相套。套得太多时返回 null */
function decodedForms(text: string): string[] | null {
    const forms = new Set([text]);
    let latest = [text];
    for (let pass = 0; latest.length; pass += 1) {
        const added: string[] = [];
        for (const form of latest) {
            for (const decode of [decodeString, decodeCss, decodeEntities]) {
                const next = decode(form);
                if (forms.has(next)) continue;
                forms.add(next);
                added.push(next);
            }
        }
        if (added.length && (pass >= MAX_DECODE_PASSES || forms.size > MAX_DECODE_FORMS)) return null;
        latest = added;
    }
    return [...forms];
}

/**
 * 样式里会发出请求的写法。不算的有：url(#…) 指向图里自己的箭头、渐变；getUrl(…) 是别的名字；url(path) 括号里只有普通文字，
 * 没有斜杠、也不像 http 开头，拼不出外部地址（类图、时序图里常有叫 url 的方法，如 url(path: String)）
 */
const EXTERNAL_CSS =
    /(?<![\p{L}\p{N}_-])url\((?!\s*["']?\s*#)(?!(?![^:)]*h[^:)]*t[^:)]*t[^:)]*p[^:)]*:)[\p{L}\p{N}\s_,.~:-]*\))|image-set\s*\(|@import/iu;

function hasExternalCss(css: string): boolean {
    // 注释夹在中间时，Mermaid 用的 stylis 会去掉它、把两边连起来
    return EXTERNAL_CSS.test(css) || EXTERNAL_CSS.test(css.replace(/\/\*[^]*?\*\//g, ''));
}

/** 这段样式（或属性的值）会不会加载外部资源 */
export function cssLoadsExternal(css: string): boolean {
    const forms = decodedForms(css);
    return forms === null || forms.some(hasExternalCss);
}

/** 这几段原文里有没有哪一段，还原之后符合 pattern */
function anyDecoded(parts: Iterable<RegExpMatchArray>, pattern: RegExp): boolean {
    for (const [, part = ''] of parts) {
        const forms = decodedForms(part);
        if (forms === null || forms.some((form) => pattern.test(form))) return true;
    }
    return false;
}

function sourceLoadsExternal(source: string): boolean {
    // 流程图的图片节点：A@{ img: "…" }。花括号的范围按原文找（Mermaid 先切分、后还原转义）
    if (anyDecoded(source.matchAll(/@\s*\{((?:"[^"]*"|[^}"])*)/g), /\bimg\b/i)) return true;
    if (/sequenceDiagram/i.test(source)) {
        // 参与者的图标：properties A: {"icon": "…"}。这段会先当 HTML 清理一遍，带标签、实体的不去细分
        if (anyDecoded(source.matchAll(/\bproperties[ \t]+[^\n:]*:([^\n]*)/gi), /\bicon\b|[<&]/i)) return true;
        // details 从页面上别的元素里读同样的内容。它前面可以有别的语句，不一定在行首
        if (/(?:^|[\n;#}])[^\n:;#}]*\bdetails[ \t]+[^\n:]*:/i.test(source)) return true;
    }
    return cssLoadsExternal(source);
}

/** Mermaid 去掉初始化指令用的规则（diagram-api/regexes.ts）：没有闭合的 %%{a b 也会去掉 */
const DIRECTIVE = /%{2}\{\s*(?:(\w+)\s*:|(\w+))\s*(?:(\w+)|((?:(?!\}%{2}).|\r?\n)*))?\s*(?:\}%{2})?/gi;

/** 原文，以及 Mermaid 可能去掉一些内容之后的样子。--- 太多、分不清 front matter 到哪里时返回 null */
function strippedVariants(code: string): Set<string> | null {
    const text = code.replace(/\r\n?/g, '\n');
    // 指令是在去掉 front matter 之后才处理的：里面没闭合的指令不能把后面的正文也算进去
    const starts = [0];
    for (const fence of text.matchAll(/^[^\S\n]*---[^\S\n]*$/gm)) starts.push(fence.index + fence[0].length);
    if (starts.length > MAX_FENCES + 1) return null;

    const variants = new Set([code]);
    const add = (variant: string) => {
        variants.add(variant);
        variants.add(variant.replace(/%%(?!\{)[^\n]*\n?/g, ''));
        variants.add(variant.replace(/<!--[^]*?-->|<(?:"[^"]*"|'[^']*'|[^>"'])*>/g, ''));
        variants.add(variant.replace(/<[^>]*>/g, ''));
    };
    add(text);
    for (const start of starts) add(text.slice(start).replace(DIRECTIVE, ''));
    return variants;
}

/** 图表源码有没有引用外部资源 */
export function diagramLoadsExternal(code: string): boolean {
    const variants = strippedVariants(code);
    return variants === null || [...variants].some(sourceLoadsExternal);
}
