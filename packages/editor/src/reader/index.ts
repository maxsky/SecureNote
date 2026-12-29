// 桌面版阅读视图的解析：在系统的 JavaScriptCore 里跑（没有 DOM、没有 JIT），不进网页和 App。
// 正文按顶层块分批交出去，第一批很快就有，后面的接着要（docs/25-desktop-client.md 第 5 节）。
import { getShared } from '../convert/manager';
import { MAY_REFERENCE, parseBlock } from '../convert/blocks';
import { type SourceBlock, splitBlocks } from '../convert/windowed';
import type { DocNode } from '../core/types';
import { prepareNode } from './prepare';

interface Definition {
    /** marked 认引用用的写法：小写，连着的空白算一个空格 */
    tag: string;
    raw: string;
}

export type Batch = ReturnType<typeof prepareNode>[];

/** 每次调用返回下一批，至少 minChars 个字符的源码；完了返回 null */
export type Reader = (minChars: number) => Batch | null;

const normalized = (text: string) => text.toLowerCase().replace(/\s+/g, ' ');

function definitionOf(raw: string): Definition | null {
    const tag = /^ {0,3}\[((?:\\.|[^\\[\]])+)\]:/.exec(raw)?.[1];
    return tag ? { tag: normalized(tag.trim()), raw: raw.trim() } : null;
}

/** 这一块要带上哪些引用定义。引用可能跨行写在引用块、列表里（中间隔着 >、缩进），那时全带上 */
function definitionsFor({ type, raw }: SourceBlock, definitions: Definition[]): string {
    if (!definitions.length || !MAY_REFERENCE.has(type) || !raw.includes('[')) return '';
    const text = normalized(raw);
    const nested = type === 'blockquote' || type === 'list' || type === 'taskList';
    const used = nested ? definitions : definitions.filter(({ tag }) => text.includes(tag));
    return used.length ? `\n\n${used.map((definition) => definition.raw).join('\n')}` : '';
}

export function readMarkdown(markdown: string): Reader {
    const blocks: SourceBlock[] = [];
    const definitions: Definition[] = [];
    for (const block of splitBlocks(getShared().manager.instance as never, markdown.replace(/\r\n?/g, '\n'))) {
        if (block.type === 'space') continue;
        if (block.type === 'def') {
            const definition = definitionOf(block.raw);
            // 重复的定义以第一个为准
            if (definition && !definitions.some(({ tag }) => tag === definition.tag)) definitions.push(definition);
        } else blocks.push(block);
    }
    return batches(blocks, (block) => [block.raw.length, parseBlock(block.raw, definitionsFor(block, definitions))]);
}

/** 富文本笔记的文档 JSON。不核对 schema：更新的版本写的、坏掉的，认识的部分照样显示 */
export function readRich(json: string): Reader {
    const doc = JSON.parse(json) as DocNode;
    const content = Array.isArray(doc?.content) ? doc.content : [];
    return batches(content, (node) => [JSON.stringify(node).length, [node]]);
}

function batches<T>(items: T[], parse: (item: T) => [size: number, nodes: DocNode[]]): Reader {
    let at = 0;
    return (minChars) => {
        if (at >= items.length) return null;
        const batch: Batch = [];
        for (let size = 0; at < items.length && size < minChars; at += 1) {
            const [length, nodes] = parse(items[at]!);
            size += length;
            batch.push(...nodes.map((node) => prepareNode(node)));
        }
        return batch;
    };
}
