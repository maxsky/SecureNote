// 全屏阅读的流程（D49）：打开 → 读出编辑器里此刻的内容 → 只读显示；窗口内和铺满屏幕（浏览器的全屏）来回切；
// Esc 分两段：铺满屏幕时回到窗口内，窗口内时关掉。
//
// 这里不碰 DOM 和浏览器的全屏接口，用到的都从参数里来，所以可以直接测试；接到页面上的在 useReadingLayer.ts。
import type { DocNode, DocumentInput, ExternalMediaPolicy } from '@securenote/editor';
import { readonly, ref, shallowReadonly, shallowRef } from 'vue';

export type ReadingPhase = 'closed' | 'loading' | 'ready' | 'failed';

/** 浏览器的全屏（整页铺满屏幕，连浏览器的标签栏、地址栏也盖住） */
export interface FullscreenPort {
    /** 现在是不是铺满屏幕 */
    active(): boolean;
    enter(): Promise<void>;
    exit(): Promise<void>;
}

export interface ReadingLayerDeps {
    /** 读出要显示的文档：编辑器里此刻的内容，包括还没保存的改动 */
    read(): Promise<DocNode>;
    fullscreen: FullscreenPort;
    /** 单调的时钟（毫秒） */
    now(): number;
}

/**
 * 铺满屏幕时按 Esc，浏览器自己先退出全屏；有的浏览器随后把这一下 Esc 也交给页面。
 * 浏览器自己退出全屏之后这么久以内的 Esc 只算「回到窗口内」，不再把阅读层关掉。
 * 页面自己退出的（点按钮、页面收到了 Esc）没有这段时间：紧接着再按 Esc 就关
 */
export const FULLSCREEN_ESC_GRACE_MS = 500;

/**
 * 全屏阅读里外部媒体按哪种策略：设置是「点击后加载」、这一篇在编辑页上点过「全部加载」的，阅读层里直接加载
 * （2026-12-20 定的）；别的照设置。「安全加载」不能改成「始终加载」：那样图片会直连图床。
 * 它要点的视频、音频由阅读层在渲染器就绪后调 loadExternalMedia()，图片仍然走代取
 */
export function readingMediaPolicy(policy: ExternalMediaPolicy, loadedInEditor: boolean): ExternalMediaPolicy {
    return policy === 'click' && loadedInEditor ? 'always' : policy;
}

/** 编辑器的输入 → 只读渲染器要的文档。Markdown 的解析器按需加载（和分享页一样） */
export async function toReadingDocument(input: DocumentInput): Promise<DocNode> {
    if (input.format === 'rich') return input.doc;
    const { markdownToDoc } = await import('@securenote/editor/convert');
    return markdownToDoc(input.markdown).doc;
}

export function createReadingLayer(deps: ReadingLayerDeps) {
    const phase = ref<ReadingPhase>('closed');
    const doc = shallowRef<DocNode | null>(null);
    /** 每打开、关掉一次加 1：慢的读取回来时发现号码对不上，就把结果丢掉 */
    let generation = 0;
    let leftFullscreenAt = Number.NEGATIVE_INFINITY;
    /** 退出全屏是页面自己要的（不是浏览器自己按 Esc 退的） */
    let exitRequested = false;

    function leaveFullscreen(): void {
        if (!deps.fullscreen.active()) return;
        exitRequested = true;
        // 已经不在全屏里（别处先退了）时浏览器会拒绝，结果一样：留在窗口内
        void deps.fullscreen.exit().catch(() => undefined);
    }

    async function load(): Promise<void> {
        const mine = ++generation;
        phase.value = 'loading';
        doc.value = null;
        try {
            const next = await deps.read();
            if (mine !== generation) return;
            doc.value = next;
            phase.value = 'ready';
        } catch {
            // 读不出来：阅读层里说明并给「重试」，编辑栏不受影响
            if (mine === generation) phase.value = 'failed';
        }
    }

    /**
     * 关掉：先退出铺满屏幕，再把内容拿掉（不留在页面上）。锁屏、上锁、登出、换笔记、笔记被删时也走这里。
     * 退出全屏不等它做完：锁屏时内容要马上不见
     */
    function close(): void {
        if (phase.value === 'closed') return;
        generation++;
        leaveFullscreen();
        doc.value = null;
        phase.value = 'closed';
    }

    return {
        phase: readonly(phase),
        doc: shallowReadonly(doc),
        /** 打开。已经开着时什么都不做 */
        open(): Promise<void> {
            return phase.value === 'closed' ? load() : Promise.resolve();
        },
        /** 读取失败后再读一次 */
        retry: load,
        close,
        /** 窗口内 ↔ 铺满屏幕。浏览器拒绝（比如不是用户点的）时留在窗口内 */
        async toggleFullscreen(): Promise<void> {
            if (phase.value === 'closed') return;
            if (deps.fullscreen.active()) leaveFullscreen();
            else await deps.fullscreen.enter().catch(() => undefined);
        },
        /** 浏览器报告全屏的状态变了 */
        fullscreenChanged(active: boolean): void {
            if (active) return;
            if (!exitRequested) leftFullscreenAt = deps.now();
            exitRequested = false;
        },
        /** 按了 Esc：铺满屏幕时回到窗口内，窗口内时关掉。返回这一下是不是用掉了 */
        escape(): boolean {
            if (phase.value === 'closed') return false;
            if (deps.fullscreen.active()) leaveFullscreen();
            else if (deps.now() - leftFullscreenAt >= FULLSCREEN_ESC_GRACE_MS) close();
            return true;
        },
    };
}

export type ReadingLayer = ReturnType<typeof createReadingLayer>;
