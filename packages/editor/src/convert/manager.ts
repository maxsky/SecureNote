// Markdown ⇄ 文档 JSON 的底层：加固过的解析器实例，和解析结果的整理与校验。
import { type AnyExtension, type JSONContent, getSchema } from '@tiptap/core';
import { MarkdownManager } from '@tiptap/markdown';
import { type MarkType, type NodeType, Node as PMNode, type Schema } from '@tiptap/pm/model';
import { Marked, type Tokens } from 'marked';

import type { DocNode } from '../core/types';
import { schemaExtensions } from '../schema/extensions';

/** 只在开头匹配的正则：等同于原来的 ^ 写法，多了 y 标志。用同一个实例反复匹配，所以每次都从头开始 */
class AnchoredRegExp extends RegExp {
    constructor(source: RegExp) {
        super(source.source, `${source.flags}y`);
    }
    override exec(text: string) {
        this.lastIndex = 0;
        return super.exec(text);
    }
}

/**
 * marked 的这几条块级规则以 ^ 开头，但 Safari 的引擎（JavaScriptCore）不会在开头不匹配时就停下，
 * 而是把后面的每个位置都试一遍：每切一块就扫一遍剩下的全文，15 万字要 6 秒。加上 y 标志就只试开头。
 */
export const ANCHORED_BLOCK_RULES = ['blockquote', 'hr', 'html', 'lheading', 'table'] as const;

function anchorBlockRules(marked: Marked): void {
    const tokenizer = marked.defaults.tokenizer!;
    type Rules = typeof tokenizer.rules;
    const cache = new WeakMap<Rules['block'], Rules['block']>();
    let current = tokenizer.rules;
    // 每次解析时 marked 都会给 tokenizer.rules 重新赋值，所以在赋值的地方换
    Object.defineProperty(tokenizer, 'rules', {
        get: () => current,
        set(rules: Rules) {
            let block = cache.get(rules.block);
            if (!block) {
                block = { ...rules.block };
                for (const name of ANCHORED_BLOCK_RULES) block[name] = new AnchoredRegExp(block[name]);
                cache.set(rules.block, block);
            }
            current = { ...rules, block };
        },
    });
}

/**
 * 加固后的 marked 实例（规范 10.4）：
 *  - 独立实例，不用全局单例。官方默认用全局的 `marked` 并就地注册规则，
 *    同一页面里有两个解析器（或别的代码也用 marked）时会互相污染；
 *  - 行内的原始 HTML（标签、注释、<!DOCTYPE>、CDATA）一律变成字面文字。
 *    用 escape 类型而不是 text 类型：@tiptap/markdown 对 text 会做 HTML 实体解码，escape 原样保留；
 *  - 块级的原始 HTML 由 schema/extensions.ts 里的 RawHtmlAsText 接管。
 * anchored: false 只给测试用，和原版的规则对照。
 * 放行的行内标签（<u> <mark> <sup> <sub> <br>）是各自扩展的自定义规则，marked 先于内置规则尝试它们。
 */
export function createSafeMarked({ anchored = true } = {}): Marked {
    const marked = new Marked();
    marked.use({
        gfm: true,
        tokenizer: {
            tag(src: string) {
                const match = this.rules.inline.tag.exec(src);
                if (!match) return undefined;
                return { type: 'escape', raw: match[0], text: match[0] } as Tokens.Escape as never;
            },
        },
    });
    if (anchored) anchorBlockRules(marked);
    return marked;
}

const EMPHASIS = new Set(['bold', 'italic', 'strike']);
const PUNCTUATION = /[\p{P}\p{S}]/u;
const leadingPunctuation = (text: string) => /^[\p{P}\p{S}]+/u.exec(text)?.[0] ?? '';
const trailingPunctuation = (text: string) => /[\p{P}\p{S}]+$/u.exec(text)?.[0] ?? '';
const hasMark = (node: JSONContent | undefined, type: string) => !!node?.marks?.some((mark) => mark.type === type);
const withoutMarks = (node: JSONContent, types: string[]): JSONContent => {
    const marks = (node.marks ?? []).filter((mark) => !types.includes(mark.type));
    const { marks: _marks, ...rest } = node;
    return marks.length ? { ...rest, marks } : rest;
};

/**
 * 中文里的强调边界（规范 5.0）。
 * CommonMark 的定界符规则：结束的 ** 前面是标点、后面紧跟文字时，它不算结束标记。
 * 「**注意：**这里」原样输出后，任何标准的解析器都会把星号当成文字显示出来。
 * 所以序列化之前把紧贴边界的标点挪到标记外面：「**注意**：这里」。
 * 只影响派生的 Markdown，不改文档 JSON。
 */
export function moveBoundaryPunctuation(node: JSONContent): JSONContent {
    if (!Array.isArray(node.content)) return node;
    if (!node.content.some((child) => child.type === 'text')) {
        return { ...node, content: node.content.map(moveBoundaryPunctuation) };
    }
    const out: JSONContent[] = [];
    const source = node.content;
    source.forEach((child, index) => {
        const marks = child.marks ?? [];
        if (child.type !== 'text' || !child.text || !marks.some((mark) => EMPHASIS.has(mark.type))) {
            out.push(child);
            return;
        }
        const previous = source[index - 1];
        const next = source[index + 1];
        let text = child.text;
        let head = '';
        let tail = '';
        const emphasis = marks.filter((mark) => EMPHASIS.has(mark.type)).map((mark) => mark.type);
        const closing = emphasis.filter((type) => !hasMark(next, type));
        const opening = emphasis.filter((type) => !hasMark(previous, type));
        // 结束边界：标记内以标点结尾，标记外紧跟非空白、非标点
        const after = next?.type === 'text' ? (next.text ?? '').slice(0, 1) : next ? 'x' : '';
        if (closing.length && after && !/\s/.test(after) && !PUNCTUATION.test(after)) {
            tail = trailingPunctuation(text);
            text = text.slice(0, text.length - tail.length);
        }
        // 开始边界：标记内以标点开头，标记外紧挨非空白、非标点
        const before = previous?.type === 'text' ? (previous.text ?? '').slice(-1) : previous ? 'x' : '';
        if (opening.length && before && !/\s/.test(before) && !PUNCTUATION.test(before)) {
            head = leadingPunctuation(text);
            text = text.slice(head.length);
        }
        if (head) out.push({ ...withoutMarks(child, opening), text: head });
        if (text) out.push({ ...child, text });
        if (tail) out.push({ ...withoutMarks(child, closing), text: tail });
    });
    return { ...node, content: out };
}

export function createManager(extensions: AnyExtension[]): MarkdownManager {
    const manager = new MarkdownManager({ extensions, marked: createSafeMarked() as never });
    // 文字节点的转义写死在 MarkdownManager 的私有方法里，扩展改不了。
    // 官方只转义 \ ` * _ [ ] ~ ，不转义 $：文字「$5 和 $6」再解析会变成行内公式。这里补上 $。
    // 这是对私有方法的覆盖，升级 @tiptap/markdown 后靠固定样例测试（test/markdown-fixtures.test.ts）盯住。
    (manager as unknown as { escapeMarkdownSyntax(text: string): string }).escapeMarkdownSyntax = (text) =>
        text.replace(/([\\`*_[\]~$])/g, '\\$1');
    const serialize = manager.serialize.bind(manager);
    // 表格的输出前后各带一个换行，文档以表格开头或结尾时会多出空行，这里去掉
    manager.serialize = (doc: JSONContent) => serialize(moveBoundaryPunctuation(doc)).replace(/^\n+|\n+$/g, '');
    return manager;
}

let shared: { manager: MarkdownManager; schema: Schema } | null = null;

/** 整个包共用的一份解析器和 schema。建一次要几毫秒，用到时才建 */
export function getShared() {
    if (!shared) {
        const extensions = schemaExtensions();
        shared = { manager: createManager(extensions), schema: getSchema(extensions) };
    }
    return shared;
}

/**
 * 按 schema 的互斥规则整理标记。
 * 例如 **`x`** 会解析出 code + bold，而 schema 里 code 与其它标记互斥，不整理就通不过校验。
 */
export function fixMarks(schema: Schema, node: JSONContent, parentType?: NodeType): JSONContent {
    if (node.type === 'text') {
        if (!node.marks?.length) return node;
        let set: readonly ReturnType<MarkType['create']>[] = [];
        for (const mark of node.marks) {
            const type = schema.marks[mark.type];
            if (!type) continue;
            if (parentType && !parentType.allowsMarkType(type)) continue;
            set = type.create(mark.attrs).addToSet(set);
        }
        const { marks: _marks, ...rest } = node;
        return set.length ? { ...rest, marks: set.map((mark) => mark.toJSON()) } : rest;
    }
    if (!Array.isArray(node.content)) return node;
    const type = node.type ? schema.nodes[node.type] : undefined;
    return { ...node, content: node.content.map((child) => fixMarks(schema, child, type)) };
}

/** 用 schema 把 JSON 过一遍：补全默认属性，并校验内容是否合法。不合法时抛错 */
export function normalizeNode(schema: Schema, json: JSONContent): DocNode {
    const node = PMNode.fromJSON(schema, json);
    node.check();
    return node.toJSON() as DocNode;
}

export interface ParsedDoc {
    doc: DocNode;
    /** 解析抛错或结果不符合 schema 时为 true：此时 doc 是「整篇源码放进一个代码块」的兜底文档 */
    fallback: boolean;
    error: string | null;
}

const EMPTY_DOC: DocNode = { type: 'doc', content: [{ type: 'paragraph' }] };

/** 解析失败时的兜底：源码原样放进一个代码块，至少内容不丢 */
export function sourceAsCodeBlock(source: string): DocNode {
    return { type: 'codeBlock', attrs: { language: null }, content: [{ type: 'text', text: source }] };
}

/**
 * Markdown → 文档 JSON。永不抛错，结果一定符合 schema。
 * 默认的解析结果可能不合法（互斥的标记、空文档），所以这里整理、校验之后才算数（规范 10.4）。
 */
export function parseMarkdown(manager: MarkdownManager, schema: Schema, markdown: string): ParsedDoc {
    const fallback = (error: unknown): ParsedDoc => ({
        doc: markdown.trim() ? { type: 'doc', content: [sourceAsCodeBlock(markdown)] } : EMPTY_DOC,
        fallback: true,
        error: String((error as Error)?.message ?? error),
    });
    let json: JSONContent;
    try {
        json = manager.parse(markdown);
    } catch (error) {
        return fallback(error);
    }
    if (!json.content?.length) return { doc: EMPTY_DOC, fallback: false, error: null };
    try {
        return { doc: normalizeNode(schema, fixMarks(schema, json)), fallback: false, error: null };
    } catch (error) {
        return fallback(error);
    }
}
