// 目录（D49）：编辑页的目录栏、全屏阅读、分享页共用的显示规则。
//
// 目录本身（取标题、跳转、正在看哪一节）由编辑器包给出（docs/13-editor-spec.md 第 6 节），这里只管怎么摆：
// 缩进按这篇里出现的最高一级算起，空标题显示占位。
import type { OutlineItem } from '@securenote/editor';

/** 摆出来的一行 */
export interface OutlineRow {
    id: string;
    /** 缩进几级：这篇里最高的那一级是 0 */
    depth: number;
    /** 显示的文字。空标题是占位 */
    label: string;
    /** 空标题（显示的是占位，样式要淡一些） */
    empty: boolean;
}

/** 每缩进一级多少像素 */
export const OUTLINE_INDENT_PX = 12;

/**
 * 目录 → 要摆出来的行。只有二级、三级标题的笔记不要空出一级的缩进，所以从这篇里最高的那一级算起；
 * 中间跳级（一级下面直接是三级）照实缩进，看得出层次。
 */
export function outlineRows(items: readonly OutlineItem[], emptyLabel: string): OutlineRow[] {
    if (items.length === 0) return [];
    const top = Math.min(...items.map((item) => item.level));
    return items.map((item) => {
        const text = item.text.trim();
        return {
            id: item.id,
            depth: Math.max(0, item.level - top),
            label: text === '' ? emptyLabel : text,
            empty: text === '',
        };
    });
}
