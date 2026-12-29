// 目录在页面上的部分（docs/13-editor-spec.md 第 6 节的「目录」）：通知宿主、找滚动区域、
// 算「正在看哪一节」、滚到某个标题。富文本编辑器、Markdown 编辑器、只读渲染器共用。
//
// 取标题本身是纯计算，在 core/outline.ts。
import {
    ACTIVE_LINE_RATIO,
    HEADING_SCROLL_MARGIN,
    type HeadingEntry,
    lastAtOrBefore,
    outlineIndexOf,
    sameHeadings,
    toOutline,
} from '../core/outline';
import type { EditorHost, OutlineItem } from '../core/types';

/**
 * 目录的当前版本和「正在看」的那一项，负责通知宿主：目录载入后报一次、之后变了才报；「正在看」变了才报。
 */
export function createOutlineState(host: () => EditorHost) {
    let entries: readonly HeadingEntry[] = [];
    let items: OutlineItem[] = toOutline([]);
    let active: string | null = null;

    return {
        items: () => items,
        count: () => items.length,
        indexOf: (id: string) => outlineIndexOf(items, id),
        /** 新算出的一版标题。first：刚载入了文档，一样也要报一次。返回目录是否换了 */
        publish(next: readonly HeadingEntry[], first: boolean): boolean {
            const changed = !sameHeadings(entries, next);
            if (changed) {
                entries = next;
                items = toOutline(next);
            }
            if (changed || first) host().onOutlineChange?.(items);
            return changed;
        },
        /** 正在看第几个标题，-1 是还没到第一个。值变了才告诉宿主 */
        setActive(index: number) {
            const id = index >= 0 && index < items.length ? items[index]!.id : null;
            if (id === active) return;
            active = id;
            host().onActiveHeadingChange?.(id);
        },
        /**
         * 换了文档、新的目录还没算出来（Markdown 要等 Worker）：上一篇的目录不再有效。
         * 「正在看」留着，只用来去重：新文档算出来是同一个编号就不必再报
         */
        clear() {
            entries = [];
            items = toOutline([]);
        },
    };
}

// ---------------------------------------------------------------------------
// 滚动区域
// ---------------------------------------------------------------------------

const SCROLLABLE = new Set(['auto', 'scroll', 'overlay']);

/**
 * 元素所在的滚动区域：最近一个纵向可滚动（overflow-y 是 auto、scroll）的祖先，包括它自己。
 * 一直找到 body 都没有时是整页在滚，返回 null。只看样式，不看内容此刻够不够长：短文档也属于那个区域
 */
export function scrollParent(element: Element): HTMLElement | null {
    for (let current: Element | null = element; current; current = current.parentElement) {
        if (current === document.body || current === document.documentElement) return null;
        if (current instanceof HTMLElement && SCROLLABLE.has(getComputedStyle(current).overflowY)) return current;
    }
    return null;
}

/** 宿主给滚动区域设的 scroll-padding-top（例如顶上盖着一条固定的栏），没设是 0 */
function scrollPaddingTop(element: Element): number {
    const value = Number.parseFloat(getComputedStyle(element).scrollPaddingTop);
    return Number.isFinite(value) ? value : 0;
}

/** 可见区域在窗口里的上下沿（像素，相对窗口）。看不见（隐藏、高度是 0）时是 null */
export interface Band {
    top: number;
    bottom: number;
}

/**
 * 滚动区域的可见部分：区域自己的内容框，再和窗口取交集；顶部让出 scroll-padding-top。
 * scroller 是 null 时是整页
 */
export function visibleBand(scroller: HTMLElement | null): Band | null {
    const page = document.documentElement;
    let top = 0;
    let bottom = page.clientHeight || window.innerHeight;
    if (scroller) {
        const rect = scroller.getBoundingClientRect();
        const inner = rect.top + scroller.clientTop;
        top = Math.max(top, inner);
        bottom = Math.min(bottom, inner + scroller.clientHeight);
    }
    top += scrollPaddingTop(scroller ?? page);
    return bottom - top > 0 ? { top, bottom } : null;
}

/** 「正在看哪一节」那条线在窗口里的位置 */
export const activeLine = (band: Band) => band.top + (band.bottom - band.top) * ACTIVE_LINE_RATIO;

/**
 * 滚到底了（还差不到 2 像素；内容本来就不用滚的不算）。这时算最后一个标题：文末几个标题后面的内容不到
 * 四分之三屏，按那条线永远轮不到它们，读到文末时高亮会停在前面的标题上（2026-12-19 主会话定的）
 */
export function atScrollEnd(scroller: HTMLElement | null): boolean {
    const max = maxScrollTop(scroller);
    return max > 0 && max - scrollTopOf(scroller) <= 2;
}

/**
 * 正在看第几个标题：上沿在那条线以上的最后一个（-1 是还没到第一个）。看不见时是 undefined，保持原来的值。
 * topOf 是第 i 个标题的上沿在窗口里的位置，必须随 i 不减；二分查找，只量十来个元素
 */
export function activeIndexIn(
    scroller: HTMLElement | null,
    count: number,
    topOf: (index: number) => number | null,
): number | undefined {
    const band = visibleBand(scroller);
    if (!band) return undefined;
    if (count > 0 && atScrollEnd(scroller)) return count - 1;
    return lastAtOrBefore(count, (index) => topOf(index) ?? Number.POSITIVE_INFINITY, activeLine(band));
}

// ---------------------------------------------------------------------------
// 滚到标题
// ---------------------------------------------------------------------------

/** 用户设了「减少动态效果」 */
export function prefersReducedMotion(): boolean {
    return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/** 滚动停下多久算停稳：平滑滚动时每一帧都有滚动事件，这段时间里没有就是到了 */
const SETTLE_MS = 120;
/** 最多滚几轮：远处先跳近一轮、平滑滚过去一轮，到了以后再修正几轮 */
const MAX_ROUNDS = 6;
/** 用户自己动了（滚轮、触摸、按键、按下鼠标）：不再修正，以用户的为准 */
const USER_INPUT = ['wheel', 'touchstart', 'pointerdown', 'keydown'] as const;

const scrollTopOf = (scroller: HTMLElement | null) => (scroller ? scroller.scrollTop : window.scrollY);
const screenOf = (scroller: HTMLElement | null) =>
    scroller ? scroller.clientHeight : document.documentElement.clientHeight || window.innerHeight;

function maxScrollTop(scroller: HTMLElement | null): number {
    const element = scroller ?? document.scrollingElement ?? document.documentElement;
    return Math.max(0, element.scrollHeight - element.clientHeight);
}

/**
 * 把一个位置滚到可见区域顶部往下 16 像素。topOf 给出它此刻在窗口里的上沿，每次修正时重新读。
 *
 * 平滑滚动（「减少动态效果」时直接跳）。超过一屏远时先直接跳到离目标一屏的地方，再平滑滚过最后一屏：
 * 长距离的平滑滚动会被打断——源码编辑器边滚边量新露出来的行，量完要校正滚动位置，浏览器的平滑滚动
 * 一被设位置就停了，几万像素要爬很久。很长的文档里远处的高度是估算的（Markdown 预览的块用
 * content-visibility，源码编辑器只量看得见的行），滚到以后真实的高度出来了，目标可能挪了：
 * 每轮停稳以后再量一次，不在位置上就再滚，有轮数上限。只改滚动位置：不动光标、不碰焦点、不改地址栏。
 * 返回取消函数（又要滚到别处、编辑器销毁时调用）。
 */
export function scrollToTop(scroller: HTMLElement | null, topOf: () => number | null): () => void {
    const behavior: ScrollBehavior = prefersReducedMotion() ? 'instant' : 'smooth';
    const events: EventTarget = scroller ?? window;
    let rounds = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let done = false;

    const stop = () => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        events.removeEventListener('scroll', wait);
        for (const type of USER_INPUT) window.removeEventListener(type, stop, true);
    };
    function wait() {
        clearTimeout(timer);
        timer = setTimeout(settled, SETTLE_MS);
    }
    function target(): number | null {
        const band = visibleBand(scroller);
        const top = topOf();
        if (!band || top === null) return null;
        const wanted = scrollTopOf(scroller) + top - band.top - HEADING_SCROLL_MARGIN;
        return Math.round(Math.min(maxScrollTop(scroller), Math.max(0, wanted)));
    }
    function go() {
        const next = target();
        const current = scrollTopOf(scroller);
        if (next === null || Math.abs(current - next) <= 1) return stop();
        const screen = screenOf(scroller);
        const far = rounds === 0 && behavior === 'smooth' && Math.abs(next - current) > screen;
        (scroller ?? window).scrollTo(
            far ? { top: next - Math.sign(next - current) * screen, behavior: 'instant' } : { top: next, behavior },
        );
        rounds += 1;
        wait();
    }
    function settled() {
        if (done) return;
        if (rounds >= MAX_ROUNDS) return stop();
        go();
    }

    events.addEventListener('scroll', wait, { passive: true });
    for (const type of USER_INPUT) window.addEventListener(type, stop, { capture: true, passive: true });
    go();
    return stop;
}

// ---------------------------------------------------------------------------
// 滚动时重算
// ---------------------------------------------------------------------------

/** 一帧最多跑一次。没有 requestAnimationFrame 的环境（测试）退回定时器 */
export function frameThrottle(run: () => void) {
    let pending = false;
    let handle = 0;
    const raf = typeof requestAnimationFrame === 'function';
    return {
        schedule() {
            if (pending) return;
            pending = true;
            const fire = () => {
                pending = false;
                run();
            };
            handle = raf ? requestAnimationFrame(fire) : (setTimeout(fire, 16) as unknown as number);
        },
        cancel() {
            if (!pending) return;
            pending = false;
            if (raf) cancelAnimationFrame(handle);
            else clearTimeout(handle);
        },
    };
}

/**
 * element 自己改变大小时调用 onChange：窗口没变、旁边展开了目录栏让正文变窄，标题的位置也跟着变了。
 * 开始观察时会先调用一次。没有 ResizeObserver 的环境（测试用的 jsdom）什么也不做
 */
export function watchResize(element: Element, onChange: () => void): () => void {
    if (typeof ResizeObserver === 'undefined') return () => {};
    const observer = new ResizeObserver(() => onChange());
    observer.observe(element);
    return () => observer.disconnect();
}

/**
 * element 所在的滚动区域（任何一层祖先，或者整页）滚动、窗口或 element 改变大小时调用 onChange。
 * 滚动事件不冒泡，所以在 document 上捕获；正文里面的横向滚动（代码块、表格）不算，因为它们不包含 element
 */
export function watchAncestorScroll(element: Element, onChange: () => void): () => void {
    const onScroll = (event: Event) => {
        const target = event.target;
        if (target === document || (target instanceof Element && target.contains(element))) onChange();
    };
    document.addEventListener('scroll', onScroll, { capture: true, passive: true });
    window.addEventListener('resize', onChange, { passive: true });
    const unwatchResize = watchResize(element, onChange);
    return () => {
        document.removeEventListener('scroll', onScroll, true);
        window.removeEventListener('resize', onChange);
        unwatchResize();
    };
}

/**
 * 富文本编辑器和只读渲染器共用：标题就在正文里，跟着正文在宿主的滚动区域里滚
 *（最近一个可滚动的祖先，分享页这样整页滚的是整页）。
 */
export function createDomOutline(options: {
    host: () => EditorHost;
    /** 正文所在的元素：从它往上找滚动区域 */
    content: Element;
    /** 当前这一版目录里第 index 个标题的元素 */
    element(index: number): Element | null;
    /** 量位置、找标题之前调用：富文本在这里确认位置是按当前的文档算的（停止输入的 300 毫秒里文档可能已经变了） */
    prepare?(): void;
}) {
    const state = createOutlineState(options.host);
    const topOf = (index: number) => options.element(index)?.getBoundingClientRect().top ?? null;
    const tracker = frameThrottle(() => {
        // 宿主不关心「正在看哪一节」（例如 App 的编辑页）就不量
        if (!options.host().onActiveHeadingChange) return;
        options.prepare?.();
        const index = activeIndexIn(scrollParent(options.content), state.count(), topOf);
        if (index !== undefined) state.setActive(index);
    });
    const unwatch = watchAncestorScroll(options.content, tracker.schedule);
    let cancelScroll = () => {};

    return {
        items: state.items,
        /** 新的一版标题；之后重算「正在看」（下一帧，等布局好） */
        publish(entries: readonly HeadingEntry[], first: boolean) {
            state.publish(entries, first);
            tracker.schedule();
        },
        scrollTo(id: string) {
            options.prepare?.();
            const index = state.indexOf(id);
            if (index < 0 || !options.element(index)) return;
            cancelScroll();
            cancelScroll = scrollToTop(scrollParent(options.content), () => {
                options.prepare?.();
                return topOf(index);
            });
        },
        destroy() {
            cancelScroll();
            tracker.cancel();
            unwatch();
        },
    };
}
