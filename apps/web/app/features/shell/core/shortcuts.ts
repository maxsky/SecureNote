// 快捷键：帮助里列出的那张表，以及「按了某个快捷键」这件事在各处之间的转接。
//
// 全局的快捷键（锁屏、帮助）在应用的根上监听；和笔记相关的（保存、新建、搜索）在笔记的主界面上监听，
// 由主界面转给中间一栏（新建、搜索）和编辑栏（保存）。编辑器里的格式快捷键由编辑器自己处理，这里只是列出来。
import { createEventHook } from '@vueuse/core';
import { ref } from 'vue';
import { isMacPlatform } from '../../../utils/helper/shortcut';
import { pickLocale, type Translation } from '../../../utils/helper/locale';

/** 固定的快捷键。锁屏的那个由主人在设置里指定，不在这里 */
export const SHORTCUTS = {
    help: 'Mod+/',
    save: 'Mod+S',
    newNote: 'Alt+N',
    search: 'Mod+Shift+F',
    /** 编辑器自己处理（packages/editor 里的 Mod-\），这里只用来显示 */
    clearFormat: 'Mod+\\',
} as const;

export interface ShortcutRow {
    keys: string;
    label: string;
    /** 只在某种笔记里有效时写明 */
    scope?: string;
}

export interface ShortcutGroup {
    title: string;
    rows: ShortcutRow[];
}

/** 帮助里的文字：中文和英文各一份，按界面语言挑 */
const zh = {
    title: '快捷键',
    rich: '富文本',
    both: '富文本和 Markdown',
    general: '通用',
    editing: '编辑',
    lock: '锁屏（可在设置 · 偏好里改）',
    help: '显示快捷键',
    save: '立即保存正在编辑的笔记',
    newNote: '新建笔记（默认类型）',
    search: '搜索',
    escape: '关闭对话框、菜单；退出专注编辑、全屏阅读',
    undo: '撤销',
    redo: '重做',
    bold: '加粗',
    italic: '斜体',
    underline: '下划线',
    strike: '删除线',
    code: '行内代码',
    highlight: '高亮',
    clearFormat: '清除格式（加粗、颜色等，链接不动）',
    link: '插入链接',
    heading: '一级标题（2、3 依此类推）',
    orderedList: '有序列表',
    bulletList: '无序列表',
    taskList: '任务列表',
    quote: '引用',
    codeBlock: '代码块',
    lineBreak: '换行（不分段）',
};
const en: Translation<typeof zh> = {
    title: 'Keyboard shortcuts',
    rich: 'Rich text',
    both: 'Rich text and Markdown',
    general: 'General',
    editing: 'Editing',
    lock: 'Lock (change it in Settings → Preferences)',
    help: 'Show shortcuts',
    save: 'Save the open note now',
    newNote: 'New note (default type)',
    search: 'Search',
    escape: 'Close dialogs and menus; leave focus mode and reading view',
    undo: 'Undo',
    redo: 'Redo',
    bold: 'Bold',
    italic: 'Italic',
    underline: 'Underline',
    strike: 'Strikethrough',
    code: 'Inline code',
    highlight: 'Highlight',
    clearFormat: 'Clear formatting (bold, colors and so on; links stay)',
    link: 'Insert link',
    heading: 'Heading 1 (2 and 3 likewise)',
    orderedList: 'Numbered list',
    bulletList: 'Bulleted list',
    taskList: 'Task list',
    quote: 'Quote',
    codeBlock: 'Code block',
    lineBreak: 'Line break (same paragraph)',
};
export const SHORTCUT_TEXT = pickLocale({ 'zh-CN': zh, en });

/** 帮助里的表。lockShortcut 是主人设的锁屏快捷键 */
export function shortcutGroups(lockShortcut: string, mac = isMacPlatform()): ShortcutGroup[] {
    const t = SHORTCUT_TEXT;
    return [
        {
            title: t.general,
            rows: [
                { keys: lockShortcut, label: t.lock },
                { keys: SHORTCUTS.help, label: t.help },
                { keys: SHORTCUTS.save, label: t.save },
                { keys: SHORTCUTS.newNote, label: t.newNote },
                { keys: SHORTCUTS.search, label: t.search },
                { keys: 'Esc', label: t.escape },
            ],
        },
        {
            title: t.editing,
            rows: [
                { keys: 'Mod+Z', label: t.undo, scope: t.both },
                // 源码编辑器（CodeMirror）在 Windows 和 Linux 上用 Ctrl+Y 重做，富文本两个都认
                { keys: mac ? 'Mod+Shift+Z' : 'Mod+Y', label: t.redo, scope: t.both },
                { keys: 'Mod+B', label: t.bold, scope: t.both },
                { keys: 'Mod+I', label: t.italic, scope: t.both },
                { keys: 'Mod+U', label: t.underline, scope: t.both },
                { keys: 'Mod+Shift+S', label: t.strike, scope: t.both },
                { keys: 'Mod+E', label: t.code, scope: t.both },
                { keys: 'Mod+Shift+H', label: t.highlight, scope: t.both },
                { keys: SHORTCUTS.clearFormat, label: t.clearFormat, scope: t.rich },
                { keys: 'Mod+K', label: t.link, scope: 'Markdown' },
                { keys: 'Mod+Alt+1', label: t.heading, scope: t.rich },
                { keys: 'Mod+Shift+7', label: t.orderedList, scope: t.rich },
                { keys: 'Mod+Shift+8', label: t.bulletList, scope: t.rich },
                { keys: 'Mod+Shift+9', label: t.taskList, scope: t.rich },
                { keys: 'Mod+Shift+B', label: t.quote, scope: t.rich },
                { keys: 'Mod+Alt+C', label: t.codeBlock, scope: t.rich },
                { keys: 'Shift+Enter', label: t.lineBreak, scope: t.rich },
            ],
        },
    ];
}

/** 笔记的主界面收到的快捷键，转给中间一栏 */
export const libraryShortcut = createEventHook<'newNote' | 'search'>();

/** 打开快捷键的帮助。根上的快捷键和顶栏上的按钮都走这里 */
export const showShortcutHelp = createEventHook<void>();

/** 设置里正在录入快捷键：这时按下的键只用来录入，别的快捷键都不响应 */
export const recordingShortcut = ref(false);
