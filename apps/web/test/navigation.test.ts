// 启动流程里的跳转判断（docs/14-web-client.md 第 8 节）。
import { describe, expect, it } from 'vitest';
import {
    decideNavigation,
    type NavigationContext,
    ROUTE,
    safeRedirectPath,
} from '../app/features/shell/core/navigation';

const ORIGIN = 'https://note.example.com';

type Overrides = Partial<Omit<NavigationContext, 'to'>> & { to?: Partial<NavigationContext['to']> };

function context(overrides: Overrides = {}): NavigationContext {
    const { to, ...rest } = overrides;
    return {
        claimed: true,
        canonicalOrigin: ORIGIN,
        currentOrigin: ORIGIN,
        enforceCanonicalOrigin: true,
        authenticated: true,
        ...rest,
        to: { name: ROUTE.home, fullPath: '/', isPublic: false, redirect: null, ...to },
    };
}

const SETUP = { name: ROUTE.setup, fullPath: '/setup', isPublic: true };
const LOGIN = { name: ROUTE.login, fullPath: '/login', isPublic: true };

describe('未认领的实例', () => {
    const unclaimed = { claimed: false, canonicalOrigin: null, authenticated: false };

    it('任何页面都带到认领页', () => {
        expect(decideNavigation(context(unclaimed))).toEqual({ type: 'redirect', path: '/setup' });
        expect(decideNavigation(context({ ...unclaimed, to: LOGIN }))).toEqual({ type: 'redirect', path: '/setup' });
    });

    it('认领页本身放行', () => {
        expect(decideNavigation(context({ ...unclaimed, to: SETUP }))).toEqual({ type: 'proceed' });
    });
});

describe('规范源', () => {
    it('当前地址不是规范源时，整页跳到规范源的同一个路径', () => {
        const decision = decideNavigation(
            context({
                currentOrigin: 'https://securenote.someone.workers.dev',
                authenticated: false,
                to: { name: null, fullPath: '/notes/abc?x=1' },
            }),
        );
        expect(decision).toEqual({ type: 'external', url: `${ORIGIN}/notes/abc?x=1` });
    });

    it('先于登录检查：不在别的地址上显示登录页', () => {
        const decision = decideNavigation(
            context({ currentOrigin: 'https://other.example', authenticated: false, to: LOGIN }),
        );
        expect(decision).toEqual({ type: 'external', url: `${ORIGIN}/login` });
    });

    it('本地开发时不检查', () => {
        const decision = decideNavigation(
            context({ currentOrigin: 'http://localhost:3000', enforceCanonicalOrigin: false }),
        );
        expect(decision).toEqual({ type: 'proceed' });
    });

    it('未认领的实例没有规范源，不跳转', () => {
        const decision = decideNavigation(
            context({ claimed: false, canonicalOrigin: null, currentOrigin: 'https://other.example', to: SETUP }),
        );
        expect(decision).toEqual({ type: 'proceed' });
    });
});

describe('已认领、未登录', () => {
    const anonymous = { authenticated: false };

    it('需要登录的页面带到登录页', () => {
        expect(decideNavigation(context(anonymous))).toEqual({ type: 'redirect', path: '/login' });
    });

    it('记下原本要去的地方', () => {
        const decision = decideNavigation(context({ ...anonymous, to: { name: null, fullPath: '/notes/abc?x=1' } }));
        expect(decision).toEqual({ type: 'redirect', path: '/login?redirect=%2Fnotes%2Fabc%3Fx%3D1' });
    });

    it('登录页放行', () => {
        expect(decideNavigation(context({ ...anonymous, to: LOGIN }))).toEqual({ type: 'proceed' });
    });

    it('认领页已经没有意义，带到登录页', () => {
        expect(decideNavigation(context({ ...anonymous, to: SETUP }))).toEqual({ type: 'redirect', path: '/login' });
    });
});

describe('已登录', () => {
    it('主界面放行', () => {
        expect(decideNavigation(context())).toEqual({ type: 'proceed' });
    });

    it('登录页和认领页带回主界面', () => {
        expect(decideNavigation(context({ to: LOGIN }))).toEqual({ type: 'redirect', path: '/' });
        expect(decideNavigation(context({ to: SETUP }))).toEqual({ type: 'redirect', path: '/' });
    });

    it('登录页带着 redirect 时回到那个路径', () => {
        const decision = decideNavigation(context({ to: { ...LOGIN, redirect: '/notes/abc' } }));
        expect(decision).toEqual({ type: 'redirect', path: '/notes/abc' });
    });

    it('redirect 指向站外时忽略', () => {
        for (const redirect of ['https://evil.example', '//evil.example', '/\\evil.example', 'notes']) {
            const decision = decideNavigation(context({ to: { ...LOGIN, redirect } }));
            expect(decision, redirect).toEqual({ type: 'redirect', path: '/' });
        }
    });
});

describe('safeRedirectPath', () => {
    it('只接受站内路径', () => {
        expect(safeRedirectPath('/notes/abc?x=1#h')).toBe('/notes/abc?x=1#h');
        expect(safeRedirectPath('/')).toBe('/');
        expect(safeRedirectPath(null)).toBeNull();
        expect(safeRedirectPath('')).toBeNull();
        expect(safeRedirectPath('//evil.example/path')).toBeNull();
        expect(safeRedirectPath('/\\evil.example')).toBeNull();
        expect(safeRedirectPath('javascript:alert(1)')).toBeNull();
    });
});
