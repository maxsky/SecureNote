// 屏蔽右键菜单和开发者工具（2026-11-27 提出）。
//
// 这只是挡住随手的查看，不是安全措施：浏览器菜单里打开开发者工具这条路任何网页都挡不住，
// 禁用脚本、换个浏览器、直接抓包也都绕得过去。真正保护内容的是端到端加密和会话（docs/05-threat-model.md）。
//
//   - 右键：页面上一律不弹浏览器的菜单，笔记和文件夹上自己的右键菜单照常。输入框和编辑器里保留，方便粘贴和拼写纠错
//   - 快捷键：F12、Ctrl+Shift+I/J/C/K、Ctrl+U（macOS 上对应的 Command+Option 组合）不起作用
//   - 检测：用开源的 disable-devtool 检测开发者工具是否打开，打开时盖住页面、不能操作，关掉后恢复
//
// 本地开发（yarn dev）和浏览器自动化（端到端测试）里不屏蔽快捷键、不检测。
//
// 调试模式：设置里打开，打开前要输入主密码或用 Passkey 验证一次。打开之后上面三条都不生效。
// 只对当前这次登录有效：记的是会话的 id，登出、换一次登录就失效；同一次登录的别的标签页一起生效。
import { createGlobalState, useLocalStorage } from '@vueuse/core';
import { storeToRefs } from 'pinia';
import { computed, ref } from 'vue';
import { useSessionStore } from '../../auth/core/session.store';
import { isMacPlatform } from '../../../utils/helper/shortcut';

/** 检测到开发者工具开着 */
export const devtoolsOpen = ref(false);
/** 是哪一种检测发现的（disable-devtool 的 DetectorType）。排查误判时看 */
export const devtoolsDetector = ref<number | null>(null);

/** 这一次运行要不要屏蔽开发者工具 */
export function devtoolsGuardEnabled(dev: boolean): boolean {
    if (dev) return false;
    return typeof navigator === 'undefined' || navigator.webdriver !== true;
}

/** 在这个位置右键时保留浏览器自己的菜单：输入框、文本框、编辑器（富文本和源码编辑器都是 contenteditable）。 */
export function keepsNativeMenu(target: EventTarget | null): boolean {
    // 点在文字上时 target 可能是文本节点之类没有 closest 的东西，那就不是输入框
    const element = target as Partial<Pick<Element, 'closest'>> | null;
    if (typeof element?.closest !== 'function') return false;
    return element.closest('input, textarea, [contenteditable=""], [contenteditable="true"]') !== null;
}

/** 打开开发者工具、查看源代码的快捷键。 */
export function isDevtoolsShortcut(event: KeyboardEvent, mac = isMacPlatform()): boolean {
    if (event.key === 'F12' || event.code === 'F12') return true;
    const code = event.code;
    if (mac) {
        if (event.metaKey && event.altKey && ['KeyI', 'KeyJ', 'KeyC', 'KeyU'].includes(code)) return true;
        return event.metaKey && !event.altKey && !event.shiftKey && code === 'KeyU';
    }
    if (event.ctrlKey && event.shiftKey && ['KeyI', 'KeyJ', 'KeyC', 'KeyK'].includes(code)) return true;
    return event.ctrlKey && !event.shiftKey && !event.altKey && code === 'KeyU';
}

/** 调试模式记在这台浏览器里，值是打开它的那个会话的 id */
const DEBUG_SESSION_KEY = 'securenote-debug-session';

/** 调试模式：是否打开着，以及开关。只对当前这次登录有效 */
export const useDebugMode = createGlobalState(() => {
    const { session } = storeToRefs(useSessionStore());
    const stored = useLocalStorage<string>(DEBUG_SESSION_KEY, '');
    const enabled = computed(() => session.value !== null && stored.value === session.value.id);
    return {
        enabled,
        /** 调用前要先验证过身份（设置页里由再次验证的对话框把关） */
        enable: () => {
            if (session.value) stored.value = session.value.id;
        },
        disable: () => {
            stored.value = '';
        },
    };
});
