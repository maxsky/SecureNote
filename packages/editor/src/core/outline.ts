// 目录：从文档里取标题、给它们编号、比较两版是否一样（docs/13-editor-spec.md 第 6 节的「目录」）。
// 纯计算，不碰 DOM：Worker 里（Markdown 的预览解析）、只读渲染器、富文本编辑器共用。
//
// 只收顶层的标题：写在引用、列表、表格里的标题是被引用、被列举的内容，不是这篇文档的章节。
// Markdown 里列表中的 `# x` 解析出来本来就不是标题，引用里的 `> # x` 在预览里是引用中的一个标题，
// 两者都不进目录；三种编辑器按同一条规则，同一篇内容的目录一样。
import type { DocNode, OutlineItem } from './types';

/** 内容停止变化多久之后重新取目录（和 Markdown 预览的更新时机一样） */
export const OUTLINE_DELAY_MS = 300;
/** 「正在看哪一节」看的那条线：可见区域顶部往下这么多（可见高度的比例） */
export const ACTIVE_LINE_RATIO = 0.25;
/** 跳到标题时，标题的上沿停在可见区域顶部往下这么多像素 */
export const HEADING_SCROLL_MARGIN = 16;

export type HeadingLevel = OutlineItem['level'];

/** 一个标题：目录项去掉编号。两版目录是否一样按它比较 */
export interface HeadingEntry {
    level: HeadingLevel;
    text: string;
}

/** 嵌套超过这个深度的内容不再往下取文字（和只读渲染器的上限一样），防的是故意构造的数据 */
const MAX_DEPTH = 100;

/** 标题的级别（只读渲染器画标题也用它）：不合法的按 1 级，小数去掉小数部分，超出的夹到 1–4 */
export function headingLevel(value: unknown): HeadingLevel {
    return Math.min(4, Math.max(1, Math.trunc(Number(value)) || 1)) as HeadingLevel;
}

/**
 * 标题的纯文字：文字原样，换行算一个空格，公式取源码，别的行内节点取它里面的文字（没有就略去）；
 * 标记不影响文字。首尾空白去掉，中间连续的空白压成一个。
 * 文档可能不合法（只读渲染器显示的就是校验没过的文档），结构不对的地方按「没有」处理。
 */
export function headingText(node: DocNode): string {
    const parts: string[] = [];
    const walk = (input: unknown, depth: number): void => {
        if (!input || typeof input !== 'object' || depth > MAX_DEPTH) return;
        const current = input as DocNode;
        if (current.type === 'text') {
            if (typeof current.text === 'string') parts.push(current.text);
            return;
        }
        if (current.type === 'hardBreak') {
            parts.push(' ');
            return;
        }
        if (current.type === 'inlineMath' || current.type === 'blockMath') {
            parts.push(String(current.attrs?.latex ?? ''));
            return;
        }
        if (Array.isArray(current.content)) for (const child of current.content) walk(child, depth + 1);
    };
    if (Array.isArray(node.content)) for (const child of node.content) walk(child, 1);
    return parts.join('').replace(/\s+/g, ' ').trim();
}

const isObject = (value: unknown): value is DocNode => !!value && typeof value === 'object';

/** 文档 JSON 的一个顶层节点是不是标题 */
export function isHeadingNode(node: unknown): node is DocNode {
    return isObject(node) && node.type === 'heading';
}

/**
 * 文档 JSON 里的顶层标题，和它们各是第几个顶层节点（只读渲染器据此找到画出来的元素）。
 * 根节点不是 doc 时没有标题：只读渲染器那时也不会把它当成一篇文档来画。
 */
export function headingsOfDoc(doc: DocNode): { entries: HeadingEntry[]; blocks: number[] } {
    const entries: HeadingEntry[] = [];
    const blocks: number[] = [];
    if (!isObject(doc) || doc.type !== 'doc' || !Array.isArray(doc.content)) return { entries, blocks };
    doc.content.forEach((child, index) => {
        if (!isHeadingNode(child)) return;
        entries.push({ level: headingLevel(child.attrs?.level), text: headingText(child) });
        blocks.push(index);
    });
    return { entries, blocks };
}

/** 两版标题是否完全一样（级别、文字、个数、顺序） */
export function sameHeadings(a: readonly HeadingEntry[], b: readonly HeadingEntry[]): boolean {
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i += 1) {
        if (a[i]!.level !== b[i]!.level || a[i]!.text !== b[i]!.text) return false;
    }
    return true;
}

/** 给一版标题编号，得到交给宿主的目录。数组和各项都冻结：宿主拿到的是同一份，不能被改掉 */
export function toOutline(entries: readonly HeadingEntry[]): OutlineItem[] {
    return Object.freeze(
        entries.map((entry, index) => Object.freeze({ id: `h${index}`, level: entry.level, text: entry.text })),
    ) as OutlineItem[];
}

/** id 在这一版目录里是第几项；不在时是 -1 */
export function outlineIndexOf(items: readonly OutlineItem[], id: unknown): number {
    if (typeof id !== 'string' || !/^h\d+$/.test(id)) return -1;
    const index = Number(id.slice(1));
    return index < items.length && items[index]!.id === id ? index : -1;
}

/**
 * 最后一个 value(i) <= target 的下标；一个都没有时是 -1。value 必须随 i 不减（标题按文档顺序从上往下排）。
 * 二分查找：上千个标题时滚动一次只量十来个元素的位置。
 */
export function lastAtOrBefore(count: number, value: (index: number) => number, target: number): number {
    let low = 0;
    let high = count - 1;
    let answer = -1;
    while (low <= high) {
        const middle = (low + high) >> 1;
        if (value(middle) <= target) {
            answer = middle;
            low = middle + 1;
        } else high = middle - 1;
    }
    return answer;
}
