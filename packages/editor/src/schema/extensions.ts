// schema v1（docs/13-editor-spec.md 第 4 节）和它的 Markdown 规则（第 5、5.0、10.4 节）。
//
// 这个文件不碰 DOM：转换器、预览的 Worker、富文本编辑器共用同一份定义。
// 富文本编辑器在此之上给几个节点接上显示逻辑（rich/node-views.ts），其余原样使用。
import {
    type AnyExtension,
    Extension,
    Mark,
    type JSONContent,
    type MarkdownLexerConfiguration,
    type MarkdownParseHelpers,
    type MarkdownRendererHelpers,
    type MarkdownToken,
    Node,
    type RenderContext,
    mergeAttributes,
} from '@tiptap/core';
import { customColorStyle, DARK_COLOR_VAR } from '../core/colors';
import { HIGHLIGHT_COLORS, isCustomColor, normalizeColor, TEXT_COLORS } from '../core/types';
import { CodeBlock } from '@tiptap/extension-code-block';
import Highlight from '@tiptap/extension-highlight';
import { Link } from '@tiptap/extension-link';
import { OrderedList, TaskItem, TaskList } from '@tiptap/extension-list';
import { Paragraph } from '@tiptap/extension-paragraph';
import Subscript from '@tiptap/extension-subscript';
import Superscript from '@tiptap/extension-superscript';
import Underline from '@tiptap/extension-underline';
import { Table, TableCell, TableHeader, TableRow } from '@tiptap/extension-table';
import StarterKit from '@tiptap/starter-kit';

import { ATTACHMENT_PREFIX, attachmentUrl, escapeLabel, isAttachmentId, parseAttachmentUrl } from '../core/attachments';
import { isAllowedLinkHref, isInsecureHttpUrl, isLoadableExternalUrl, mediaKindFromUrl } from '../core/media-kind';
import { TEXT } from '../core/strings';
import { BlockMath, InlineMath } from './math';

type Attrs = Record<string, unknown>;
type MdNode = { attrs?: Attrs; content?: JSONContent[] };

// ---------------------------------------------------------------------------
// 媒体与文件节点
// ---------------------------------------------------------------------------

const attachmentIdAttr = {
    default: null,
    parseHTML: (el: HTMLElement) => {
        const id = el.getAttribute('data-attachment-id');
        return isAttachmentId(id) ? id : null;
    },
    renderHTML: (attrs: Attrs) => (attrs.attachmentId ? { 'data-attachment-id': attrs.attachmentId } : {}),
};

/**
 * 外部地址。只有 `https://` 的才写进 DOM 的 src（复制到别处粘贴时能直接显示），
 * 其余的放在 data-src 里：留住地址，但不让浏览器去加载。
 */
const externalSrcAttr = {
    default: null,
    parseHTML: (el: HTMLElement) => el.getAttribute('data-src') ?? el.getAttribute('src'),
    renderHTML: (attrs: Attrs) => {
        if (typeof attrs.src !== 'string' || !attrs.src) return {};
        return isLoadableExternalUrl(attrs.src) ? { src: attrs.src } : { 'data-src': attrs.src };
    },
};

/**
 * 粘贴的 HTML 里的媒体标签：只接受本实例的附件和 http(s) 地址。
 * `data:`、`blob:`、相对地址的图片在这里丢弃：它们在笔记里永远显示不出来，
 * 而一张内嵌的 `data:` 图片就可能把正文撑过大小上限。
 */
function acceptMediaElement(node: HTMLElement | string): false | null {
    if (typeof node === 'string') return false;
    if (isAttachmentId(node.getAttribute('data-attachment-id'))) return null;
    const src = node.getAttribute('data-src') ?? node.getAttribute('src');
    return isLoadableExternalUrl(src) || isInsecureHttpUrl(src) ? null : false;
}

/**
 * escapeLabel 的反过程。marked 给出的图片说明和链接文字只还原了 \[ 和 \]，其余的反斜杠转义原样留着，
 * 不处理的话说明里的反斜杠每往返一次就多一个。
 */
function unescapeLabel(text: unknown): string {
    return String(text ?? '').replace(/\\([!-/:-@[-`{-~])/g, '$1');
}

/** 地址里有空格或括号时用尖括号包起来（CommonMark 允许） */
function formatDestination(url: string): string {
    return /[\s()<>]/.test(url) ? `<${url.replace(/[<>]/g, encodeURIComponent)}>` : url;
}

function mediaToMarkdown(kind: 'image' | 'video' | 'audio', label: unknown, attrs: Attrs | undefined): string {
    const target = isAttachmentId(attrs?.attachmentId)
        ? attachmentUrl(attrs.attachmentId, kind)
        : String(attrs?.src ?? '');
    return `![${escapeLabel(String(label ?? ''))}](${formatDestination(target)})`;
}

/** Markdown 的图片语法 → image / video / audio 节点，或退化成文字 */
function parseImageToken(token: MarkdownToken, helpers: MarkdownParseHelpers): JSONContent {
    const href = String(token.href ?? '');
    const label = unescapeLabel(token.text);
    const attachment = parseAttachmentUrl(href);
    if (attachment) {
        return attachment.kind === 'image'
            ? helpers.createNode('image', { attachmentId: attachment.id, alt: label || null })
            : helpers.createNode(attachment.kind, { attachmentId: attachment.id, title: label || null });
    }
    if (isLoadableExternalUrl(href)) {
        const { kind } = mediaKindFromUrl(href);
        return kind === 'image'
            ? helpers.createNode('image', { src: href, alt: label || null })
            : helpers.createNode(kind, { src: href, title: label || null });
    }
    // http://：显示为指向原地址的链接，不交给浏览器加载（规范 4.4.1）
    if (isInsecureHttpUrl(href)) {
        return helpers.createTextNode(label || href, [{ type: 'link', attrs: { href } }]);
    }
    // 其余（javascript:、data:、相对地址……）按原文显示
    return helpers.createTextNode(String(token.raw ?? ''));
}

export const ImageNode = Node.create({
    name: 'image',
    group: 'block',
    atom: true,
    draggable: true,
    addAttributes() {
        return {
            attachmentId: attachmentIdAttr,
            src: externalSrcAttr,
            alt: { default: null },
            width: {
                default: null,
                parseHTML: (el: HTMLElement) => {
                    const width = Number.parseInt(el.getAttribute('width') ?? '', 10);
                    return Number.isFinite(width) && width > 0 ? width : null;
                },
            },
        };
    },
    parseHTML() {
        return [{ tag: 'img', getAttrs: acceptMediaElement }];
    },
    renderHTML({ HTMLAttributes }) {
        return ['img', mergeAttributes({ referrerpolicy: 'no-referrer', loading: 'lazy' }, HTMLAttributes)];
    },
    parseMarkdown: parseImageToken,
    renderMarkdown: (node: MdNode) => mediaToMarkdown('image', node.attrs?.alt, node.attrs),
});

function mediaNode(name: 'video' | 'audio') {
    return Node.create({
        name,
        group: 'block',
        atom: true,
        draggable: true,
        addAttributes() {
            return {
                attachmentId: attachmentIdAttr,
                src: externalSrcAttr,
                title: { default: null },
            };
        },
        parseHTML() {
            return [{ tag: name, getAttrs: acceptMediaElement }];
        },
        renderHTML({ HTMLAttributes }) {
            return [
                name,
                mergeAttributes({ controls: '', preload: 'none', referrerpolicy: 'no-referrer' }, HTMLAttributes),
            ];
        },
        renderMarkdown: (node: MdNode) => mediaToMarkdown(name, node.attrs?.title, node.attrs),
    });
}

export const VideoNode = mediaNode('video');
export const AudioNode = mediaNode('audio');

export const FileNode = Node.create({
    name: 'file',
    group: 'block',
    atom: true,
    draggable: true,
    addAttributes() {
        return {
            attachmentId: attachmentIdAttr,
            name: {
                default: '',
                parseHTML: (el: HTMLElement) => el.getAttribute('data-name') ?? el.textContent ?? '',
                renderHTML: (attrs: Attrs) => ({ 'data-name': String(attrs.name ?? '') }),
            },
            size: {
                default: null,
                parseHTML: (el: HTMLElement) => {
                    const size = Number(el.getAttribute('data-size') ?? Number.NaN);
                    return Number.isFinite(size) && size >= 0 ? size : null;
                },
                renderHTML: (attrs: Attrs) => (attrs.size == null ? {} : { 'data-size': String(attrs.size) }),
            },
        };
    },
    parseHTML() {
        return [
            {
                tag: 'div[data-type="file"]',
                getAttrs: (el) =>
                    typeof el !== 'string' && isAttachmentId(el.getAttribute('data-attachment-id')) ? null : false,
            },
        ];
    },
    renderHTML({ node, HTMLAttributes }) {
        return ['div', mergeAttributes({ 'data-type': 'file' }, HTMLAttributes), String(node.attrs.name ?? '')];
    },
    renderMarkdown: (node: MdNode) =>
        `[${escapeLabel(String(node.attrs?.name || TEXT.fileFallbackName))}](${ATTACHMENT_PREFIX}${String(node.attrs?.attachmentId ?? '')})`,
});

// ---------------------------------------------------------------------------
// 用行内 HTML 表达的标记：<u> <mark> <sup> <sub>
// ---------------------------------------------------------------------------

/**
 * 以 < 开头的行内规则的 start：返回下一个 < 的位置就够了。
 * marked 的文字规则本来就停在每个 < 前面，所以不用再往后找完整的标签；
 * 每次都从头找 `<mark>`（官方 Underline 的写法还要先把剩下的整段转成小写）会让一长串 < 的解析变成平方级：
 * 一万个 < 要将近一秒，两万个要三秒
 */
const nextAngle = (src: string): number => src.indexOf('<');

/**
 * 只认不带任何属性的精确写法（`<mark>`），带属性的（`<mark onclick=…>`）不匹配，
 * 落到「原始 HTML 一律当文字」那条规则上。写法照官方 Underline 的 tokenizer。
 */
function htmlTagMarkdown(markName: string, tag: string) {
    const open = `<${tag}>`;
    const openPattern = new RegExp(`^<${tag}>`, 'i');
    return {
        markdownTokenName: markName,
        parseMarkdown(token: MarkdownToken, helpers: MarkdownParseHelpers) {
            return helpers.applyMark(markName, helpers.parseInline(token.tokens ?? []));
        },
        renderMarkdown(node: JSONContent, helpers: MarkdownRendererHelpers) {
            return `<${tag}>${helpers.renderChildren(node)}</${tag}>`;
        },
        markdownTokenizer: {
            name: markName,
            level: 'inline' as const,
            start: nextAngle,
            tokenize(src: string, _tokens: MarkdownToken[], lexer: MarkdownLexerConfiguration) {
                if (!openPattern.test(src)) return undefined;
                // 找结束标签，跳过反斜杠转义和行内代码里的内容
                const delimiters = new RegExp(`\\\\[\\s\\S]|\`+|<\\/${tag}>`, 'gi');
                delimiters.lastIndex = open.length;
                for (let match = delimiters.exec(src); match; match = delimiters.exec(src)) {
                    if (match[0].startsWith('`')) {
                        const codeSpan = /^(`+)([^`]|[^`][\s\S]*?[^`])\1(?!`)/.exec(src.slice(match.index));
                        if (codeSpan) delimiters.lastIndex = match.index + codeSpan[0].length;
                    } else if (!match[0].startsWith('\\')) {
                        const text = src.slice(open.length, match.index);
                        if (!text) return undefined;
                        return {
                            type: markName,
                            raw: src.slice(0, delimiters.lastIndex),
                            text,
                            tokens: lexer.inlineTokens(text),
                        };
                    }
                }
                return undefined;
            },
        },
    };
}

/**
 * 颜色属性（文字颜色和高亮共用）：预设存名字，渲染成 data-color，色值由样式按明暗主题给出；
 * 自定义的存 #rrggbb，渲染成 data-color 加上行内样式：属性写原来的颜色（浅色主题下原样显示），深色主题的放在变量里，
 * 按对比度调整过（core/colors.ts）。不认识的写法不解析（粘贴进来的别处的颜色一律不要）。
 */
function colorAttribute(presets: readonly string[], kind: 'text' | 'highlight') {
    return {
        color: {
            default: null,
            parseHTML: (element: HTMLElement) => normalizeColor(element.getAttribute('data-color'), presets),
            renderHTML: (attributes: { color?: unknown }) => {
                const color = normalizeColor(attributes.color, presets);
                if (!color) return {};
                if (!isCustomColor(color)) return { 'data-color': color };
                const { property, light, dark } = customColorStyle(color, kind);
                return { 'data-color': color, style: `${property}: ${light}; ${DARK_COLOR_VAR}: ${dark}` };
            },
        },
    };
}

/**
 * 高亮（schema v3 起可以选颜色）。属性 color 是 HIGHLIGHT_COLORS 里除 yellow 以外的名字，或者 #rrggbb；
 * 默认的黄色不写颜色（v1、v2 的高亮就是这样存的）。Markdown 里只有 <mark>，颜色丢掉。
 */
const SnHighlight = Highlight.extend({
    ...htmlTagMarkdown('highlight', 'mark'),
    addAttributes() {
        return colorAttribute(
            HIGHLIGHT_COLORS.filter((color) => color !== 'yellow'),
            'highlight',
        );
    },
});

/**
 * 文字颜色（schema v2；v3 起可以是自定义的 #rrggbb）。渲染成 <span class="sn-color" data-color="…">。
 * Markdown 里没有颜色：转成 Markdown 时只留文字。
 */
const TextColorMark = Mark.create({
    name: 'textColor',
    addAttributes() {
        return colorAttribute(TEXT_COLORS, 'text');
    },
    parseHTML() {
        return [
            {
                tag: 'span[data-color]',
                getAttrs: (element: HTMLElement) =>
                    normalizeColor(element.getAttribute('data-color'), TEXT_COLORS) ? null : false,
            },
        ];
    },
    renderHTML({ HTMLAttributes }) {
        return ['span', mergeAttributes({ class: 'sn-color' }, HTMLAttributes), 0];
    },
    renderMarkdown(node: JSONContent, helpers: MarkdownRendererHelpers) {
        return helpers.renderChildren(node);
    },
});
const SnSuperscript = Superscript.extend(htmlTagMarkdown('superscript', 'sup'));
/** 下划线：换掉官方自带的 Markdown 规则（它的 start 是平方级的，见 nextAngle），写法和别的标签一样 */
const SnUnderline = Underline.extend(htmlTagMarkdown('underline', 'u'));
const SnSubscript = Subscript.extend(htmlTagMarkdown('subscript', 'sub'));

/** `<br>`、`<br/>` → 硬换行。原始 HTML 关掉以后需要单独放行 */
const HtmlBreak = Extension.create({
    name: 'snHtmlBreak',
    markdownTokenizer: {
        name: 'snHtmlBreak',
        level: 'inline',
        start: nextAngle,
        tokenize(src: string) {
            const match = /^<br\s*\/?>/i.exec(src);
            // 复用 marked 自带的 br 类型，交给 HardBreak 的解析规则
            return match ? { type: 'br', raw: match[0] } : undefined;
        },
    },
});

// ---------------------------------------------------------------------------
// 段落、代码块、链接
// ---------------------------------------------------------------------------

/** 段落里每一行的行首：标题、列表、分隔线或 Setext 下划线、表格行。不转义的话转回来会变成别的块 */
export function escapeLineStarts(markdown: string): string {
    return markdown
        .split('\n')
        .map((line) =>
            line
                .replace(/^(\s{0,3})(#{1,6})(?=\s|$)/, '$1\\$2')
                .replace(/^(\s{0,3})(\d{1,9})([.)])(?=\s|$)/, '$1$2\\$3')
                .replace(/^(\s{0,3})([-+])(?=\s|$)/, '$1\\$2')
                .replace(/^(\s{0,3})([-=])(?=[-=\s]*$)/, '$1\\$2')
                .replace(/^(\s{0,3})\|/, '$1\\|'),
        )
        .join('\n');
}

/** 图片、视频、音频、文件在 schema 里是块，但 Markdown 的图片和链接语法是行内的 */
const BLOCK_ATOMS = new Set(['image', 'video', 'audio', 'file']);

const SnParagraph = Paragraph.extend({
    /**
     * 官方只处理「整段只有一张图」。夹在文字中间的图片、同一段里两张图、带链接的图片
     * 会产出不合 schema 的文档，这里把它们拆成独立的块（带链接的图片保留图片、丢掉链接）。
     */
    parseMarkdown: (token: MarkdownToken, helpers: MarkdownParseHelpers) => {
        const inline = helpers.parseInline(token.tokens ?? []);
        if (!inline.some((node) => BLOCK_ATOMS.has(node.type ?? ''))) {
            const only = inline.length === 1 ? inline[0] : undefined;
            // 序列化时用来占位空段落的 &nbsp;（见下面的 renderMarkdown）
            if (only?.type === 'text' && (only.text === '&nbsp;' || only.text === ' ')) {
                return helpers.createNode('paragraph', undefined, []);
            }
            return helpers.createNode('paragraph', undefined, inline);
        }
        const blocks: JSONContent[] = [];
        let run: JSONContent[] = [];
        const flush = () => {
            // 只剩空白和换行的片段不单独成段
            const meaningful = run.some((node) =>
                node.type === 'text' ? (node.text ?? '').trim() !== '' : node.type !== 'hardBreak',
            );
            if (meaningful) blocks.push({ type: 'paragraph', content: run });
            run = [];
        };
        for (const node of inline) {
            if (BLOCK_ATOMS.has(node.type ?? '')) {
                flush();
                // 块级节点不能带标记（例如被链接包住的图片）
                const { marks: _marks, ...bare } = node;
                blocks.push(bare);
            } else {
                run.push(node);
            }
        }
        flush();
        return blocks;
    },
    // 官方只转义行内符号，不管行首。段落文字以 "# "、"1. "、"- " 开头时，输出再解析会变成标题和列表
    renderMarkdown: (node: MdNode, helpers: MarkdownRendererHelpers, context: RenderContext) => {
        const content = Array.isArray(node.content) ? node.content : [];
        if (content.length === 0) {
            // 连续的空段落：第二个起用 &nbsp; 占位，否则多个空行会被合并
            const previous = context.previousNode;
            const previousEmpty =
                previous?.type === 'paragraph' && !(Array.isArray(previous.content) && previous.content.length);
            return previousEmpty ? '&nbsp;' : '';
        }
        return escapeLineStarts(helpers.renderChildren(content));
    },
});

/** 代码块的 Markdown 规则。富文本编辑器用的带高亮的代码块也用这一份（rich/node-views.ts） */
export const codeBlockMarkdown = {
    // 信息串只取第一个词：```python title="a.py" → language = python
    parseMarkdown: (token: MarkdownToken, helpers: MarkdownParseHelpers) => {
        const raw = String(token.raw ?? '');
        if (!raw.startsWith('```') && !raw.startsWith('~~~') && token.codeBlockStyle !== 'indented') return [];
        const language =
            String(token.lang ?? '')
                .trim()
                .split(/\s+/)[0] || null;
        const text = String(token.text ?? '');
        return helpers.createNode('codeBlock', { language }, text ? [helpers.createTextNode(text)] : []);
    },
    // 围栏要比内容里最长的一串反引号多一个，否则内容里的 ``` 会提前结束代码块
    renderMarkdown: (node: MdNode, helpers: MarkdownRendererHelpers) => {
        const language = String(node.attrs?.language || '').replace(/[`\s]/g, '');
        const body = node.content ? helpers.renderChildren(node.content) : '';
        const longest = Math.max(0, ...(body.match(/`+/g) ?? []).map((run) => run.length));
        const fence = '`'.repeat(Math.max(3, longest + 1));
        return `${fence}${language}\n${body}\n${fence}`;
    },
};

const SnCodeBlock = CodeBlock.extend(codeBlockMarkdown);

const SnLink = Link.extend({
    // 规范 4.2：链接只有 href 一个属性。官方的定义还会把 target、rel、class、title 存进文档，
    // 粘贴进来的 <a target="_self" class="…"> 会原样留下来。这里只留 href，rel 和 target 在显示时统一加
    addAttributes() {
        return { href: { default: null, parseHTML: (el: HTMLElement) => el.getAttribute('href') } };
    },
    parseMarkdown: (token: MarkdownToken, helpers: MarkdownParseHelpers) => {
        const href = String(token.href ?? '');
        const attachment = parseAttachmentUrl(href);
        if (attachment) {
            // [文件名](sn-attachment:<id>) → 文件节点（块级，由段落规则负责把它从段落里拆出来）
            return helpers.createNode('file', { attachmentId: attachment.id, name: unescapeLabel(token.text) });
        }
        // javascript:、data:、相对地址等：不建立链接，按原文显示
        if (!isAllowedLinkHref(href)) return helpers.createTextNode(String(token.raw ?? ''));
        return helpers.applyMark('link', helpers.parseInline(token.tokens ?? []), { href });
    },
}).configure({
    openOnClick: false,
    isAllowedUri: (url: string) => isAllowedLinkHref(url),
    HTMLAttributes: { rel: 'noopener noreferrer nofollow', target: '_blank' },
});

// ---------------------------------------------------------------------------
// 不渲染的语法：原始 HTML、脚注定义
// ---------------------------------------------------------------------------

/**
 * 块级原始 HTML：原文放进一个段落，逐字显示。
 * 默认行为是把它交给 schema 的 HTML 解析（等同于粘贴 HTML）：`<img src="https://…">` 会变成
 * 图片节点并真的发出请求，`<script>` 的内容被静默吞掉。接管 html token 之后这条路就不通了。
 */
const RawHtmlAsText = Extension.create({
    name: 'snRawHtmlAsText',
    markdownTokenName: 'html',
    parseMarkdown: (token: MarkdownToken, helpers: MarkdownParseHelpers) => {
        const text = String(token.raw ?? token.text ?? '').replace(/\s+$/, '');
        if (!text) return [];
        return helpers.createNode('paragraph', undefined, [helpers.createTextNode(text)]);
    },
});

/** start 回调只需要看到当前段落结束（下一个空行）为止，不能扫整个剩余源码 */
function paragraphScope(src: string): string {
    const end = src.indexOf('\n\n');
    return end < 0 ? src : src.slice(0, end + 1);
}

/**
 * 脚注定义 `[^1]: 内容`：marked 会把它当成「链接引用定义」整行吃掉，预览里就看不到了。
 * schema v1 没有脚注，应当按文字显示，所以抢在 marked 之前把这一行变成字面段落。
 */
const FootnoteDefAsText = Extension.create({
    name: 'snFootnoteDefAsText',
    markdownTokenName: 'snFootnoteDef',
    markdownTokenizer: {
        name: 'snFootnoteDef',
        level: 'block',
        // 只认换行之后的位置（原因同 math.ts 里的公式块）
        start: (src: string) => {
            const i = paragraphScope(src).search(/\n {0,3}\[\^[^\]\n]+\]:/);
            return i < 0 ? -1 : i + 1;
        },
        tokenize(src: string) {
            const match = /^ {0,3}\[\^[^\]\n]+\]:[^\n]*(?:\n(?! {0,3}\[\^|\n)[^\n]+)*(?:\n|$)/.exec(src);
            return match ? { type: 'snFootnoteDef', raw: match[0], text: match[0].replace(/\s+$/, '') } : undefined;
        },
    },
    parseMarkdown: (token: MarkdownToken, helpers: MarkdownParseHelpers) =>
        helpers.createNode('paragraph', undefined, [helpers.createTextNode(String(token.text ?? ''))]),
});

// ---------------------------------------------------------------------------
// 解析性能：官方的两个块级 tokenizer 在长文档上是平方级的
// ---------------------------------------------------------------------------
// marked 在「每一个块的起始位置」都会把剩余的全部源码交给每个块级扩展的 tokenize，
// 每尝试一个段落还会调用一次所有扩展的 start。官方实现里：
//   - TaskList 的 tokenize 第一步就是把整个剩余源码按行切开；
//   - Table 的 start 也是切开全部源码之后只看前两行。
// 1 MiB、约 4700 个块的文档因此要 3 秒以上。下面两个包装只在前面加一个便宜的判断，
// 解析结果不变（test/perf.test.ts 对比了两者的输出）。

type Tokenizer = NonNullable<(typeof TaskList)['config']['markdownTokenizer']>;

const officialTaskTokenizer = TaskList.config.markdownTokenizer as Tokenizer;
const TASK_ITEM_START = /^[ \t]*[-+*][ \t]+\[[ xX]\][ \t]/;

const FastTaskList = TaskList.extend({
    markdownTokenizer: {
        ...officialTaskTokenizer,
        tokenize(src, tokens, lexer) {
            if (!TASK_ITEM_START.test(src)) return undefined;
            // 任务列表到「空行后面跟着一个顶格的、不是列表项的行」为止，后面的源码不必交给官方实现去切
            const cut = src.search(/\n\n(?=[^\s\-+*])/);
            return officialTaskTokenizer.tokenize(cut < 0 ? src : src.slice(0, cut + 1), tokens, lexer);
        },
    },
});

const officialTableTokenizer = Table.config.markdownTokenizer as Tokenizer;

const FastTable = Table.extend({
    markdownTokenizer: {
        ...officialTableTokenizer,
        // 与官方相同的判断（第一行含 |，第二行是分隔行），但不切开整个剩余源码
        start(src: string) {
            const firstEnd = src.indexOf('\n');
            if (firstEnd < 0) return -1;
            const secondEnd = src.indexOf('\n', firstEnd + 1);
            const separator = src.slice(firstEnd + 1, secondEnd < 0 ? src.length : secondEnd);
            if (!/^[ \t|:]*-[ \t|:-]*$/.test(separator) || !separator.includes('|')) return -1;
            return src.slice(0, firstEnd).includes('|') ? 0 : -1;
        },
    },
});

/** 规范 4.1：有序列表只有 start 一个属性。官方的定义还有 type（a、i 之类的编号样式），v1 不包含 */
const SnOrderedList = OrderedList.extend({
    addAttributes() {
        return {
            start: {
                default: 1,
                parseHTML: (el: HTMLElement) => {
                    const start = Number.parseInt(el.getAttribute('start') ?? '', 10);
                    return Number.isFinite(start) ? start : 1;
                },
            },
        };
    },
});

/**
 * v1 不支持合并单元格。属性本身去不掉（表格的编辑逻辑依赖它们），
 * 所以在入口处把粘贴进来的 colspan / rowspan 一律当作 1，缺的单元格由表格插件补齐。
 */
function noSpans<T extends { parent?: (() => Record<string, unknown>) | null }>(context: T) {
    return {
        ...context.parent?.(),
        colspan: { default: 1, parseHTML: () => 1 },
        rowspan: { default: 1, parseHTML: () => 1 },
    };
}

const SnTableCell = TableCell.extend({
    addAttributes() {
        return noSpans(this);
    },
});
const SnTableHeader = TableHeader.extend({
    addAttributes() {
        return noSpans(this);
    },
});

// ---------------------------------------------------------------------------
// 组装
// ---------------------------------------------------------------------------

/** 富文本编辑器用带显示逻辑的版本替换这几个节点；节点名和属性必须不变 */
export interface NodeOverrides {
    image?: AnyExtension;
    video?: AnyExtension;
    audio?: AnyExtension;
    file?: AnyExtension;
    codeBlock?: AnyExtension;
    taskItem?: AnyExtension;
    inlineMath?: AnyExtension;
    blockMath?: AnyExtension;
}

/** 只用于性能对比测试：换回官方原样的任务列表和表格分词器 */
export interface SchemaOptions {
    officialTokenizers?: boolean;
}

export function schemaExtensions(overrides: NodeOverrides = {}, options: SchemaOptions = {}): AnyExtension[] {
    return [
        FootnoteDefAsText,
        StarterKit.configure({
            heading: { levels: [1, 2, 3, 4] },
            link: false,
            paragraph: false,
            codeBlock: false,
            orderedList: false,
            // 文档末尾不自动补空段落：只是打开一篇笔记不应该改动它的内容
            trailingNode: false,
            underline: false,
        }),
        SnUnderline,
        SnParagraph,
        SnOrderedList,
        overrides.codeBlock ?? SnCodeBlock,
        SnLink,
        options.officialTokenizers ? TaskList : FastTaskList,
        overrides.taskItem ?? TaskItem.configure({ nested: true }),
        (options.officialTokenizers ? Table : FastTable).configure({ resizable: false }),
        TableRow,
        SnTableHeader,
        SnTableCell,
        SnHighlight,
        TextColorMark,
        SnSuperscript,
        SnSubscript,
        HtmlBreak,
        RawHtmlAsText,
        overrides.image ?? ImageNode,
        overrides.video ?? VideoNode,
        overrides.audio ?? AudioNode,
        overrides.file ?? FileNode,
        overrides.blockMath ?? BlockMath,
        overrides.inlineMath ?? InlineMath,
    ];
}
