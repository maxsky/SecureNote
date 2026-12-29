// 只打印一页指定的内容：放进一个看不见的 iframe 里打印。
// 页面上别的东西不会出现在纸上，也不用给整个页面写打印样式；两套界面都能直接用。
//
// iframe 是 about:blank，内容用 DOM 写进去（不拼 HTML 字符串），同源，不受 frame-src 的限制；
// 页面的 CSP 允许内联样式，所以打印样式直接写在 iframe 里。

/** 上一次打印用的 iframe。有的浏览器（iOS Safari）的 print() 不等对话框关掉就返回，也不一定发 afterprint，所以留到下次打印时再删 */
let previous: HTMLIFrameElement | null = null;

export function printInFrame(fill: (doc: Document) => void): void {
    previous?.remove();
    const frame = document.createElement('iframe');
    frame.setAttribute('aria-hidden', 'true');
    frame.tabIndex = -1;
    // 不能用 display: none 或 visibility: hidden：有的浏览器会打出一张白纸
    Object.assign(frame.style, { position: 'fixed', right: '0', bottom: '0', width: '0', height: '0', border: '0' });
    document.body.append(frame);
    previous = frame;
    const win = frame.contentWindow;
    if (!win) return;
    fill(win.document);
    win.addEventListener('afterprint', () => {
        frame.remove();
        if (previous === frame) previous = null;
    });
    // 等这一轮排版完成再打印
    setTimeout(() => {
        win.focus();
        win.print();
    }, 0);
}
