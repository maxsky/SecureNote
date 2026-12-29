// 主界面的导航：地址栏决定选中哪个文件夹、看哪次搜索的结果、打开哪篇笔记（docs/14-web-client.md 第 3.3 节）。
// 路由名取自当前空间：普通区是 /、/recent、/folders/…、/notes/…，私密笔记本是 /vault 下面对应的那几个。
import { storeToRefs } from 'pinia';
import { computed, watch } from 'vue';
import { type RouteLocationRaw, useRoute, useRouter } from 'vue-router';
import { goUp } from '../../shell/core/go-up';
import { ROUTE } from '../../shell/core/navigation';
import { useLibrarySpace } from './space';

export type LibraryLevel = 'home' | 'recent' | 'folder' | 'note' | 'search' | 'trash';

export function useLibraryNav() {
    const route = useRoute();
    const router = useRouter();
    const space = useLibrarySpace();
    const { routes, useLibrary } = space;
    const folders = space.useFolders();
    const { folderId, recent, searchKeyword } = storeToRefs(useLibrary());

    const param = (name: string): string | null => {
        const value = route.params[name];
        return typeof value === 'string' && value !== '' ? value : null;
    };

    /** 地址对应的是哪一层。移动端每一层是单独的一屏；不是这个空间的地址时为 null */
    const level = computed<LibraryLevel | null>(() => {
        const levels: Record<string, LibraryLevel> = {
            [routes.home]: 'home',
            ...(routes.recent === null ? {} : { [routes.recent]: 'recent' as const }),
            [routes.folder]: 'folder',
            [routes.note]: 'note',
            [routes.search]: 'search',
            [routes.trash]: 'trash',
        };
        return levels[String(route.name)] ?? null;
    });

    /** 导航栏上有没有「返回」：首页是最上一层，除非这个空间的首页在别的页面下面（私密笔记本在笔记首页下面） */
    const hasParent = computed(() => level.value !== null && (level.value !== 'home' || space.homeParent !== null));

    /** 当前打开的笔记 */
    const noteId = computed(() => (route.name === routes.note ? param('noteId') : null));

    // 地址是文件夹、首页、「最新」或搜索时，列表的范围跟着变；地址是笔记时保持不动，
    // 这样从列表（或搜索结果）里点开一篇笔记，列表还停在原来的地方
    watch(
        () => [route.name, route.params.folderId, space.searchKeywordOf(route)] as const,
        ([name, , keyword]) => {
            if (name === routes.folder) {
                folderId.value = param('folderId');
                recent.value = false;
                searchKeyword.value = null;
            } else if (name === routes.home || (routes.recent !== null && name === routes.recent)) {
                folderId.value = null;
                recent.value = name !== routes.home;
                searchKeyword.value = null;
            } else if (name === routes.search) {
                searchKeyword.value = keyword !== null && keyword.trim() !== '' ? keyword.trim() : null;
            }
        },
        { immediate: true },
    );

    const folderLocation = (id: string | null): RouteLocationRaw =>
        id === null ? { name: routes.home } : { name: routes.folder, params: { folderId: id } };
    /** 正在看「最新」时它的地址 */
    const recentLocation = (): RouteLocationRaw | null =>
        recent.value && routes.recent !== null ? { name: routes.recent } : null;
    /** 列表停在哪里：一次搜索、「最新」，或者某个文件夹 */
    const listLocation = (): RouteLocationRaw => {
        if (searchKeyword.value !== null) return space.searchLocation(searchKeyword.value);
        return recentLocation() ?? folderLocation(folderId.value);
    };
    /** 进到一个文件夹。null 是最外层（「我的文件夹」） */
    const openFolder = (id: string | null) => router.push(folderLocation(id));
    /** 看「最新」。这个空间没有时是 null，界面不放入口 */
    const { recent: recentRoute } = routes;
    const openRecent = recentRoute === null ? null : () => router.push({ name: recentRoute });
    const openNote = (id: string) => router.push({ name: routes.note, params: { noteId: id } });
    /** 关掉当前的笔记，回到列表所在的地方 */
    const closeNote = () => router.push(listLocation());
    const openSearch = (keyword: string) => router.push(space.searchLocation(keyword));
    /** 已经在搜索页时换一个关键词：替换当前的地址，历史里的上一个仍然是进来之前的那一页 */
    const changeSearch = (keyword: string) => router.replace(space.searchLocation(keyword));
    const openTrash = () => router.push({ name: routes.trash });
    /**
     * 历史里的上一个是这几屏之一时，就是它的地址，否则是 null。
     * 进出搜索时用它而不用内存里记的位置：刷新之后内存里的没有了，浏览器的历史还在
     */
    function previousIn(names: readonly (string | null)[]): string | null {
        const { back } = router.options.history.state;
        return typeof back === 'string' && names.includes(String(router.resolve(back).name)) ? back : null;
    }
    /**
     * 上一级在哪里：文件夹的上一级是它的上级文件夹，笔记和回收站的上一级是列表所在的地方，
     * 搜索的上一级是点搜索之前的那一屏，首页的上一级由空间给出（私密笔记本的首页回到笔记首页）
     */
    function parentLocation(): RouteLocationRaw {
        if (route.name === routes.home && space.homeParent !== null) return space.homeParent;
        if (route.name === routes.folder) {
            const id = param('folderId');
            const parentId = id === null ? null : (folders.byId.get(id)?.parent_id ?? null);
            return folderLocation(parentId);
        }
        if (level.value === 'recent') return { name: routes.home };
        if (route.name === routes.note) return previousIn([routes.search]) ?? listLocation();
        const from = level.value === 'search' ? previousIn([routes.home, routes.recent, routes.folder]) : null;
        // 从搜索和回收站回去的都是列表，不是搜索结果
        return from ?? recentLocation() ?? folderLocation(folderId.value);
    }

    /** 回到上一级（移动端导航栏的返回，做法见 shell/core/go-up.ts） */
    const up = (): Promise<void> => goUp(router, parentLocation());

    /** 设置页只有一个，不分空间 */
    const openSettings = (section?: string) =>
        router.push({ name: ROUTE.settings, params: section ? { section } : {} });

    return {
        level,
        hasParent,
        folderId,
        recent,
        noteId,
        searchKeyword,
        openFolder,
        openRecent,
        openNote,
        closeNote,
        openSearch,
        changeSearch,
        openTrash,
        openSettings,
        up,
    };
}
