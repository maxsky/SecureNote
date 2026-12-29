// 桌面和移动使用相同的路径和路由名，同一个链接在两种设备上都能打开对应的页面（docs/14-web-client.md 第 3.3 节）。
import { describe, expect, it } from 'vitest';
import {
    createMemoryHistory,
    createRouter,
    type RouteLocation,
    type RouteLocationRaw,
    type RouteRecordRaw,
} from 'vue-router';
import { SECURITY_PARTS } from '../app/features/settings/core/sections';
import { ROUTE } from '../app/features/shell/core/navigation';
import desktopRoutes from '../app/routes.desktop';
import mobileRoutes from '../app/routes.mobile';

interface FlatRoute {
    path: string;
    name: string | null;
    isPublic: boolean;
    redirect: string | null;
}

/** 把嵌套的路由表展开成「完整路径、路由名、是否公开」的列表，按路径排序。 */
function flatten(routes: readonly RouteRecordRaw[], parent = ''): FlatRoute[] {
    const out: FlatRoute[] = [];
    for (const route of routes) {
        const path = route.path.startsWith('/') ? route.path : `${parent.replace(/\/$/, '')}/${route.path}`;
        if (route.children?.length) {
            out.push(...flatten(route.children, path));
            continue;
        }
        out.push({
            path,
            name: typeof route.name === 'string' ? route.name : null,
            isPublic: route.meta?.public === true,
            redirect: typeof route.redirect === 'string' ? route.redirect : null,
        });
    }
    return out.sort((a, b) => a.path.localeCompare(b.path));
}

/**
 * 路由表里所有按需加载的页面组件的源码（函数体里有 import() 的路径）。
 * standalone 为真时只要独立页面（分享页），否则只要属于某一套界面的页面。
 */
function componentSources(routes: readonly RouteRecordRaw[], standalone = false): string[] {
    return routes.flatMap((route) => [
        ...(typeof route.component === 'function' && (route.meta?.standalone === true) === standalone
            ? [route.component.toString()]
            : []),
        ...componentSources(route.children ?? [], standalone),
    ]);
}

describe('两张路由表', () => {
    const desktop = flatten(desktopRoutes);
    const mobile = flatten(mobileRoutes);

    it('路径、路由名、是否需要登录完全一致', () => {
        expect(desktop).toEqual(mobile);
    });

    it('包含认领、登录、重置主密码和主界面', () => {
        const byName = Object.fromEntries(desktop.map((route) => [route.name, route]));
        expect(byName[ROUTE.home]).toMatchObject({ path: '/', isPublic: false });
        expect(byName[ROUTE.setup]).toMatchObject({ path: '/setup', isPublic: true });
        expect(byName[ROUTE.login]).toMatchObject({ path: '/login', isPublic: true });
        // 重置主密码是在登录不了的时候用的，必须不登录就能打开
        expect(byName[ROUTE.recover]).toMatchObject({ path: '/recover', isPublic: true });
    });

    it('分享页、App 的人机验证页不登录就能打开，两套界面用的是同一个页面，它们不属于任何一套界面', () => {
        const byName = Object.fromEntries(desktop.map((route) => [route.name, route]));
        expect(byName[ROUTE.share]).toMatchObject({ path: '/s/:shareId', isPublic: true });
        expect(byName[ROUTE.appTurnstile]).toMatchObject({ path: '/app/turnstile', isPublic: true });
        const sources = [componentSources(desktopRoutes, true), componentSources(mobileRoutes, true)];
        expect(sources[0]).toHaveLength(2);
        expect(sources[0]).toEqual(sources[1]);
        expect(sources[0]![0]).toContain('/share-page/');
        expect(sources[0]![1]).toContain('/auth/ui/AppTurnstilePage.vue');
        for (const source of sources[0]!) {
            expect(source).not.toContain('/ui-desktop/');
            expect(source).not.toContain('/ui-mobile/');
        }
    });

    it('每条路由都有名字，名字不重复', () => {
        for (const routes of [desktop, mobile]) {
            const names = routes.map((route) => route.name);
            expect(names).not.toContain(null);
            expect(new Set(names).size).toBe(names.length);
        }
    });

    it('各自只指向自己那套界面的页面', () => {
        const desktopSources = componentSources(desktopRoutes);
        const mobileSources = componentSources(mobileRoutes);
        expect(desktopSources.length).toBeGreaterThan(0);
        expect(mobileSources.length).toBe(desktopSources.length);
        for (const source of desktopSources) {
            expect(source).toContain('/ui-desktop/');
            expect(source).not.toContain('/ui-mobile/');
        }
        for (const source of mobileSources) {
            expect(source).toContain('/ui-mobile/');
            expect(source).not.toContain('/ui-desktop/');
        }
    });
});

describe('设置的地址', () => {
    // 主密码、Passkey、登录的设备、人机验证、私密笔记本原来各是一个分区，2026-12-15 起在「安全」下面（D48）。
    // 只解析地址、不真的跳转：跳转会去加载页面组件
    it.each([
        ['桌面', desktopRoutes],
        ['移动', mobileRoutes],
    ])('%s：旧地址 /settings/<项> 转到 /settings/security/<项>，新地址和别的分区不转', (_, routes) => {
        const router = createRouter({ history: createMemoryHistory(), routes });
        for (const part of SECURITY_PARTS) {
            const legacy = router.resolve(`/settings/${part}`);
            expect(legacy.name).toBe(ROUTE.settingsLegacy);
            const redirect = legacy.matched.at(-1)?.redirect as (to: RouteLocation) => RouteLocationRaw;
            expect(router.resolve(redirect(legacy)).fullPath).toBe(`/settings/security/${part}`);
        }
        expect(router.resolve('/settings/security/vault')).toMatchObject({
            name: ROUTE.settings,
            params: { section: 'security', part: 'vault' },
        });
        expect(router.resolve('/settings/security')).toMatchObject({
            name: ROUTE.settings,
            params: { section: 'security' },
        });
        expect(router.resolve('/settings/preferences')).toMatchObject({
            name: ROUTE.settings,
            params: { section: 'preferences' },
        });
        expect(router.resolve('/settings').name).toBe(ROUTE.settings);
    });
});
