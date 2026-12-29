// 接口错误的统一处理（docs/14-web-client.md 第 5.4 节）。
//
// 这些情况与具体页面无关，任何一个接口都可能遇到，所以集中在这里处理一次，
// 各页面仍然会收到同一个错误，可以再给出自己的提示：
//   - 会话失效：清掉本地的会话状态，回登录页，登录后回到原来的页面
//   - 写保护、Cloudflare 的 D1 额度用完：记下恢复时间，界面据此亮出提示，保存先停下
//   - 私密笔记本在服务端已经上锁（解锁态过期了）：让本机也回到上锁状态
//   - 会话锁着屏：显示锁屏界面
//   - 被 Cloudflare Access 拦下（它的验证过期了）：提示刷新页面重新验证
import { type ApiError, CLIENT_ERROR } from './api';

export interface ApiGuardContext {
    /** 本地是否认为自己已登录 */
    isAuthenticated(): boolean;
    clearSession(): void;
    /** 当前所在的页面 */
    currentRoute(): { fullPath: string; isPublic: boolean };
    /** 站内跳转 */
    redirect(path: string): void;
    /** retryAfterSeconds 取自服务端的响应，没有时为 null */
    markWriteProtected(retryAfterSeconds: number | null): void;
    /** Cloudflare 的 D1 当日额度用完了。retryAfterSeconds 同上 */
    markQuotaExhausted(retryAfterSeconds: number | null): void;
    /** 服务端说私密笔记本没有解锁。没有私密笔记本的场合可以不给 */
    vaultLocked?(): void;
    /** 服务端说这个会话锁着屏（别的标签页锁的，或者刚刚闲置自动锁了） */
    sessionLocked?(): void;
    /** 请求被 Cloudflare Access 拦下了 */
    accessRequired?(): void;
}

/** 登录页的地址，带上登录后要回到的路径。首页不用记。 */
export function loginPathFor(fullPath: string): string {
    return fullPath === '/' ? '/login' : `/login?redirect=${encodeURIComponent(fullPath)}`;
}

export function createApiGuard(context: ApiGuardContext): (error: ApiError) => void {
    return (error) => {
        if (error.code === 'unauthenticated') {
            // 本来就没登录时（例如启动时查询会话）这不是意外，不用处理
            if (!context.isAuthenticated()) return;
            context.clearSession();
            const route = context.currentRoute();
            if (!route.isPublic) context.redirect(loginPathFor(route.fullPath));
            return;
        }
        if (error.code === 'write_protected' || error.code === 'quota_exhausted') {
            const retryAfter = error.details.retry_after;
            const seconds = typeof retryAfter === 'number' ? retryAfter : null;
            if (error.code === 'write_protected') context.markWriteProtected(seconds);
            else context.markQuotaExhausted(seconds);
            return;
        }
        if (error.code === 'vault_locked') context.vaultLocked?.();
        if (error.code === 'session_locked') context.sessionLocked?.();
        if (error.code === CLIENT_ERROR.accessRequired) context.accessRequired?.();
    };
}
