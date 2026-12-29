// 手机上的软键盘。

/**
 * 点了一个按钮、换过页面之后才把焦点放进新页面的输入框时用。iOS 只在点击的当下让脚本弹出键盘，等页面换好就晚了：
 * 先把焦点放进一个看不见的输入框，键盘这时弹出来；之后焦点移到真正的输入框，键盘一直开着。
 * 返回的函数拿掉这个看不见的输入框，真正的输入框拿到焦点之后调用。
 */
export function holdKeyboard(): () => void {
    const input = document.createElement('input');
    input.tabIndex = -1;
    input.setAttribute('aria-hidden', 'true');
    // 字号不到 16 像素时 iOS 会放大整个页面
    input.style.cssText = 'position: fixed; top: 0; left: 0; width: 1px; height: 1px; opacity: 0; font-size: 16px';
    document.body.append(input);
    input.focus({ preventScroll: true });
    return () => input.remove();
}
