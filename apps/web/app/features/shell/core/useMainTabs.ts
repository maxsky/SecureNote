// 移动端底部的两个标签：笔记、设置（docs/14-web-client.md 第 4.2 节）。
// 每个标签对应一个已有的地址，地址决定哪个标签亮着；桌面没有这一层，用的是顶栏和左栏的入口。
// 搜索和私密笔记本不是标签：入口都在列表的导航栏上，它们的几屏算在「笔记」下面。
import { computed } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { ROUTE } from './navigation';
import { SHELL_TEXT } from './texts';

export type MainTab = 'notes' | 'settings';

const TAB_HOME: Record<MainTab, string> = {
    notes: ROUTE.home,
    settings: ROUTE.settings,
};

/** 标签栏上从左到右的顺序 */
export const MAIN_TABS = Object.keys(TAB_HOME) as MainTab[];

/** 每个路由属于哪个标签。不在这里的（认领、登录……）不显示标签栏 */
const TAB_OF_ROUTE: Record<string, MainTab> = {
    [ROUTE.home]: 'notes',
    [ROUTE.folder]: 'notes',
    [ROUTE.note]: 'notes',
    [ROUTE.trash]: 'notes',
    [ROUTE.search]: 'notes',
    [ROUTE.vault]: 'notes',
    [ROUTE.vaultFolder]: 'notes',
    [ROUTE.vaultNote]: 'notes',
    [ROUTE.vaultSearch]: 'notes',
    [ROUTE.vaultTrash]: 'notes',
    [ROUTE.settings]: 'settings',
};

/** 这个地址下亮着哪个标签 */
export const tabOfRoute = (name: unknown): MainTab => TAB_OF_ROUTE[String(name)] ?? 'notes';

export function useMainTabs() {
    const route = useRoute();
    const router = useRouter();
    return {
        tabs: MAIN_TABS.map((name) => ({ name, title: SHELL_TEXT.mobile.tabs[name] })),
        active: computed<MainTab>(() => tabOfRoute(route.name)),
        /** 点一个标签：去它的首页。已经在它下面的某一层时同样回到首页（在私密笔记本里点「笔记」回到笔记首页） */
        open: (name: MainTab) => router.push({ name: TAB_HOME[name] }),
    };
}
