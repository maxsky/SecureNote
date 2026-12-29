import { createRoute, type OpenAPIHono, z } from '@hono/zod-openapi';
import type { Context } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import { DEVICE, SESSION } from '../config';
import type { AppEnv } from '../env';
import { type HumanCheckAction, TURNSTILE_TOKEN_MAX } from '../services/human-check.service';
import { AppError } from '../errors';
import { clientIp } from '../infra/http';
import { authRateLimit } from '../middleware/rate-limit';
import { requireReauth, requireSession } from '../middleware/session';
import type { SessionRow } from '../repositories/session.repository';
import type { SessionGrant } from '../services/auth.service';
import { PREFERENCES } from '../settings';
import { Base64UrlSchema, errorResponse, KdfParamsSchema, TimestampSchema } from './schemas';

// ---------------------------------------------------------------- schema

export const ClientKindSchema = z.enum(['web', 'app']).openapi('ClientKind', {
    description: 'web 用 cookie 保持会话；app 在响应里拿到令牌，之后用 Authorization 请求头',
});

const SessionSchema = z
    .object({
        id: z.string(),
        kind: ClientKindSchema,
        device_name: z.string(),
        created_at: TimestampSchema,
        last_seen_at: TimestampSchema,
        expires_at: TimestampSchema,
        current: z.boolean().openapi({ description: '是否就是发起这个请求的会话' }),
        locked: z.boolean().openapi({ description: '是否锁着屏。锁屏期间只能解锁（再次验证）或登出' }),
    })
    .openapi('Session');

export const SessionGrantSchema = z
    .object({
        session: SessionSchema,
        token: z
            .string()
            .nullable()
            .openapi({ description: '会话令牌。只对 app 返回；web 的令牌在 cookie 里，这里是 null' }),
        device_token: z
            .string()
            .nullable()
            .openapi({
                description:
                    '设备令牌（docs/07-auth.md 第 4.1 节）。只对 app 返回：App 按实例存好，下次登录时放进请求的 device_token；' +
                    'web 的在设备 cookie 里，这里是 null',
            }),
    })
    .openapi('SessionGrant');

export const DeviceNameSchema = z.string().trim().min(1).max(100);

/** 人机验证（Turnstile）的令牌。实例启用了人机验证（实例信息里有 turnstile_site_key）时必填 */
const TurnstileTokenSchema = z.string().min(1).max(TURNSTILE_TOKEN_MAX).optional().openapi({
    description:
        'Cloudflare Turnstile 的令牌。实例信息里的 turnstile_site_key 不为空时必填，不通过时返回 403 turnstile_failed',
});

const json = <T extends z.ZodType>(schema: T) => ({ content: { 'application/json': { schema } }, required: true });

// ---------------------------------------------------------------- 路由定义

const setup = createRoute({
    method: 'post',
    path: '/api/v1/setup',
    operationId: 'setupInstance',
    tags: ['instance'],
    summary: '认领实例',
    description: '部署后第一次访问时调用。校验 SETUP_TOKEN，设置主密码，并把当前访问地址记为规范源。',
    middleware: [authRateLimit] as const,
    request: {
        body: json(
            z
                .object({
                    setup_token: z.string().min(1).max(512),
                    salt: Base64UrlSchema.openapi({ description: '客户端生成的 16 字节盐' }),
                    kdf: KdfParamsSchema,
                    login_auth: Base64UrlSchema.openapi({ description: '由主密码派生的 32 字节认证值' }),
                    device_name: DeviceNameSchema,
                    client: ClientKindSchema,
                    language: z
                        .enum(PREFERENCES.language.values)
                        .optional()
                        .openapi({ description: '认领时选的界面语言，存进偏好。不带时按 zh-CN' }),
                })
                .openapi('SetupRequest'),
        ),
    },
    responses: {
        200: { description: '认领成功', content: { 'application/json': { schema: SessionGrantSchema } } },
        400: errorResponse('参数不合法'),
        401: errorResponse('认领密钥不正确'),
        409: errorResponse('实例已经被认领'),
        429: errorResponse('请求过于频繁'),
        503: errorResponse('部署机密没有配置'),
    },
});

const authParams = createRoute({
    method: 'get',
    path: '/api/v1/auth/params',
    operationId: 'getAuthParams',
    tags: ['auth'],
    summary: '主密码的盐和 KDF 参数',
    description: '匿名可访问。客户端据此在本地派生认证值，并应检查参数不低于内置的下限。',
    responses: {
        200: {
            description: '参数',
            content: {
                'application/json': {
                    schema: z.object({ salt: Base64UrlSchema, kdf: KdfParamsSchema }).openapi('AuthParams'),
                },
            },
        },
        404: errorResponse('实例尚未认领'),
    },
});

const login = createRoute({
    method: 'post',
    path: '/api/v1/auth/login',
    operationId: 'login',
    tags: ['auth'],
    summary: '主密码登录',
    description:
        'Web 登录成功时除了会话 cookie，还种下（或续上）设备 cookie `__Host-sn_device`。' +
        '登录时带着认得的设备 cookie 就不算新设备，不发「新设备登录」的邮件（docs/07-auth.md 第 4.1 节）。' +
        'App 没有 cookie：设备令牌在响应的 device_token 里，下次登录时放进请求的 device_token。',
    middleware: [authRateLimit] as const,
    request: {
        body: json(
            z
                .object({
                    login_auth: Base64UrlSchema,
                    device_name: DeviceNameSchema,
                    client: ClientKindSchema,
                    turnstile_token: TurnstileTokenSchema,
                    device_token: z
                        .string()
                        .max(256)
                        .optional()
                        .openapi({
                            description:
                                'App 上次登录时拿到的设备令牌。认得就不算新设备；写法不对或者不认得都当作新设备，不会因此登录失败。' +
                                'Web 不用这个字段，用设备 cookie',
                        }),
                })
                .openapi('LoginRequest'),
        ),
    },
    responses: {
        200: { description: '登录成功', content: { 'application/json': { schema: SessionGrantSchema } } },
        400: errorResponse('参数不合法'),
        401: errorResponse('密码不正确'),
        403: errorResponse('人机验证没有通过（turnstile_failed）'),
        404: errorResponse('实例尚未认领'),
        423: errorResponse('失败次数过多，暂时锁定'),
        429: errorResponse('请求过于频繁'),
        503: errorResponse('今日密码登录已暂停、部署机密没有配置，或者暂时无法完成人机验证'),
    },
});

const currentSession = createRoute({
    method: 'get',
    path: '/api/v1/auth/session',
    operationId: 'getCurrentSession',
    tags: ['auth'],
    summary: '当前会话',
    middleware: [requireSession] as const,
    responses: {
        200: { description: '当前会话', content: { 'application/json': { schema: SessionSchema } } },
        401: errorResponse('没有会话或会话已失效'),
    },
});

const logout = createRoute({
    method: 'post',
    path: '/api/v1/auth/logout',
    operationId: 'logout',
    tags: ['auth'],
    summary: '登出，吊销当前会话',
    middleware: [requireSession] as const,
    responses: {
        204: { description: '已登出' },
        401: errorResponse('没有会话或会话已失效'),
    },
});

const lock = createRoute({
    method: 'post',
    path: '/api/v1/auth/lock',
    operationId: 'lockSession',
    tags: ['auth'],
    summary: '锁屏',
    description:
        '锁住当前会话。之后除了查看当前会话、解锁、登出，别的需要登录的接口都返回 423 session_locked，' +
        '刷新页面或在别的标签页打开也一样。私密笔记本随之上锁。' +
        '解锁就是一次再次验证：主密码用 POST /auth/reauth，Passkey 用 POST /auth/passkey/reauth。',
    middleware: [requireSession] as const,
    responses: {
        204: { description: '已锁屏' },
        401: errorResponse('没有会话或会话已失效'),
    },
});

const activity = createRoute({
    method: 'post',
    path: '/api/v1/auth/activity',
    operationId: 'reportActivity',
    tags: ['auth'],
    summary: '报告一次操作',
    description:
        '网页上真有操作（键盘、鼠标、触摸）时调用，最多每 2 分钟一次，后台同步不调；只在主人开了自动锁屏时调。' +
        '开着自动锁屏时，网页会话距最后一次操作超过锁屏时长再加 3 分钟，服务端把会话锁上，之后的请求返回 ' +
        '423 session_locked，这个接口也一样。登录、解锁也算一次操作。App 不用调：App 的会话不按这个锁。',
    middleware: [requireSession] as const,
    responses: {
        204: { description: '已记下' },
        401: errorResponse('没有会话或会话已失效'),
    },
});

const reauth = createRoute({
    method: 'post',
    path: '/api/v1/auth/reauth',
    operationId: 'reauthenticate',
    tags: ['auth'],
    summary: '再次验证身份',
    description: '敏感操作之前调用。验证通过后 5 分钟内可以执行敏感操作。锁着屏时，验证通过即解锁。',
    middleware: [requireSession] as const,
    request: { body: json(z.object({ login_auth: Base64UrlSchema }).openapi('ReauthRequest')) },
    responses: {
        200: {
            description: '验证通过',
            content: {
                'application/json': { schema: z.object({ reauth_at: TimestampSchema }).openapi('ReauthResult') },
            },
        },
        401: errorResponse('密码不正确，或没有会话'),
        423: errorResponse('失败次数过多，暂时锁定'),
    },
});

const listSessions = createRoute({
    method: 'get',
    path: '/api/v1/sessions',
    operationId: 'listSessions',
    tags: ['auth'],
    summary: '列出所有会话',
    middleware: [requireSession] as const,
    responses: {
        200: {
            description: '会话列表',
            content: {
                'application/json': { schema: z.object({ items: z.array(SessionSchema) }).openapi('SessionList') },
            },
        },
        401: errorResponse('没有会话或会话已失效'),
    },
});

const revokeSession = createRoute({
    method: 'delete',
    path: '/api/v1/sessions/{id}',
    operationId: 'revokeSession',
    tags: ['auth'],
    summary: '吊销指定会话',
    middleware: [requireReauth] as const,
    request: { params: z.object({ id: z.string().min(1).max(64) }) },
    responses: {
        204: { description: '已吊销' },
        401: errorResponse('没有会话或会话已失效'),
        403: errorResponse('需要再次验证身份'),
        404: errorResponse('会话不存在'),
    },
});

const passwordFields = {
    salt: Base64UrlSchema.openapi({ description: '客户端新生成的 16 字节盐' }),
    kdf: KdfParamsSchema,
    login_auth: Base64UrlSchema.openapi({ description: '由新主密码派生的 32 字节认证值' }),
};

const changePassword = createRoute({
    method: 'put',
    path: '/api/v1/auth/password',
    operationId: 'changePassword',
    tags: ['auth'],
    summary: '修改主密码',
    description:
        '每次都要带上由当前主密码派生的认证值，只有登录态不够（Passkey 也不行）。' +
        '当前密码不对返回 401 invalid_credentials，计入这个会话的再次验证失败次数，次数过多时返回 423 locked_out。' +
        '修改后，除当前会话外的所有会话被吊销。',
    request: {
        body: json(
            z
                .object({
                    current_login_auth: Base64UrlSchema.openapi({ description: '由当前主密码派生的认证值' }),
                    ...passwordFields,
                })
                .openapi('ChangePasswordRequest'),
        ),
    },
    responses: {
        204: { description: '已修改' },
        400: errorResponse('参数不合法'),
        401: errorResponse('没有会话或会话已失效，或者当前主密码不正确'),
        423: errorResponse('当前主密码试错次数过多，暂时锁定'),
    },
});

const recover = createRoute({
    method: 'post',
    path: '/api/v1/recover',
    operationId: 'recoverInstance',
    tags: ['instance'],
    summary: '用 RESET_TOKEN 重置主密码',
    description:
        '忘记主密码时使用。先在 Cloudflare 控制台给 Worker 添加机密 RESET_TOKEN，再调用本接口。重置后所有会话作废；同一个 RESET_TOKEN 只能用一次。私密笔记本不受影响。',
    middleware: [authRateLimit] as const,
    request: {
        body: json(
            z
                .object({
                    reset_token: z.string().min(1).max(512),
                    ...passwordFields,
                    turnstile_token: TurnstileTokenSchema,
                })
                .openapi('RecoverRequest'),
        ),
    },
    responses: {
        204: { description: '已重置' },
        400: errorResponse('参数不合法'),
        403: errorResponse('人机验证没有通过（turnstile_failed）'),
        401: errorResponse('重置密钥不正确'),
        404: errorResponse('实例尚未认领'),
        409: errorResponse('这个 RESET_TOKEN 已经用过'),
        429: errorResponse('请求过于频繁'),
        503: errorResponse('RESET_TOKEN 没有配置'),
    },
});

// ---------------------------------------------------------------- 处理函数

const toSessionJson = (row: SessionRow, currentId: string | undefined) => ({
    id: row.id,
    kind: row.kind,
    device_name: row.device_name,
    created_at: row.created_at,
    last_seen_at: row.last_seen_at,
    expires_at: row.expires_at,
    current: row.id === currentId,
    locked: row.locked_at !== null,
});

/**
 * Web 把令牌放进 HttpOnly cookie；App 在响应体里拿到令牌。
 * Web 同时种下（或者续上）设备 cookie：下次从这个浏览器登录就认得，不算新设备（docs/07-auth.md 第 4.1 节）。
 */
export function grantResponse(c: Context<AppEnv>, grant: SessionGrant) {
    const isWeb = grant.session.kind === 'web';
    if (isWeb) {
        setCookie(c, SESSION.cookieName, grant.token, {
            httpOnly: true,
            secure: true,
            sameSite: 'Strict',
            path: '/',
            maxAge: Math.floor(SESSION.webIdleMs / 1000),
        });
        setCookie(c, DEVICE.cookieName, grant.deviceToken, {
            httpOnly: true,
            secure: true,
            sameSite: 'Strict',
            path: '/',
            maxAge: Math.floor(DEVICE.maxAgeMs / 1000),
        });
    }
    return {
        session: toSessionJson(grant.session, grant.session.id),
        token: isWeb ? null : grant.token,
        device_token: isWeb ? null : grant.deviceToken,
    };
}

/** 人机验证（实例启用了的话）。放在核对密码之前：没通过就不去碰失败计数 */
function humanCheck(c: Context<AppEnv>, token: string | undefined, action: HumanCheckAction): Promise<void> {
    return c.var.services.humanCheck.require(token, {
        ip: clientIp(c.req.raw),
        hostname: new URL(c.req.url).hostname,
        action,
    });
}

function currentSessionOf(c: Context<AppEnv>): SessionRow {
    const session = c.var.session;
    if (!session) throw new AppError(401, 'unauthenticated', 'Sign-in required');
    return session;
}

export function registerAuthRoutes(app: OpenAPIHono<AppEnv>): void {
    app.openapi(setup, async (c) => {
        const body = c.req.valid('json');
        const grant = await c.var.services.auth.setup(
            {
                setupToken: body.setup_token,
                salt: body.salt,
                kdf: body.kdf,
                loginAuth: body.login_auth,
                deviceName: body.device_name,
                client: body.client,
                language: body.language,
            },
            new URL(c.req.url).origin,
        );
        return c.json(grantResponse(c, grant), 200);
    });

    app.openapi(authParams, async (c) => c.json(await c.var.services.auth.getParams(), 200));

    app.openapi(login, async (c) => {
        const body = c.req.valid('json');
        await humanCheck(c, body.turnstile_token, 'login');
        const grant = await c.var.services.auth.login(
            {
                loginAuth: body.login_auth,
                deviceName: body.device_name,
                client: body.client,
                // Web 认设备 cookie，App 认请求体里的设备令牌；各认各的，不混用
                deviceToken: body.client === 'app' ? body.device_token : getCookie(c, DEVICE.cookieName),
            },
            clientIp(c.req.raw),
        );
        return c.json(grantResponse(c, grant), 200);
    });

    app.openapi(currentSession, (c) => {
        const session = currentSessionOf(c);
        return c.json(toSessionJson(session, session.id), 200);
    });

    app.openapi(logout, async (c) => {
        await c.var.services.auth.logout(currentSessionOf(c).id);
        deleteCookie(c, SESSION.cookieName, { path: '/', secure: true });
        return c.body(null, 204);
    });

    app.openapi(lock, async (c) => {
        await c.var.services.auth.lockSession(currentSessionOf(c));
        return c.body(null, 204);
    });

    app.openapi(activity, async (c) => {
        await c.var.services.auth.recordActivity(currentSessionOf(c));
        return c.body(null, 204);
    });

    app.openapi(reauth, async (c) => {
        const reauthAt = await c.var.services.auth.reauthenticate(currentSessionOf(c), c.req.valid('json').login_auth);
        return c.json({ reauth_at: reauthAt }, 200);
    });

    app.openapi(listSessions, async (c) => {
        const current = currentSessionOf(c);
        const rows = await c.var.services.auth.listSessions();
        return c.json({ items: rows.map((r) => toSessionJson(r, current.id)) }, 200);
    });

    app.openapi(revokeSession, async (c) => {
        await c.var.services.auth.revokeSession(c.req.valid('param').id);
        return c.body(null, 204);
    });

    app.openapi(changePassword, async (c) => {
        const body = c.req.valid('json');
        await c.var.services.auth.changePassword(currentSessionOf(c), body.current_login_auth, {
            salt: body.salt,
            kdf: body.kdf,
            loginAuth: body.login_auth,
        });
        return c.body(null, 204);
    });

    app.openapi(recover, async (c) => {
        const body = c.req.valid('json');
        await humanCheck(c, body.turnstile_token, 'recover');
        await c.var.services.auth.recover(
            body.reset_token,
            { salt: body.salt, kdf: body.kdf, loginAuth: body.login_auth },
            clientIp(c.req.raw),
        );
        return c.body(null, 204);
    });
}
