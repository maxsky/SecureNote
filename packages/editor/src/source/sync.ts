// 分栏视图的滚动同步（docs/13-editor-spec.md 10.3 节）。
//
// 做法：预览里每个顶层块带着它在源码里的起始行。
//   源码 → 预览：取源码视口顶部的行号（带小数），找到包住它的两个相邻块，按行号比例在两个块的顶部之间插值。
//   预览 → 源码：反过来，用预览的滚动位置在块之间插值得到行号，再让源码滚到那一行。
// 两边都是虚拟化的：CodeMirror 对视口外的行只有估算高度，预览里屏幕外的块也只有估算高度
//（content-visibility: auto）。所以位置不能缓存，只能「先滚过去，下一帧按真实布局再修正」，最多修正几次。
// 块的边界上是精确的；块内部是线性插值，很长的代码块或表格中间会有偏差。
import type { EditorView } from '@codemirror/view';

/** 一侧滚动之后，这段时间内忽略另一侧因此产生的滚动事件，避免两边来回触发 */
const LOCK_MS = 150;

export function createScrollSync(options: {
    view: EditorView;
    preview: HTMLElement;
    /** 预览里各块的起始行，与 preview 的子元素一一对应 */
    lines(): number[];
    enabled(): boolean;
}) {
    const { view, preview } = options;
    let lock: 'source' | 'preview' | null = null;
    let lockTimer: ReturnType<typeof setTimeout> | undefined;
    let correction = 0;

    const hold = (side: 'source' | 'preview') => {
        lock = side;
        clearTimeout(lockTimer);
        lockTimer = setTimeout(() => (lock = null), LOCK_MS);
    };

    /** 最后一个 value(i) <= target 的下标 */
    function lastAtMost(count: number, value: (index: number) => number, target: number): number {
        let low = 0;
        let high = count - 1;
        let answer = 0;
        while (low <= high) {
            const middle = (low + high) >> 1;
            if (value(middle) <= target) {
                answer = middle;
                low = middle + 1;
            } else high = middle - 1;
        }
        return answer;
    }

    /**
     * 第 index 块的顶部在预览里的位置（预览面板是定位元素，offsetTop 相对于它）；超出范围时是最后一块的底边。
     * 不用 scrollHeight：它算上了底部留白，最后一块的插值会被拉长
     */
    const topOf = (index: number) => {
        const block = preview.children[index] as HTMLElement | undefined;
        if (block) return block.offsetTop;
        const last = preview.lastElementChild as HTMLElement | null;
        return last ? last.offsetTop + last.offsetHeight : 0;
    };

    /** 源码视口顶部是第几行（0 起，带小数） */
    function sourceTopLine(): number {
        const top = view.scrollDOM.scrollTop;
        const block = view.lineBlockAtHeight(top);
        const inside = block.height ? Math.min(1, Math.max(0, (top - block.top) / block.height)) : 0;
        return view.state.doc.lineAt(block.from).number - 1 + inside;
    }

    /** 源码第 line 行对应预览的滚动位置。每次都读当前的真实布局 */
    function previewTopForLine(line: number, lines: number[]): number {
        const index = lastAtMost(lines.length, (i) => lines[i]!, line);
        const start = lines[index]!;
        const end = lines[index + 1] ?? view.state.doc.lines;
        const ratio = Math.min(1, Math.max(0, (line - start) / Math.max(1, end - start)));
        const top = topOf(index);
        return top + ratio * (topOf(index + 1) - top);
    }

    function lineForPreviewTop(top: number, lines: number[]): number {
        const index = lastAtMost(lines.length, topOf, top);
        const blockTop = topOf(index);
        const ratio = Math.min(1, Math.max(0, (top - blockTop) / Math.max(1, topOf(index + 1) - blockTop)));
        const start = lines[index]!;
        const end = lines[index + 1] ?? view.state.doc.lines;
        return start + ratio * (end - start);
    }

    function sourceToPreview() {
        if (lock === 'preview' || !options.enabled()) return;
        const lines = options.lines();
        if (!lines.length) return;
        const scroller = view.scrollDOM;
        const top = scroller.scrollTop;
        const atEnd = top >= scroller.scrollHeight - scroller.clientHeight - 1;
        const line = sourceTopLine();
        const apply = (remaining: number) => {
            // 一侧到头时另一侧也到头
            const target =
                top <= 0 ? 0 : atEnd ? preview.scrollHeight - preview.clientHeight : previewTopForLine(line, lines);
            if (Math.abs(preview.scrollTop - target) <= 1) return;
            hold('source');
            preview.scrollTop = target;
            // 滚过去以后新进入视口的块才有真实高度，目标位置可能变了：下一帧再算一次
            cancelAnimationFrame(correction);
            if (remaining > 0) correction = requestAnimationFrame(() => apply(remaining - 1));
        };
        apply(8);
    }

    function previewToSource() {
        if (lock === 'source' || !options.enabled()) return;
        const lines = options.lines();
        if (!lines.length) return;
        const scroller = view.scrollDOM;
        const top = preview.scrollTop;
        const atEnd = top >= preview.scrollHeight - preview.clientHeight - 1;
        const line = lineForPreviewTop(top, lines);
        const apply = (remaining: number) => {
            let target: number;
            if (top <= 0) target = 0;
            else if (atEnd) target = scroller.scrollHeight - scroller.clientHeight;
            else {
                const number = Math.min(view.state.doc.lines, Math.floor(line) + 1);
                const block = view.lineBlockAt(view.state.doc.line(number).from);
                target = block.top + (line - Math.floor(line)) * block.height;
            }
            if (Math.abs(scroller.scrollTop - target) <= 1) return;
            hold('preview');
            scroller.scrollTop = target;
            // CodeMirror 滚到新位置后会测量真实行高，估算的位置会变：等它测量完再修正
            cancelAnimationFrame(correction);
            if (remaining > 0) {
                correction = requestAnimationFrame(() =>
                    view.requestMeasure({ read: () => null, write: () => apply(remaining - 1) }),
                );
            }
        };
        apply(4);
    }

    view.scrollDOM.addEventListener('scroll', sourceToPreview, { passive: true });
    preview.addEventListener('scroll', previewToSource, { passive: true });

    return {
        /** 预览的内容变了（或刚切到分栏）之后，让预览对齐到源码当前的位置 */
        align: sourceToPreview,
        destroy() {
            clearTimeout(lockTimer);
            cancelAnimationFrame(correction);
            view.scrollDOM.removeEventListener('scroll', sourceToPreview);
            preview.removeEventListener('scroll', previewToSource);
        },
    };
}
