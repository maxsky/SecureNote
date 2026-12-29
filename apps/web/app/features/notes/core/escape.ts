// 退出专注编辑、全屏阅读的 Esc（D49）。
//
// 只认单独按下的 Esc，而且别的东西没有先用它：输入法正在选字、对话框和菜单开着、编辑器自己的浮层开着
// （富文本的链接、公式、表格的小面板，Markdown 源码的补全、查找栏）时，Esc 是给它们的。
// 对话框和菜单是哪种界面库画的由界面告诉这里（overlayOpen）。
//
// 开没开要在按键刚发生时问（窗口的捕获阶段，最先收到）：界面库在同一次按键里就把对话框、菜单关掉了，
// 等冒泡到窗口上再问，它们已经不在了。也不能看 defaultPrevented：富文本编辑器（ProseMirror）对每一下 Esc 都会调用它。
// 一下 Esc 只退一层：全屏阅读用掉的，专注编辑就不再退出。
import { useEventListener } from '@vueuse/core';
import { anyVisible } from '../../../utils/helper/overlay';

/** 编辑器包里富文本的浮层（链接、公式、表格的小面板，packages/editor/src/rich/popovers.ts） */
const EDITOR_POPOVER = '.sn-popover';
/** 编辑器自己处理 Esc 的浮层：富文本的小面板，Markdown 源码（CodeMirror）的补全列表、查找栏 */
const EDITOR_OVERLAYS = `${EDITOR_POPOVER}, .cm-tooltip-autocomplete, .cm-search`;

/** 已经被一处「退出」用掉的 Esc */
const consumed = new WeakSet<Event>();

/** 这一下 Esc 可以拿来退出专注编辑、全屏阅读。overlayOpen：按下的那一刻有没有对话框、菜单、浮层开着 */
export function isLeavingEscape(event: KeyboardEvent, overlayOpen: () => boolean): boolean {
    if (event.key !== 'Escape' || event.isComposing || consumed.has(event)) return false;
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return false;
    const target = event.target as Partial<Element> | null;
    if (typeof target?.closest === 'function' && target.closest(EDITOR_POPOVER)) return false;
    return !overlayOpen();
}

/**
 * 在窗口上收 Esc：可以拿来退出的那一下交给 handler，它返回 true 表示用掉了（这一下不再给别处）。
 * 要在组件的 setup 里调用（组件卸载时自动取消）
 */
export function onLeavingEscape(overlayOpen: () => boolean, handler: (event: KeyboardEvent) => boolean): void {
    let overlayAtKeydown = false;
    useEventListener(
        window,
        'keydown',
        (event: KeyboardEvent) => {
            if (event.key === 'Escape') overlayAtKeydown = overlayOpen() || anyVisible(EDITOR_OVERLAYS);
        },
        { capture: true },
    );
    useEventListener(window, 'keydown', (event: KeyboardEvent) => {
        if (!isLeavingEscape(event, () => overlayAtKeydown) || !handler(event)) return;
        consumed.add(event);
        event.preventDefault();
    });
}
