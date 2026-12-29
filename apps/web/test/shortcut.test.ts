// 快捷键的写法、显示、匹配和录入；屏蔽开发者工具的规则；锁屏前的转接。
import { describe, expect, it, vi } from 'vitest';
import { isDevtoolsShortcut, keepsNativeMenu } from '../app/features/shell/core/devtools-guard';
import { onBeforeScreenLock, runBeforeScreenLock } from '../app/features/shell/core/lock-signal';
import { shortcutGroups } from '../app/features/shell/core/shortcuts';
import {
    formatShortcut,
    isConfigurableShortcut,
    matchesShortcut,
    shortcutFromEvent,
} from '../app/utils/helper/shortcut';

/** 单元测试里没有 DOM：按键事件用一个只有这几个字段的对象代替 */
const key = (
    code: string,
    mods: Partial<Record<'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey', boolean>> = {},
    k = '',
) =>
    ({
        ctrlKey: false,
        metaKey: false,
        altKey: false,
        shiftKey: false,
        code,
        key: k || code,
        ...mods,
    }) as KeyboardEvent;

describe('快捷键', () => {
    it('写法：修饰键按 Mod、Alt、Shift 的顺序，至少一个修饰键；F1–F12 可以单独用', () => {
        for (const ok of ['Mod+Shift+L', 'Alt+K', 'Mod+Alt+Shift+9', 'F9', 'Shift+F12']) {
            expect(isConfigurableShortcut(ok), ok).toBe(true);
        }
        for (const bad of ['L', 'Shift+Mod+L', 'Mod+l', 'Mod+Shift', 'Ctrl+L', 'Mod+F13', 'Mod+/']) {
            expect(isConfigurableShortcut(bad), bad).toBe(false);
        }
    });

    it('显示：macOS 上用符号，别的系统上用 Ctrl、Alt、Shift', () => {
        expect(formatShortcut('Mod+Alt+Shift+L', true)).toEqual(['⌘', '⌥', '⇧', 'L']);
        expect(formatShortcut('Mod+Alt+Shift+L', false)).toEqual(['Ctrl', 'Alt', 'Shift', 'L']);
        expect(formatShortcut('Esc', false)).toEqual(['Esc']);
    });

    it('匹配：按物理位置认键；修饰键必须完全一致；Mod 在 macOS 上是 Command', () => {
        expect(matchesShortcut(key('KeyL', { ctrlKey: true, shiftKey: true }), 'Mod+Shift+L', false)).toBe(true);
        expect(matchesShortcut(key('KeyL', { ctrlKey: true }), 'Mod+Shift+L', false)).toBe(false);
        expect(
            matchesShortcut(key('KeyL', { ctrlKey: true, shiftKey: true, altKey: true }), 'Mod+Shift+L', false),
        ).toBe(false);
        expect(matchesShortcut(key('KeyL', { metaKey: true, shiftKey: true }), 'Mod+Shift+L', true)).toBe(true);
        expect(matchesShortcut(key('KeyL', { ctrlKey: true, shiftKey: true }), 'Mod+Shift+L', true)).toBe(false);
        // macOS 上按住 Option 时 event.key 是别的字符，按位置认不受影响
        expect(matchesShortcut(key('KeyN', { altKey: true }, '˜'), 'Alt+N', true)).toBe(true);
        expect(matchesShortcut(key('Slash', { ctrlKey: true }, '/'), 'Mod+/', false)).toBe(true);
    });

    it('录入：只按修饰键时还没按完；没有修饰键的字母不能用；得到规范的写法', () => {
        expect(shortcutFromEvent(key('ShiftLeft', { shiftKey: true }, 'Shift'), false)).toBeNull();
        expect(shortcutFromEvent(key('KeyL', {}, 'l'), false)).toBe('invalid');
        expect(shortcutFromEvent(key('Slash', { ctrlKey: true }, '/'), false)).toBe('invalid');
        expect(shortcutFromEvent(key('KeyK', { shiftKey: true, ctrlKey: true, altKey: true }, 'K'), false)).toBe(
            'Mod+Alt+Shift+K',
        );
        expect(shortcutFromEvent(key('KeyK', { metaKey: true }, 'k'), true)).toBe('Mod+K');
        // macOS 上的 Ctrl 不是 Mod，不能用
        expect(shortcutFromEvent(key('KeyK', { ctrlKey: true }, 'k'), true)).toBe('invalid');
        expect(shortcutFromEvent(key('F9', {}, 'F9'), false)).toBe('F9');
    });

    it('帮助里的表：锁屏用的是主人设的那个；重做在 macOS 和别的系统上不同', () => {
        const [general, editing] = shortcutGroups('Alt+K', false);
        expect(general!.rows[0]!.keys).toBe('Alt+K');
        expect(editing!.rows.find((row) => row.label === '重做')!.keys).toBe('Mod+Y');
        expect(shortcutGroups('Alt+K', true)[1]!.rows.find((row) => row.label === '重做')!.keys).toBe('Mod+Shift+Z');
    });
});

describe('屏蔽开发者工具', () => {
    it('F12、Ctrl+Shift+I/J/C/K、Ctrl+U；macOS 上是 Command+Option 的组合和 Command+U', () => {
        expect(isDevtoolsShortcut(key('F12', {}, 'F12'), false)).toBe(true);
        for (const code of ['KeyI', 'KeyJ', 'KeyC', 'KeyK']) {
            expect(isDevtoolsShortcut(key(code, { ctrlKey: true, shiftKey: true }), false), code).toBe(true);
        }
        expect(isDevtoolsShortcut(key('KeyU', { ctrlKey: true }), false)).toBe(true);
        expect(isDevtoolsShortcut(key('KeyI', { metaKey: true, altKey: true }), true)).toBe(true);
        expect(isDevtoolsShortcut(key('KeyU', { metaKey: true }), true)).toBe(true);
        // 普通的复制、加粗不受影响
        expect(isDevtoolsShortcut(key('KeyC', { ctrlKey: true }), false)).toBe(false);
        expect(isDevtoolsShortcut(key('KeyI', { ctrlKey: true }), false)).toBe(false);
        expect(isDevtoolsShortcut(key('KeyU', { ctrlKey: true, shiftKey: true }), false)).toBe(false);
    });

    it('右键：输入框和编辑器里保留浏览器的菜单，别处不保留', () => {
        /** 一个元素：在不在输入框或编辑器里，由它的 closest 回答 */
        const element = (inside: boolean) => ({ closest: () => (inside ? {} : null) }) as unknown as EventTarget;
        expect(keepsNativeMenu(element(true))).toBe(true);
        expect(keepsNativeMenu(element(false))).toBe(false);
        // 文本节点之类没有 closest
        expect(keepsNativeMenu({} as EventTarget)).toBe(false);
        expect(keepsNativeMenu(null)).toBe(false);
    });
});

describe('锁屏之前', () => {
    it('等登记过的都做完；某一个出错不影响别的', async () => {
        const done: string[] = [];
        const offA = onBeforeScreenLock(async () => {
            done.push('a');
        });
        const offB = onBeforeScreenLock(() => Promise.reject(new Error('存不上')));
        const offC = onBeforeScreenLock(vi.fn(async () => void done.push('c')));
        await runBeforeScreenLock();
        expect(done.sort()).toEqual(['a', 'c']);
        offA();
        offB();
        offC();
        await runBeforeScreenLock();
        expect(done).toHaveLength(2);
    });
});
