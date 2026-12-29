// 桌面的目录栏开没开（D49）：每台设备各自记住，只存在这个浏览器里（维护者定的，和 Markdown 笔记记住上次的视图一样）。
// 编辑页右侧的一栏和全屏阅读里的一栏是同一项：在哪边开、关，另一边跟着。手机的目录是点了才弹出的，不用记。
import { useLocalStorage } from '@vueuse/core';
import type { Ref } from 'vue';

export const OUTLINE_PANEL_KEY = 'securenote-outline-open';

/** 桌面目录栏的宽度（编辑页右侧的一栏、全屏阅读里的一栏） */
export const OUTLINE_PANEL_WIDTH_PX = 240;

export function useOutlinePanelOpen(): Ref<boolean> {
    return useLocalStorage(OUTLINE_PANEL_KEY, false);
}
