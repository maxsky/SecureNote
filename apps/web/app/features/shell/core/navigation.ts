// 启动流程里「该去哪个页面」的判断（docs/14-web-client.md 第 8 节）。
// 纯函数，由全局路由中间件调用。

/** 两张路由表共用的路由名。 */
export const ROUTE = {
    home: 'home',
    setup: 'setup',
    login: 'login',
    recover: 'recover',
    /** 「最新」：所有文件夹里的笔记，最近编辑的在前 */
    recent: 'recent',
    folder: 'folder',
    note: 'note',
    search: 'search',
    trash: 'trash',
    // 私密笔记本里对应的几个页面（features/vault）
    vault: 'vault',
    vaultFolder: 'vault-folder',
    vaultNote: 'vault-note',
    vaultSearch: 'vault-search',
    vaultTrash: 'vault-trash',
    settings: 'settings',
    /** 设置里的旧地址 /settings/<安全下面的一项>，转到 /settings/security/<项>（features/settings/core/sections.ts） */
    settingsLegacy: 'settings-legacy',
    share: 'share',
    /** App 登录时做人机验证的小页面（docs/15-mobile-client.md 第 3 节） */
    appTurnstile: 'app-turnstile',
    notFound: 'not-found',
} as const;

export interface NavigationContext {
    /** 实例是否已认领 */
    claimed: boolean;
    /** 规范源。未认领时为 null */
    canonicalOrigin: string | null;
    /** 当前页面的源（location.origin） */
    currentOrigin: string;
    /** 是否检查规范源。本地开发时前端和接口不在同一个地址，关掉 */
    enforceCanonicalOrigin: boolean;
    authenticated: boolean;
    /** 目标路由 */
    to: {
        name: string | null;
        fullPath: string;
        /** 不登录也能访问的页面 */
        isPublic: boolean;
        /** 登录页网址里的 redirect 参数 */
        redirect: string | null;
    };
}

export type NavigationDecision =
    | { type: 'proceed' }
    | { type: 'redirect'; path: string }
    /** 跳到另一个源，需要整页跳转 */
    | { type: 'external'; url: string };

const PROCEED: NavigationDecision = { type: 'proceed' };

/**
 * 登录后要回到的路径只接受站内路径。
 * 以两个斜杠或「斜杠加反斜杠」开头的会被浏览器当成另一个站点的地址，一律不要。
 */
export function safeRedirectPath(value: string | null | undefined): string | null {
    if (!value || !value.startsWith('/') || value.startsWith('//') || value.startsWith('/\\')) return null;
    return value;
}

export function decideNavigation(context: NavigationContext): NavigationDecision {
    const { to } = context;

    // 未认领：除了认领页，什么都做不了
    if (!context.claimed) {
        return to.name === ROUTE.setup ? PROCEED : { type: 'redirect', path: '/setup' };
    }

    // 会话 cookie 和跨站防护都依赖「只有一个确定的地址」，从别的入口进来的一律带到规范源
    if (
        context.enforceCanonicalOrigin &&
        context.canonicalOrigin &&
        context.canonicalOrigin !== context.currentOrigin
    ) {
        return { type: 'external', url: `${context.canonicalOrigin}${to.fullPath}` };
    }

    if (to.name === ROUTE.setup) {
        return { type: 'redirect', path: context.authenticated ? '/' : '/login' };
    }

    if (!context.authenticated) {
        if (to.isPublic) return PROCEED;
        // 记下原本要去的地方，登录后回来。首页不用记
        const back = to.fullPath === '/' ? '' : `?redirect=${encodeURIComponent(to.fullPath)}`;
        return { type: 'redirect', path: `/login${back}` };
    }

    if (to.name === ROUTE.login) {
        return { type: 'redirect', path: safeRedirectPath(to.redirect) ?? '/' };
    }

    return PROCEED;
}
