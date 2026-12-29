// 会话结束前后要做的事。各功能自己登记（例如笔记：把打开的那篇存上、数一数只在本机的草稿、会话结束后清掉），
// 外壳不需要知道它们的细节。
import type { Confirmer } from './confirm';
import { SHELL_TEXT } from './texts';

/**
 * 会话是怎么结束的。logout：用户主动登出（有存不上的改动，登出之前已经问过）。
 * lapsed：会话自己失效——过期、在别的设备上被登出、主密码被重置，或者打开页面时已经没有登录。
 * 服务端分不出 lapsed 的这几种（会话都查不到了）
 */
export type SessionEnd = 'logout' | 'lapsed';

export interface LogoutGuard {
    /** 用户主动登出之前。有需要用户确认的事就返回一句说明；没有返回 null */
    beforeLogout(): Promise<string | null>;
    /** 会话已经结束：收拾这台设备上属于上一个会话的数据。怎么收拾可以随结束的方式不同 */
    afterLogout(end: SessionEnd): Promise<void>;
}

const guards = new Set<LogoutGuard>();

/** 登记一个守卫。返回取消登记的函数。 */
export function registerLogoutGuard(guard: LogoutGuard): () => void {
    guards.add(guard);
    return () => guards.delete(guard);
}

/** 登出之前调用。返回需要用户确认的说明，没有则是空数组。某个守卫出错不妨碍登出。 */
export async function collectLogoutWarnings(): Promise<string[]> {
    const warnings = await Promise.all([...guards].map((guard) => guard.beforeLogout().catch(() => null)));
    return warnings.filter((warning): warning is string => warning !== null);
}

/**
 * 用户主动登出之前（首页、顶栏、锁屏上的「登出」）：还有没存上的改动时弹确认框说明，登出会清掉它们。
 * 用户确认或者没有要说明的返回 true，取消返回 false
 */
export async function confirmLogout(confirm: Confirmer): Promise<boolean> {
    const warnings = await collectLogoutWarnings();
    if (warnings.length === 0) return true;
    return confirm({
        title: SHELL_TEXT.session.logoutConfirmTitle,
        message: warnings.join('\n'),
        confirmText: SHELL_TEXT.session.logoutAnyway,
        danger: true,
    });
}

/** 会话结束之后调用。重复调用没有副作用。 */
export async function runLogoutCleanup(end: SessionEnd): Promise<void> {
    await Promise.all([...guards].map((guard) => guard.afterLogout(end).catch(() => undefined)));
}
