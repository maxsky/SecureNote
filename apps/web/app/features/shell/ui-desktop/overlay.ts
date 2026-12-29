// 桌面上有没有开着的对话框、抽屉、下拉菜单、弹出面板（Naive UI 画的）。悬浮提示不算：它跟着鼠标，不拦 Esc。
// 专注编辑、全屏阅读的 Esc 先让给它们（notes/core/escape.ts）。
import { anyVisible } from '../../../utils/helper/overlay';

// 弹出面板、下拉菜单都带 n-popover-shared（下拉菜单没有 n-popover）；选择框的选项单独是 n-base-select-menu
const NAIVE_OVERLAYS = '.n-modal-mask, .n-drawer-mask, .n-popover-shared:not(.n-tooltip), .n-base-select-menu';

export const naiveOverlayOpen = (): boolean => anyVisible(NAIVE_OVERLAYS);
