// 手机上有没有开着的弹层、对话框（Vant 画的）。轻提示（toast）不算。
// 全屏阅读的 Esc 先让给它们（notes/core/escape.ts；手机网页接了键盘时才会按到 Esc）。
import { anyVisible } from '../../../utils/helper/overlay';

const VANT_OVERLAYS = '.van-overlay, .van-popup:not(.van-toast)';

export const vantOverlayOpen = (): boolean => anyVisible(VANT_OVERLAYS);
