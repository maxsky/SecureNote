// 文档节点 → 原生阅读视图直接能画的样子：颜色、链接、媒体地址按编辑器包的规则核对好，代码高亮好。
// 桌面版那边（apps/desktop/macos/Sources/Reader）只管排版，规则不再写一遍。
import { isAttachmentId } from '../core/attachments';
import { customColorStyle } from '../core/colors';
import { hostnameOf, isAllowedLinkHref, isInsecureHttpUrl, isLoadableExternalUrl } from '../core/media-kind';
import { headingLevel } from '../core/outline';
import { type DocNode, HIGHLIGHT_COLORS, isCustomColor, normalizeColor, TEXT_COLORS } from '../core/types';
import { codeLanguageLabel } from '../viewer/languages';
import { type CodeRun, highlightRuns } from './highlight';

/** 预设的颜色是名字，自定义的是浅色、深色两种主题下的色值 */
type Color = string | [light: string, dark: string];

interface TextNode {
    type: 'text';
    text: string;
    /** b 粗 i 斜 s 删除线 u 下划线 c 等宽 ^ 上标 _ 下标，按需拼在一起 */
    style?: string;
    color?: Color;
    highlight?: Color;
    href?: string;
}

interface MediaNode {
    type: 'image' | 'video' | 'audio' | 'file';
    /** 附件的 id；外部地址用 url */
    id?: string;
    url?: string;
    /** url 的域名。没有时不能加载：http:// 的只当链接，其它的只显示地址 */
    host?: string;
    link?: boolean;
    name?: string;
    width?: number;
    size?: number;
}

type ReaderNode =
    | TextNode
    | MediaNode
    | { type: 'break' }
    | { type: 'math'; latex: string; block?: true }
    | { type: 'code'; text: string; label: string; runs?: CodeRun[]; diagram?: true }
    | { type: 'unknown'; name: string }
    | { type: 'heading'; level: number; content: ReaderNode[] }
    | { type: 'ordered'; start: number; content: ReaderNode[] }
    | { type: 'task'; checked: boolean; content: ReaderNode[] }
    | { type: 'cell'; header: boolean; colspan: number; rowspan: number; align?: string; content: ReaderNode[] }
    | { type: 'paragraph' | 'quote' | 'bullet' | 'tasks' | 'item' | 'table' | 'row' | 'rule'; content: ReaderNode[] };

/** 和只读渲染器一样：嵌套太深的不再往下画 */
const MAX_DEPTH = 100;

const CONTAINERS: Record<string, 'paragraph' | 'quote' | 'bullet' | 'tasks' | 'item' | 'table' | 'row' | 'rule'> = {
    paragraph: 'paragraph',
    blockquote: 'quote',
    bulletList: 'bullet',
    taskList: 'tasks',
    listItem: 'item',
    table: 'table',
    tableRow: 'row',
    horizontalRule: 'rule',
};

const STYLES: Record<string, string> = {
    bold: 'b',
    italic: 'i',
    strike: 's',
    underline: 'u',
    code: 'c',
    superscript: '^',
    subscript: '_',
};

const str = (value: unknown): string | undefined => (typeof value === 'string' && value ? value : undefined);
const num = (value: unknown): number | undefined =>
    typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : undefined;
const span = (value: unknown): number => Math.min(Math.max(Math.trunc(Number(value)) || 1, 1), 100);

function colorOf(value: unknown, presets: readonly string[], kind: 'text' | 'highlight'): Color | undefined {
    const color = normalizeColor(value, presets);
    if (!color) return undefined;
    if (!isCustomColor(color)) return color;
    const { light, dark } = customColorStyle(color, kind);
    return [light, dark];
}

function prepareText(node: DocNode): TextNode {
    const out: TextNode = { type: 'text', text: node.text ?? '' };
    // 文档可能来自更新的版本，或者是坏的：形状不对的标记跳过
    for (const mark of Array.isArray(node.marks) ? node.marks : []) {
        const type = mark?.type;
        if (typeof type !== 'string') continue;
        if (Object.hasOwn(STYLES, type)) out.style = (out.style ?? '') + STYLES[type];
        else if (type === 'highlight') {
            out.highlight = colorOf(mark.attrs?.color, HIGHLIGHT_COLORS, 'highlight') ?? 'yellow';
        } else if (type === 'textColor') out.color = colorOf(mark.attrs?.color, TEXT_COLORS, 'text');
        else if (type === 'link' && isAllowedLinkHref(mark.attrs?.href)) out.href = mark.attrs!.href.trim();
    }
    return out;
}

function prepareMedia(type: MediaNode['type'], attrs: Record<string, unknown>): MediaNode {
    const out: MediaNode = { type, name: str(attrs.name) ?? str(attrs.alt) ?? str(attrs.title) };
    if (type === 'image') out.width = num(attrs.width);
    if (type === 'file') out.size = num(attrs.size);
    if (attrs.attachmentId || type === 'file') {
        if (isAttachmentId(attrs.attachmentId)) out.id = attrs.attachmentId;
        return out;
    }
    const url = typeof attrs.src === 'string' ? attrs.src.trim() : '';
    out.url = url;
    if (isLoadableExternalUrl(url)) out.host = hostnameOf(url);
    else if (isInsecureHttpUrl(url)) out.link = true;
    return out;
}

const textOf = (node: DocNode, depth = 0): string =>
    typeof node?.text === 'string'
        ? node.text
        : depth < MAX_DEPTH && Array.isArray(node?.content)
          ? node.content.map((child) => textOf(child, depth + 1)).join('')
          : '';

export function prepareNode(node: DocNode, depth = 0): ReaderNode {
    const type = typeof node?.type === 'string' ? node.type : '?';
    if (type === 'text') return prepareText(node);
    if (depth > MAX_DEPTH) return { type: 'unknown', name: type };
    const attrs = (node?.attrs && typeof node.attrs === 'object' ? node.attrs : {}) as Record<string, unknown>;
    const content = () =>
        (Array.isArray(node?.content) ? node.content : []).map((child) => prepareNode(child, depth + 1));
    if (Object.hasOwn(CONTAINERS, type)) return { type: CONTAINERS[type]!, content: content() };
    switch (type) {
        case 'heading':
            return { type, level: headingLevel(attrs.level), content: content() };
        case 'orderedList':
            return {
                type: 'ordered',
                start: Number.isInteger(attrs.start) ? (attrs.start as number) : 1,
                content: content(),
            };
        case 'taskItem':
            return { type: 'task', checked: !!attrs.checked, content: content() };
        case 'tableHeader':
        case 'tableCell':
            return {
                type: 'cell',
                header: type === 'tableHeader',
                colspan: span(attrs.colspan),
                rowspan: span(attrs.rowspan),
                align: str(attrs.align),
                content: content(),
            };
        case 'hardBreak':
            return { type: 'break' };
        case 'inlineMath':
            return { type: 'math', latex: str(attrs.latex) ?? '' };
        case 'blockMath':
            return { type: 'math', latex: str(attrs.latex) ?? '', block: true };
        case 'codeBlock': {
            const text = textOf(node);
            return {
                type: 'code',
                text,
                label: codeLanguageLabel(attrs.language),
                runs: highlightRuns(attrs.language, text) ?? undefined,
                ...(attrs.language === 'mermaid' ? { diagram: true as const } : {}),
            };
        }
        case 'image':
        case 'video':
        case 'audio':
        case 'file':
            return prepareMedia(type, attrs);
        default:
            return { type: 'unknown', name: type };
    }
}
