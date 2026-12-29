// 主界面（普通区和私密笔记本共用）最外面那一层的组装：两套界面都从这里开始。
//
// 会话的信息和登出、文件夹树的加载和笔记元数据的同步、「最新」的选中，
// 以及「移入私密笔记本」「移出到普通区」的对话框：文件夹和笔记列表的菜单都要从这里注入它，
// 漏了这一步就找不到注入。快捷键只有桌面有，由桌面自己接上（useLibraryShortcuts）。
import { computed } from 'vue';
import { useAppTitle } from '../../shell/core/app-title';
import type { MenuAction } from '../../shell/core/menu';
import { SHELL_TEXT } from '../../shell/core/texts';
import { useHomePage } from '../../shell/core/useHomePage';
import { LIBRARY_TEXT } from './texts';
import { useLibraryNav } from './useLibraryNav';
import { useLibraryPage } from './useLibraryPage';
import { provideZoneMove } from './useZoneMove';

export function useLibraryRoot() {
    const home = useHomePage();
    const page = useLibraryPage();
    const nav = useLibraryNav();
    // 「移入私密笔记本」「移出到普通区」：文件夹和笔记列表的菜单共用一个对话框
    const { opened: zoneMoveOpened } = provideZoneMove();

    return {
        ...home,
        ...page,
        appTitle: useAppTitle(),
        nav,
        /** 正在看「最新」（不在某个文件夹里，也不在搜索） */
        recentSelected: computed(() => nav.recent.value && nav.searchKeyword.value === null),
        openRecent: nav.openRecent,
        /** 移动的对话框用到过：界面这时才加载它（它带着「再次验证」的那一套） */
        zoneMoveOpened,
        /** 移动端首页「更多」里的几项。桌面的这几个入口在顶栏上 */
        homeActions: computed<MenuAction[]>(() => [
            { key: 'trash', label: LIBRARY_TEXT.trash, icon: 'lucide:trash-2', run: page.openTrash },
            { key: 'lock', label: SHELL_TEXT.mobile.lock, icon: 'lucide:lock', run: home.lockScreen },
            {
                key: 'logout',
                label: home.loggingOut.value ? SHELL_TEXT.session.loggingOut : SHELL_TEXT.session.logout,
                icon: 'lucide:log-out',
                danger: true,
                run: home.logout,
            },
        ]),
    };
}
