// 设备判定：决定载入桌面还是移动的路由表（docs/14-web-client.md 第 3.4 节）。
import { useLocalStorage, useMediaQuery } from '@vueuse/core';

export type UiMode = 'auto' | 'desktop' | 'mobile';
export type DeviceKind = 'desktop' | 'mobile';

/** 用户手动指定的界面类型保存在本地的这个键下。 */
export const UI_MODE_STORAGE_KEY = 'sn-ui-mode';

/** 用户在设置里手动指定的界面类型。改动后需要重新加载页面才生效。 */
export function useUiMode() {
    return useLocalStorage<UiMode>(UI_MODE_STORAGE_KEY, 'auto');
}

/**
 * 判定当前设备用哪一套界面。只在启动时调用一次，窗口大小变化时不切换。
 * 视口宽度小于 768 像素且主要输入方式是触摸，判为移动；其余（包括平板）为桌面。
 */
export function detectDeviceKind(): DeviceKind {
    const forced = useUiMode().value;
    if (forced === 'desktop' || forced === 'mobile') return forced;
    const narrow = useMediaQuery('(max-width: 767.98px)');
    const coarse = useMediaQuery('(pointer: coarse)');
    return narrow.value && coarse.value ? 'mobile' : 'desktop';
}
