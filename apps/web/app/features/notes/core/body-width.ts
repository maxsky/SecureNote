// 正文限宽（D49）：全屏阅读的正文、专注编辑时选了「限宽居中」的正文一样宽，宽屏上一行也不会拉得太长。
// 专注编辑的正文是限宽居中还是铺满，每台设备各自记住（只存在这个浏览器里，2026-12-19 定的），默认限宽居中。
// 不在专注编辑时编辑页的正文不限宽。
import { useLocalStorage } from '@vueuse/core';
import { computed } from 'vue';

/** 正文最宽多少像素，含编辑器、只读渲染器自己两边各 16 像素的留白（一行不到 50 个字） */
export const BODY_MAX_WIDTH_PX = 760;

/** 专注编辑时的正文：限宽居中、铺满 */
export type FocusBodyWidth = 'centered' | 'full';

export const FOCUS_BODY_WIDTH_KEY = 'securenote-focus-width';

/** 存着的值认不出来时按默认的限宽居中 */
export function normalizeFocusBodyWidth(value: unknown): FocusBodyWidth {
    return value === 'full' ? 'full' : 'centered';
}

/**
 * 限宽居中时正文那一块的样式。columns 是并排几栏：Markdown 分栏时源码和预览各限一份宽，整体是两份
 * （整体只给一份的话每栏只剩一半，比铺满还挤）
 */
export function centeredBodyStyle(columns: 1 | 2): Record<string, string> {
    return { width: '100%', maxWidth: `${BODY_MAX_WIDTH_PX * columns}px`, marginInline: 'auto' };
}

/**
 * 限宽居中时标题那一行的样式：标题的字和正文的字左边对齐、标题框不超出正文那一栏（2026-12-20 定的）。
 * 正文那一栏在编辑区里居中，字在栏里再往里 16 像素；标题那一行横跨整个编辑栏，编辑区右边有目录栏时要扣掉它（aside）。
 * 左边距的百分比按编辑栏的宽度算；窄得放不下一栏时和平时一样 16 像素
 */
export function centeredTitleStyle(
    columns: 1 | 2,
    aside: number,
): { row: Record<string, string>; title: Record<string, string> } {
    const column = BODY_MAX_WIDTH_PX * columns;
    return {
        row: { paddingLeft: `max(16px, calc((100% - ${aside + column}px) / 2 + 16px))` },
        // 标题框不再往右撑，保存状态、分享、更多照旧在最右边
        title: { maxWidth: `${column - 32}px`, marginRight: 'auto' },
    };
}

/** 专注编辑时正文的宽度，记在这台设备上 */
export function useFocusBodyWidth() {
    const stored = useLocalStorage<string>(FOCUS_BODY_WIDTH_KEY, 'centered');
    const width = computed(() => normalizeFocusBodyWidth(stored.value));
    return {
        width,
        toggle: (): void => {
            stored.value = width.value === 'full' ? 'centered' : 'full';
        },
    };
}
