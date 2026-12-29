// 页面上有没有开着的对话框、菜单、弹层。两套界面各自按自己界面库的类名问（shell/ui-*/overlay.ts）。

/** 正在关掉（播放离开动画）的元素带着 Vue 过渡的这个类名：它已经关了，只是还没从页面上拿掉 */
const LEAVING = /-leave-(active|to)\b/;

/** 页面上有没有看得见的、匹配这些选择器的元素（关着的、正藏起来的、正在关掉的都不算） */
export function anyVisible(selector: string): boolean {
    return [...document.querySelectorAll(selector)].some(
        (element) => element.getClientRects().length > 0 && !LEAVING.test(element.className),
    );
}
