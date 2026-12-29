// 移动端的底部标签和导航栏的「返回」（docs/14-web-client.md 第 4.2 节）。
// 搜索和私密笔记本不是标签：它们的几屏算在「笔记」下面。私密笔记本的首页、解锁界面的返回回到笔记首页，
// 搜索的返回回到点搜索之前的那一屏。
import { createPinia, setActivePinia } from 'pinia';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createSSRApp } from 'vue';
import {
    createMemoryHistory,
    createRouter,
    type RouteLocationRaw,
    routeLocationKey,
    type Router,
    routerKey,
} from 'vue-router';
import { normalSpace } from '../app/features/notes/core/normal-space';
import { useLibraryNav } from '../app/features/notes/core/useLibraryNav';
import { goUp } from '../app/features/shell/core/go-up';
import { ROUTE } from '../app/features/shell/core/navigation';
import { MAIN_TABS, tabOfRoute } from '../app/features/shell/core/useMainTabs';
import { vaultParent, vaultSpace } from '../app/features/vault/core/vault-space';
import mobileRoutes from '../app/routes.mobile';

describe('底部标签', () => {
    it('两个：笔记、设置，没有「搜索」和「私密」', () => {
        expect(MAIN_TABS).toEqual(['notes', 'settings']);
    });

    it('私密笔记本的几个地址（包括它自己的搜索、回收站）亮着「笔记」', () => {
        for (const name of [ROUTE.vault, ROUTE.vaultFolder, ROUTE.vaultNote, ROUTE.vaultSearch, ROUTE.vaultTrash]) {
            expect(tabOfRoute(name), name).toBe('notes');
        }
    });

    it('设置亮着「设置」，别的（包括搜索）都算「笔记」', () => {
        expect(tabOfRoute(ROUTE.search)).toBe('notes');
        expect(tabOfRoute(ROUTE.settings)).toBe('settings');
        expect(tabOfRoute(ROUTE.folder)).toBe('notes');
        expect(tabOfRoute(undefined)).toBe('notes');
    });

    it('移动端路由表里 /vault 下面的每个地址都有对应的标签', () => {
        const vaultNames = (mobileRoutes[0]!.children ?? [])
            .filter((route) => route.path.startsWith('vault'))
            .map((route) => String(route.name));
        expect(vaultNames).toHaveLength(5);
        for (const name of vaultNames) expect(tabOfRoute(name), name).toBe('notes');
    });
});

describe('私密笔记本的首页', () => {
    it('普通区的首页是最上一层；私密笔记本的首页在笔记首页下面', () => {
        expect(normalSpace.homeParent).toBeNull();
        expect(vaultSpace.homeParent).toBe(vaultParent);
        expect(vaultParent).toEqual({ name: ROUTE.home });
    });

    it('首页导航栏的标题：普通区是实例的标题；私密笔记本是它自己的名字', () => {
        expect(normalSpace.text.homeTitle).toBeNull();
        expect(vaultSpace.text.homeTitle).toBe('私密笔记本');
    });
});

describe('导航栏的返回', () => {
    /** 只有 goUp 用到的那几样：地址解析、历史里的上一条、后退和替换 */
    function fakeRouter(back: string | null) {
        const router = {
            resolve: (location: RouteLocationRaw) => ({
                fullPath:
                    typeof location === 'object' && 'name' in location && location.name === ROUTE.home ? '/' : '/x',
            }),
            options: { history: { state: { back } } },
            back: vi.fn(),
            replace: vi.fn(async () => undefined),
        };
        return router;
    }

    it('历史里的上一条就是上一级（从笔记首页点进来的）：后退一步', async () => {
        const router = fakeRouter('/');
        await goUp(router as unknown as Router, vaultParent);
        expect(router.back).toHaveBeenCalledOnce();
        expect(router.replace).not.toHaveBeenCalled();
    });

    it.each([
        ['直接打开的地址，没有上一条', null],
        ['从别处跳进来的（设置里的「打开」）', '/settings/security/vault'],
    ])('%s：换成上一级的地址，不往历史里多加一条', async (_name, back) => {
        const router = fakeRouter(back);
        await goUp(router as unknown as Router, vaultParent);
        expect(router.back).not.toHaveBeenCalled();
        expect(router.replace).toHaveBeenCalledWith({ fullPath: '/' });
    });
});

describe('搜索页的返回', () => {
    beforeEach(() => setActivePinia(createPinia()));

    /** 停在 at，浏览器历史里的上一个是 back（刷新过的页面：内存里没有记着从哪里来的）。返回后退了没有、换成了哪个地址 */
    async function upFrom(at: string, back: string | null): Promise<{ back: boolean; replaced: string | null }> {
        const router = createRouter({ history: createMemoryHistory(), routes: mobileRoutes });
        const target = router.resolve(at);
        const goBack = vi.fn();
        const replace = vi.fn<(to: { fullPath: string }) => Promise<void>>();
        const app = createSSRApp({});
        app.provide(routeLocationKey, target as never);
        app.provide(routerKey, {
            resolve: router.resolve,
            options: { history: { state: { back } } },
            back: goBack,
            replace,
        } as never);
        await app.runWithContext(() => useLibraryNav()).up();
        return { back: goBack.mock.calls.length > 0, replaced: replace.mock.calls[0]?.[0].fullPath ?? null };
    }

    it.each(['/', '/recent', '/folders/f1'])('从 %s 点进来的：后退一步回到那里', async (from) => {
        expect(await upFrom('/search?q=x', from)).toEqual({ back: true, replaced: null });
    });

    it('直接打开的、从别处跳进来的：换成首页', async () => {
        expect(await upFrom('/search?q=x', null)).toEqual({ back: false, replaced: '/' });
        expect(await upFrom('/search', '/settings')).toEqual({ back: false, replaced: '/' });
        // 上一个是一篇笔记时也不回到笔记里去
        expect(await upFrom('/search?q=x', '/notes/n1')).toEqual({ back: false, replaced: '/' });
    });

    it('从搜索结果打开的笔记：返回到搜索结果', async () => {
        expect(await upFrom('/notes/n1', '/search?q=x')).toEqual({ back: true, replaced: null });
    });

    it('还没有搜时地址是 /search，不带空的关键词', () => {
        expect(normalSpace.searchLocation('')).toEqual({ name: ROUTE.search, query: {} });
        expect(normalSpace.searchLocation('鸡蛋')).toEqual({ name: ROUTE.search, query: { q: '鸡蛋' } });
    });
});
