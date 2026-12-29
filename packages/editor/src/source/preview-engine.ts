// 预览的计算部分：Markdown 源码 → 按顶层块划分的文档节点。纯计算，不碰 DOM。
// 正常情况下它在 Worker 里跑（preview-worker.ts）；环境不支持 Worker 时在主线程里跑同一份代码。
import { analyzeBlocks, createBlockParser, createOutlineReader, type OutlineEntry } from '../convert';
import type { DocNode } from '../core/types';

export type { OutlineEntry };

export interface PreviewBlock {
    /** 这一块内容的编号：内容不变编号就不变，主线程据此决定哪些块不用重画 */
    id: number;
    /** 这一块在源码里的起始行（0 起） */
    line: number;
    /** 文档节点。上一次结果里已经有这个编号时省略，主线程用自己留着的那一份 */
    nodes?: DocNode[];
}

export interface PreviewRequest {
    seq: number;
    /** preview：要按块划分的文档节点（连同目录）；analyze：只要摘要和附件引用；outline：只要目录（源码视图用） */
    type: 'preview' | 'analyze' | 'outline';
    markdown: string;
    /** 对方手里没有任何块（刚换了文档，或丢弃过一次结果）：这一次预览要把所有块的节点都带上 */
    fresh?: boolean;
}

export type PreviewResponse =
    /** 目录和块出自同一次解析：预览里显示成标题的，才在目录里 */
    | { seq: number; type: 'preview'; blocks: PreviewBlock[]; outline: OutlineEntry[] }
    | { seq: number; type: 'analyze'; excerpt: string; attachmentIds: string[] }
    | { seq: number; type: 'outline'; outline: OutlineEntry[] };

/**
 * firstId 是编号的起点。Worker 中途失败、换到主线程重算时，新的一份从另一段编号开始，
 * 不会与已经画在页面上的块撞号。
 */
export function createPreviewEngine(firstId = 1) {
    const parse = createBlockParser();
    const outlineOf = createOutlineReader();
    let ids = new Map<string, number>();
    /** 上一次预览结果里的编号：这些块的节点对方已经有了，不必再传一遍 */
    let sent = new Set<number>();
    let nextId = firstId;

    return function handle(request: PreviewRequest): PreviewResponse {
        const parsed = parse(request.markdown);
        if (request.type === 'analyze') {
            return { seq: request.seq, type: 'analyze', ...analyzeBlocks(request.markdown, parsed) };
        }
        if (request.type === 'outline') return { seq: request.seq, type: 'outline', outline: outlineOf(parsed) };
        if (request.fresh) sent = new Set();
        const currentIds = new Map<string, number>();
        const current = new Set<number>();
        const blocks = parsed.map(({ key, line, nodes }): PreviewBlock => {
            const id = ids.get(key) ?? currentIds.get(key) ?? nextId++;
            currentIds.set(key, id);
            // 同一次结果里重复出现的块（两段一样的文字）只传一次
            const known = sent.has(id) || current.has(id);
            current.add(id);
            return known ? { id, line } : { id, line, nodes };
        });
        ids = currentIds;
        sent = current;
        return { seq: request.seq, type: 'preview', blocks, outline: outlineOf(parsed) };
    };
}
