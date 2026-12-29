// 预览的主线程部分：把源码交给 Worker 解析，拿回按块划分的文档节点，用只读渲染器画出来。
//
// 预览不另写一套渲染器（规范 10.4）：源码 → 与富文本笔记同一个 schema 的文档 → 只读渲染器，
// 所以公式、图表、代码高亮、附件、表格的显示与富文本笔记完全一致。
import { lastAtOrBefore } from '../core/outline';
import type { DocNode } from '../core/types';
import type { MediaContext } from '../viewer/media';
import { renderNode } from '../viewer/render';
import type { PreviewBlock, PreviewRequest, PreviewResponse } from './preview-engine';

type Handle = (request: PreviewRequest) => PreviewResponse;
type Reply<T extends PreviewResponse['type']> = Extract<PreviewResponse, { type: T }>;

/** 主线程里那一份解析的块编号从这里开始，与 Worker 里的编号错开 */
const FALLBACK_FIRST_ID = 1_000_000_000;

/** 解析服务：优先用 Worker，建不起来（环境不支持、被策略拦下）时退回主线程 */
export function createParseClient() {
    let worker: Worker | null = null;
    let local: Promise<Handle> | null = null;
    let seq = 0;
    const waiting = new Map<number, { type: PreviewRequest['type']; resolve: (response: PreviewResponse) => void }>();
    /** 编辑器已经销毁、还在算最后那份内容的 Worker，算完就结束 */
    let retiring: Worker | null = null;

    const fallback = () => {
        worker?.terminate();
        worker = null;
        local ??= import('./preview-engine').then((module) => module.createPreviewEngine(FALLBACK_FIRST_ID));
        return local;
    };

    function retire() {
        retiring?.terminate();
        retiring = null;
    }

    function start() {
        if (worker || local) return;
        if (typeof Worker === 'undefined') {
            void fallback();
            return;
        }
        try {
            // 这个写法由打包工具识别，Worker 会被打成单独的文件
            worker = new Worker(new URL('./preview-worker.ts', import.meta.url), { type: 'module' });
        } catch {
            void fallback();
            return;
        }
        worker.addEventListener('message', (event: MessageEvent<PreviewResponse>) => {
            waiting.get(event.data.seq)?.resolve(event.data);
            waiting.delete(event.data.seq);
            if (waiting.size === 0) retire();
        });
        worker.addEventListener('error', () => {
            // Worker 的脚本没加载成功：之后都在主线程里算，已经发出去的请求在那里重做
            const pending = [...waiting.entries()];
            waiting.clear();
            retire();
            void fallback().then(() =>
                pending.forEach(([, { resolve }]) => resolve({ seq: -1, type: 'preview', blocks: [], outline: [] })),
            );
        });
    }

    async function request<T extends PreviewResponse['type']>(
        type: T,
        markdown: string,
        fresh = false,
    ): Promise<Reply<T>> {
        start();
        const message = { seq: (seq += 1), type, markdown, fresh } as PreviewRequest;
        if (worker) {
            const active = worker;
            const response = await new Promise<PreviewResponse>((resolve) => {
                waiting.set(message.seq, { type, resolve });
                active.postMessage(message);
            });
            // seq 为 -1 表示 Worker 中途失败了，换主线程重做
            if (response.seq !== -1) return response as Reply<T>;
        }
        // 换了一份解析之后它什么都没传过，这一次必须带全
        return (await fallback())({ ...message, fresh: true }) as Reply<T>;
    }

    return {
        preview: (markdown: string, fresh: boolean) => request('preview', markdown, fresh),
        analyze: (markdown: string) => request('analyze', markdown),
        outline: (markdown: string) => request('outline', markdown),
        /**
         * 编辑器销毁时调用。离开笔记的那一刻读出来、正要存进服务端或草稿的内容（analyze）还等着结果，
         * 算完再结束 Worker；直接结束的话它永远等不到，没保存的改动就丢了。预览和目录没用了，不等
         */
        destroy() {
            for (const [key, { type }] of waiting) if (type !== 'analyze') waiting.delete(key);
            retire();
            retiring = worker;
            worker = null;
            if (waiting.size === 0) retire();
        },
    };
}

/**
 * 预览面板里的内容。每个顶层块包在一个 div 里，带着它在源码里的起始行（滚动同步用）。
 * 更新时只替换有变化的块：找出前后都没变的部分，中间的换掉。
 */
export function createPreviewPane(host: HTMLElement, media: MediaContext) {
    let shown: { id: number; el: HTMLElement }[] = [];
    /** 各块的起始行，和 shown 一一对应。滚动同步、目录每次滚动都要用，只在内容变了时重算 */
    let lineList: number[] = [];
    /** 每个编号对应的文档节点。Worker 不重复传没变的块，所以这边要留着 */
    let known = new Map<number, DocNode[]>();

    function build(nodes: DocNode[]): HTMLElement {
        const el = document.createElement('div');
        el.className = 'sn-block';
        el.append(...nodes.map((node) => renderNode(node, { media })));
        return el;
    }

    return {
        /** 应用一次解析结果。必须按顺序、一次不漏地调用：省略的节点靠上一次的结果补全 */
        apply(blocks: PreviewBlock[]) {
            const nodesOf = new Map<number, DocNode[]>();
            for (const block of blocks) {
                // 同一次结果里重复出现的块只有第一处带着节点
                if (block.nodes) nodesOf.set(block.id, block.nodes);
                else if (!nodesOf.has(block.id)) nodesOf.set(block.id, known.get(block.id) ?? []);
            }
            known = nodesOf;

            let head = 0;
            while (head < shown.length && head < blocks.length && shown[head]!.id === blocks[head]!.id) head += 1;
            let tail = 0;
            while (
                tail < shown.length - head &&
                tail < blocks.length - head &&
                shown[shown.length - 1 - tail]!.id === blocks[blocks.length - 1 - tail]!.id
            ) {
                tail += 1;
            }
            const removed = shown.slice(head, shown.length - tail);
            const added = blocks.slice(head, blocks.length - tail).map((block) => ({
                id: block.id,
                el: build(nodesOf.get(block.id) ?? []),
            }));
            const anchor = shown[shown.length - tail]?.el ?? null;
            for (const { el } of removed) el.remove();
            const fragment = document.createDocumentFragment();
            fragment.append(...added.map(({ el }) => el));
            host.insertBefore(fragment, anchor);
            shown = [...shown.slice(0, head), ...added, ...shown.slice(shown.length - tail)];
            // 行号可能整体平移，全部重写（只是设属性，不触发布局）
            shown.forEach(({ el }, index) => el.setAttribute('data-line', String(blocks[index]!.line)));
            lineList = blocks.map((block) => block.line);

            media.prune();
            media.notify();
            return { changed: added.length, total: shown.length };
        },
        /** 各块的起始行，与 host 的子元素一一对应。不要改它 */
        lines: () => lineList,
        /** 从第 line 行（0 起）开始的那一块；预览没跟上源码时是行号不超过它的最后一块 */
        blockAt(line: number): HTMLElement | null {
            const index = lastAtOrBefore(lineList.length, (i) => lineList[i]!, line);
            return index < 0 ? null : (shown[index]?.el ?? null);
        },
        clear() {
            shown = [];
            lineList = [];
            known = new Map();
            host.replaceChildren();
            media.clear();
        },
    };
}
