// 按顶层块解析 Markdown，并缓存每一块的结果。预览用它做到「只重新解析变化的块」（规范 10.4）。
//
// 做法：先用 marked 把整篇切成顶层块（很快，1 MiB 约 80 毫秒），每一块的源码作为缓存的键；
// 没见过的块才单独解析成文档节点。纯计算、不碰 DOM，所以放在 Worker 里跑。
import type { JSONContent } from '@tiptap/core';
import type { TokensList } from 'marked';

import { ATTACHMENT_PREFIX, attachmentIdsFromDoc } from '../core/attachments';
import { docToExcerpt } from '../core/excerpt';
import { type HeadingEntry, headingLevel, headingText, isHeadingNode } from '../core/outline';
import type { DocNode } from '../core/types';
import { fixMarks, getShared, normalizeNode, sourceAsCodeBlock } from './manager';

export interface ParsedBlock {
    /** 这一块内容的标识：同样的源码（在同样的链接引用定义下）得到同一个标识 */
    key: string;
    /** 这一块在源码里的起始行（0 起），滚动同步用 */
    line: number;
    /** 解析出的文档节点。通常是一个；段落里夹着图片时会拆成几个 */
    nodes: DocNode[];
}

/** 这些块里可能有引用式链接 `[文字][r]`，解析时要带上全篇的链接引用定义 */
export const MAY_REFERENCE = new Set(['paragraph', 'heading', 'blockquote', 'list', 'table', 'taskList']);

/** 解析一个顶层块的源码。definitions 是它要用到的链接引用定义（前面带空行），没有时为空 */
export function parseBlock(raw: string, definitions: string): DocNode[] {
    const { manager, schema } = getShared();
    let content: JSONContent[];
    try {
        // 去掉块尾的空行：整篇解析时多出来的空行会变成空段落，预览不需要它们
        content = manager.parse(raw.replace(/\s+$/, '') + definitions).content ?? [];
    } catch {
        return [sourceAsCodeBlock(raw)];
    }
    return content.map((node) => {
        try {
            return normalizeNode(schema, fixMarks(schema, node));
        } catch {
            // 单个块不合法不影响别的块：按源码原样显示
            return sourceAsCodeBlock(raw);
        }
    });
}

export function createBlockParser() {
    const { manager } = getShared();
    let cache = new Map<string, DocNode[]>();

    return function parse(markdown: string): ParsedBlock[] {
        // 行尾统一成 \n 再切块；只影响预览，源码本身一字不改
        const tokens = manager.instance.lexer(markdown.replace(/\r\n?/g, '\n')) as TokensList;
        const definitions = tokens
            .filter((token) => token.type === 'def')
            .map((token) => token.raw.trim())
            .join('\n');
        const suffix = definitions ? `\n\n${definitions}` : '';

        const next = new Map<string, DocNode[]>();
        const blocks: ParsedBlock[] = [];
        let line = 0;
        for (const token of tokens) {
            const raw = token.raw;
            const startLine = line;
            for (let i = raw.indexOf('\n'); i !== -1; i = raw.indexOf('\n', i + 1)) line += 1;
            if (token.type === 'space' || token.type === 'def') continue;

            // 引用定义变了，用到它们的块都要重新解析（否则别处的 [文字][r] 会指向旧地址）
            const withDefinitions = suffix !== '' && MAY_REFERENCE.has(token.type) && raw.includes('[');
            const key = `${token.type}\u0000${raw}${withDefinitions ? `\u0000${definitions}` : ''}`;
            const nodes = cache.get(key) ?? next.get(key) ?? parseBlock(raw, withDefinitions ? suffix : '');
            next.set(key, nodes);
            if (nodes.length) blocks.push({ key, line: startLine, nodes });
        }
        cache = next;
        return blocks;
    };
}

/** 从按块解析的结果里取摘要和附件引用。源码里根本没有附件地址时不必遍历 */
export function analyzeBlocks(markdown: string, blocks: ParsedBlock[]) {
    const doc: DocNode = { type: 'doc', content: blocks.flatMap((block) => block.nodes) };
    return {
        excerpt: docToExcerpt(doc),
        attachmentIds: markdown.includes(ATTACHMENT_PREFIX) ? attachmentIdsFromDoc(doc) : [],
    };
}

/** 目录的一项，带着标题在源码里的起始行（0 起）：源码视图按行跳转，预览按行找到对应的块 */
export interface OutlineEntry extends HeadingEntry {
    line: number;
}

/**
 * 从按块解析的结果里取目录：预览里顶层的标题，就是目录（规范第 6 节）。
 * 标题文字按节点缓存：没变的块解析结果是同一个对象，打字时只算改动过的标题
 */
export function createOutlineReader() {
    const texts = new WeakMap<DocNode, string>();
    return function outlineOf(blocks: ParsedBlock[]): OutlineEntry[] {
        const entries: OutlineEntry[] = [];
        for (const block of blocks) {
            for (const node of block.nodes) {
                if (!isHeadingNode(node)) continue;
                let text = texts.get(node);
                if (text === undefined) {
                    text = headingText(node);
                    texts.set(node, text);
                }
                entries.push({ level: headingLevel(node.attrs?.level), text, line: block.line });
            }
        }
        return entries;
    };
}
