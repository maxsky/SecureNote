import { getCookie } from 'hono/cookie';
import { createMiddleware } from 'hono/factory';
import { SESSION } from '../config';
import type { AppEnv } from '../env';
import { AppError } from '../errors';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * 锁屏时仍然可用的接口：看一眼自己的会话、解锁（主密码或 Passkey 的再次验证）、登出、再锁一次。
 * 别的接口一律当作没有会话：需要登录的返回 423 session_locked，匿名可读的照常（实例信息里的标题是默认的）。
 */
const ALLOWED_WHILE_LOCKED = new Set([
    'GET /api/v1/auth/session',
    'POST /api/v1/auth/reauth',
    'POST /api/v1/auth/passkey/reauth',
    'POST /api/v1/auth/logout',
    'POST /api/v1/auth/lock',
]);

/**
 * 网页自己发出的请求都带这个头（apps/web 的接口客户端）。在地址栏、书签里直接打开接口，或者别的网站的链接、表单，
 * 都不带，浏览器也不让别的网站的脚本加上它（会先发预检，跨站的被拒绝）
 */
const PAGE_HEADER = 'X-Requested-With';

/** 不带网页的请求头也认 cookie 的接口：附件的文件和缩略图、代取的外部图片。页面里的图片、视频、下载链接直接用这些地址，带不了请求头 */
const COOKIE_WITHOUT_PAGE_HEADER = /^\/api\/v1\/(?:files\/[^/]+(?:\/thumb)?|external-images)$/;

/** 需要登录而没有会话：锁着屏的是 423；cookie 没带网页的请求头（地址栏直接打开）的是 403；真没有的是 401。 */
function missingSession(vars: AppEnv['Variables']): AppError {
    if (vars.lockedSession) return new AppError(423, 'session_locked', 'The screen is locked; unlock it first');
    if (vars.cookieWithoutPageHeader) {
        return new AppError(
            403,
            'invalid_request',
            'Open SecureNote in the browser instead of opening its API directly',
        );
    }
    return new AppError(401, 'unauthenticated', 'Sign-in required');
}

/**
 * 找出当前请求的会话（如果有）。Web 用 cookie，App 用 Authorization 请求头；先读 cookie，没有再读请求头。
 * 这个中间件本身不拒绝匿名请求，需要登录的路由另外加 requireSession。
 */
export const resolveSession = createMiddleware<AppEnv>(async (c, next) => {
    let cookieToken = getCookie(c, SESSION.cookieName);
    // 地址栏直接打开接口（2026-12-01 定的，docs/07-auth.md 第 3.4 节）：凭 cookie 认的请求要带网页自己的请求头，
    // 不带的 cookie 不算数。需要登录的接口返回 403（不是 401，网页不会因此回到登录页）；附件的文件和缩略图、代取的外部图片例外
    const navigable = SAFE_METHODS.has(c.req.method) && COOKIE_WITHOUT_PAGE_HEADER.test(c.req.path);
    if (cookieToken && !c.req.header(PAGE_HEADER) && !navigable) {
        cookieToken = undefined;
        c.set('cookieWithoutPageHeader', true);
    }
    const header = c.req.header('Authorization');
    const bearerToken = header?.startsWith('Bearer ') ? header.slice(7).trim() : undefined;
    const token = cookieToken ?? bearerToken;

    if (token) {
        // 跨站请求防护：用 cookie 认证的写请求，Origin 必须就是本站。
        // 用 Authorization 请求头的不需要，浏览器不会自动带上它。
        if (cookieToken && !SAFE_METHODS.has(c.req.method)) {
            const origin = c.req.header('Origin');
            if (origin !== new URL(c.req.url).origin) {
                throw new AppError(403, 'invalid_request', 'Cross-site request rejected');
            }
        }
        const session = await c.var.services.auth.authenticate(token);
        if (session && session.locked_at !== null && !ALLOWED_WHILE_LOCKED.has(`${c.req.method} ${c.req.path}`)) {
            c.set('lockedSession', session);
        } else if (session) {
            c.set('session', session);
            c.set('sessionSource', cookieToken ? 'cookie' : 'bearer');
        }
    }
    await next();
});

/** 要求已登录。 */
export const requireSession = createMiddleware<AppEnv>(async (c, next) => {
    if (!c.var.session) throw missingSession(c.var);
    await next();
});

/** 要求已登录，并且最近 5 分钟内再次验证过身份。用于敏感操作。 */
export const requireReauth = createMiddleware<AppEnv>(async (c, next) => {
    const session = c.var.session;
    if (!session) throw missingSession(c.var);
    if (!c.var.services.auth.isRecentlyReauthenticated(session)) {
        throw new AppError(403, 'reauth_required', 'Re-authentication required');
    }
    await next();
});

/**
 * 要求已登录，并且私密笔记本处于解锁态。私密笔记本的读和写都要过这一关（docs/07-auth.md 第 7.5 节）。
 * 解锁态快到期时顺便顺延。
 */
export const requireUnlocked = createMiddleware<AppEnv>(async (c, next) => {
    const session = c.var.session;
    if (!session) throw missingSession(c.var);
    await c.var.services.vault.requireUnlocked(session);
    await next();
});

/**
 * 要求是 App 的会话（检查更新；验证码器，docs/07-auth.md 第 12 节）。网页的会话一律 403 app_only：网页端没有验证码器，
 * 偷到网页会话的人碰不到验证码器的接口。App 的会话只会经 Authorization 请求头来，cookie 带来的不算。
 */
export const requireAppSession = createMiddleware<AppEnv>(async (c, next) => {
    const session = c.var.session;
    if (!session) throw missingSession(c.var);
    if (session.kind !== 'app' || c.var.sessionSource !== 'bearer') {
        throw new AppError(403, 'app_only', 'Only the app can use this endpoint');
    }
    await next();
});

/** 要求是 App 的会话，并且最近 5 分钟内再次验证过身份（主密码或 Passkey，停用、重置验证码器）。 */
export const requireAppReauth = createMiddleware<AppEnv>(async (c, next) => {
    const session = c.var.session;
    if (!session) throw missingSession(c.var);
    if (session.kind !== 'app' || c.var.sessionSource !== 'bearer') {
        throw new AppError(403, 'app_only', 'Only the app can use this endpoint');
    }
    if (!c.var.services.auth.isRecentlyReauthenticated(session)) {
        throw new AppError(403, 'reauth_required', 'Re-authentication required');
    }
    await next();
});
