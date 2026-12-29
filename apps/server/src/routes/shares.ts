// 分享的接口（docs/10-api.md 第 2.7 节，docs/12-sharing.md）。
// /public/ 下的三个是给访客用的，不需要登录；其余的是主人管理分享用的。
import { createRoute, type OpenAPIHono, z } from '@hono/zod-openapi';
import { getCookie, setCookie } from 'hono/cookie';
import { createMiddleware } from 'hono/factory';
import type { Context } from 'hono';
import { SHARES } from '../config';
import type { AppEnv } from '../env';
import { shareReadRateLimit, shareVerifyRateLimit } from '../middleware/rate-limit';
import { requireReauth, requireSession } from '../middleware/session';
import { NUMERIC_LIMITS } from '../settings';
import type { AccessGrant, ShareView } from '../services/share.service';
import type { ShareBreakerStatus } from '../services/share-breaker.service';
import { fileResponse } from './attachments';
import { DocSchema, FormatSchema, IdSchema, SchemaVersionSchema } from './entities';
import { errorResponse, TimestampSchema } from './schemas';

// ---------------------------------------------------------------- schema

const ShareIdSchema = z
    .string()
    .regex(/^[A-Za-z0-9_-]{8,64}$/)
    .openapi({ description: '分享 id。出现在分享网址的路径里，不是秘密' });

const ShareSchema = z
    .object({
        id: ShareIdSchema,
        note_id: IdSchema,
        note_title: z.string(),
        has_password: z.boolean(),
        expires_at: TimestampSchema,
        max_views: z.int().nullable().openapi({ description: '访问次数上限。null 表示不限' }),
        view_count: z.int().openapi({ description: '近似的访问次数：读到正文算一次，加载图片和视频不算' }),
        requests_today: z.int().openapi({
            description: '今天的请求数。只在服务端的内存里统计，是近似值，可能偏低',
        }),
        exhausted: z.boolean().openapi({ description: '访问次数已经到了上限，正文不再提供' }),
        created_at: TimestampSchema,
    })
    .openapi('Share', { description: '一条分享。令牌不在其中：服务端不保存令牌的原文' });

const CreateShareSchema = z
    .object({
        expires_in_hours: z
            .int()
            .min(NUMERIC_LIMITS.share_max_ttl_hours.min)
            .max(NUMERIC_LIMITS.share_max_ttl_hours.max)
            .openapi({ description: '有效期，小时。不能超过设置里的「分享最长有效期」' }),
        password: z
            .string()
            .min(SHARES.passwordMinChars)
            .max(SHARES.passwordMaxChars)
            .optional()
            .openapi({ description: '访问密码，可选。它只是一道门，不参与任何加密' }),
        max_views: z.int().min(1).max(1_000_000).optional().openapi({
            description: '访问次数上限，可选。计数是近似的，不能当作严格的「只能看 N 次」',
        }),
    })
    .openapi('CreateShareRequest');

const CreatedShareSchema = z
    .object({
        share: ShareSchema,
        token: z.string().openapi({ description: '分享令牌。只在创建时返回这一次' }),
        url: z.string().openapi({ description: '完整的分享链接，令牌在 # 后面' }),
    })
    .openapi('CreatedShare');

const ShareListSchema = z
    .object({
        items: z.array(ShareSchema).openapi({ description: '还没到期的分享，快到期的在前' }),
        active: z.int().openapi({ description: '当前有效的分享数' }),
        max_active: z.int().openapi({ description: '同时有效的分享数上限' }),
    })
    .openapi('ShareList');

const SharedNoteSchema = z
    .object({
        password_required: z.boolean().openapi({
            description: '这条分享有访问密码，而且还没有通过校验。为 true 时 note 是 null',
        }),
        note: z
            .object({
                title: z.string(),
                format: FormatSchema,
                schema_version: SchemaVersionSchema,
                doc: DocSchema,
                markdown: z.string().nullable().openapi({
                    description: 'Markdown 笔记的源码。富文本笔记为 null（分享页用不到派生的 Markdown）',
                }),
                updated_at: TimestampSchema,
            })
            .nullable(),
        expires_at: TimestampSchema,
        attachments: z.boolean().openapi({ description: '实例是否启用了附件。没启用时附件显示为占位' }),
        thumbnails: z.array(IdSchema).openapi({
            description: '这篇笔记的附件里有缩略图的那些。视频的封面用它：不在这里面的不用去取，取了只会得到 404',
        }),
        allow_media: z.boolean().openapi({
            description: '主人是否允许分享页提供视频和文件。不允许时只有图片能显示',
        }),
    })
    .openapi('SharedNote');

const json = <T extends z.ZodType>(schema: T) => ({ content: { 'application/json': { schema } }, required: true });

const shareParam = z.object({ id: ShareIdSchema });
const tokenHeader = z.object({
    'x-share-token': z.string().max(128).optional().openapi({ description: '分享令牌，取自分享网址 # 后面的部分' }),
});

/** 访客侧的错误，三个接口共有的那几种。 */
const publicErrors = {
    404: errorResponse('分享链接不正确，或者附件不存在'),
    410: errorResponse('分享已过期、已撤销，或已达到访问次数上限'),
    421: errorResponse('请求的主机名不是规范源'),
    429: errorResponse('请求过于频繁，或者这个分享今天的请求数已达上限'),
    503: errorResponse('今日分享页的访问量已达上限'),
};

/** 每个访客请求最先经过的一道：记数，看全局的分享预算。 */
const admitVisitor = createMiddleware<AppEnv>(async (c, next) => {
    // 触发熔断是后台操作：有执行上下文时交给 waitUntil；没有时（测试里）等它完成
    const waiting: Promise<void>[] = [];
    try {
        await c.var.services.shares.admit((work) => {
            try {
                c.executionCtx.waitUntil(work);
            } catch {
                waiting.push(work);
            }
        });
    } finally {
        await Promise.all(waiting);
    }
    await next();
});

// ---------------------------------------------------------------- 路由定义

const createShare = createRoute({
    method: 'post',
    path: '/api/v1/notes/{id}/shares',
    operationId: 'createShare',
    tags: ['shares'],
    summary: '给一篇笔记创建分享',
    description:
        '只能分享普通笔记。返回的令牌和链接只出现这一次：服务端只保存令牌的哈希，之后无法再次显示，只能撤销重建。',
    middleware: [requireSession] as const,
    request: { params: z.object({ id: IdSchema }), body: json(CreateShareSchema) },
    responses: {
        200: { description: '创建成功', content: { 'application/json': { schema: CreatedShareSchema } } },
        400: errorResponse('参数不合法、有效期超出上限，或者笔记在回收站里'),
        401: errorResponse('没有会话或会话已失效'),
        403: errorResponse('分享已停用'),
        404: errorResponse('笔记不存在'),
        409: errorResponse('同时有效的分享数已达上限'),
        503: errorResponse('写保护，或部署机密没有配置'),
    },
});

const listShares = createRoute({
    method: 'get',
    path: '/api/v1/shares',
    operationId: 'listShares',
    tags: ['shares'],
    summary: '我创建的所有分享',
    middleware: [requireSession] as const,
    request: {
        query: z.object({
            note_id: IdSchema.optional().openapi({ description: '只看这一篇笔记的分享' }),
        }),
    },
    responses: {
        200: { description: '分享列表', content: { 'application/json': { schema: ShareListSchema } } },
        401: errorResponse('没有会话或会话已失效'),
    },
});

const revokeShare = createRoute({
    method: 'delete',
    path: '/api/v1/shares/{id}',
    operationId: 'revokeShare',
    tags: ['shares'],
    summary: '撤销分享',
    description: '立即生效。写保护期间也可以撤销。重复撤销不报错。',
    middleware: [requireSession] as const,
    request: { params: shareParam },
    responses: {
        204: { description: '已撤销' },
        401: errorResponse('没有会话或会话已失效'),
    },
});

const readShare = createRoute({
    method: 'get',
    path: '/api/v1/public/shares/{id}',
    operationId: 'readShare',
    tags: ['shares'],
    summary: '读取分享的内容',
    description:
        '匿名可访问。令牌放在 X-Share-Token 请求头里。成功时同时下发一个短时效的分享访问 cookie，' +
        '图片和视频的请求靠它。读到正文算一次访问。',
    middleware: [admitVisitor, shareReadRateLimit] as const,
    request: { params: shareParam, headers: tokenHeader },
    responses: {
        200: {
            description: '分享的内容，或者「需要访问密码」',
            content: { 'application/json': { schema: SharedNoteSchema } },
        },
        ...publicErrors,
    },
});

const verifyShare = createRoute({
    method: 'post',
    path: '/api/v1/public/shares/{id}/verify',
    operationId: 'verifySharePassword',
    tags: ['shares'],
    summary: '提交分享的访问密码',
    description: '匿名可访问。通过后下发分享访问 cookie，再读一次内容即可。每个分享每个 IP 每分钟最多 5 次。',
    middleware: [admitVisitor, shareVerifyRateLimit] as const,
    request: {
        params: shareParam,
        headers: tokenHeader,
        body: json(
            z.object({ password: z.string().min(1).max(SHARES.passwordMaxChars) }).openapi('SharePasswordRequest'),
        ),
    },
    responses: {
        204: { description: '密码正确' },
        400: errorResponse('参数不合法'),
        401: errorResponse('访问密码不正确'),
        ...publicErrors,
    },
});

const fileParams = z.object({ id: ShareIdSchema, attachment_id: IdSchema });
const fileResponses = {
    200: { description: '文件内容', content: { 'application/octet-stream': { schema: z.string() } } },
    206: { description: '文件的一部分（Range 请求）' },
    304: { description: '内容没有变化' },
    401: errorResponse('没有分享访问 cookie，或者它已经过期：先读一次分享的内容'),
    403: errorResponse('分享者未开放视频和文件'),
    416: errorResponse('请求的范围超出了文件大小'),
    ...publicErrors,
};

const readShareFile = createRoute({
    method: 'get',
    path: '/api/v1/public/shares/{id}/files/{attachment_id}',
    operationId: 'readShareFile',
    tags: ['shares'],
    summary: '分享的笔记里的附件',
    description: '匿名可访问，凭分享访问 cookie。附件必须被这篇笔记引用着。支持 Range。',
    middleware: [admitVisitor] as const,
    request: { params: fileParams },
    responses: fileResponses,
});

const readShareThumb = createRoute({
    method: 'get',
    path: '/api/v1/public/shares/{id}/files/{attachment_id}/thumb',
    operationId: 'readShareFileThumb',
    tags: ['shares'],
    summary: '分享的笔记里的附件的缩略图',
    middleware: [admitVisitor] as const,
    request: { params: fileParams },
    responses: fileResponses,
});

// ---------------------------------------------------------------- 处理

const toShareJson = (share: ShareView) => ({
    id: share.id,
    note_id: share.noteId,
    note_title: share.noteTitle,
    has_password: share.hasPassword,
    expires_at: share.expiresAt,
    max_views: share.maxViews,
    view_count: share.viewCount,
    requests_today: share.requestsToday,
    exhausted: share.exhausted,
    created_at: share.createdAt,
});

function thumbnailIds(json: string): string[] {
    try {
        const parsed: unknown = JSON.parse(json);
        return Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === 'string') : [];
    } catch {
        return [];
    }
}

/** 分享访问 cookie 只在这一个分享的接口路径下发送。 */
const accessPath = (id: string): string => `/api/v1/public/shares/${id}`;

function setAccessCookie(c: Context<AppEnv>, id: string, grant: AccessGrant): void {
    setCookie(c, SHARES.accessCookieName, grant.value, {
        path: accessPath(id),
        httpOnly: true,
        secure: true,
        sameSite: 'Strict',
        maxAge: grant.maxAgeSec,
    });
}

export function registerShareRoutes(app: OpenAPIHono<AppEnv>): void {
    app.openapi(createShare, async (c) => {
        const body = c.req.valid('json');
        const created = await c.var.services.shares.create(c.req.valid('param').id, {
            expiresInHours: body.expires_in_hours,
            password: body.password,
            maxViews: body.max_views,
        });
        return c.json({ share: toShareJson(created.share), token: created.token, url: created.url }, 200);
    });

    app.openapi(listShares, async (c) => {
        const result = await c.var.services.shares.list(c.req.valid('query').note_id ?? null);
        return c.json(
            { items: result.items.map(toShareJson), active: result.active, max_active: result.maxActive },
            200,
        );
    });

    app.openapi(revokeShare, async (c) => {
        await c.var.services.shares.revoke(c.req.valid('param').id);
        return c.body(null, 204);
    });

    app.openapi(readShare, async (c) => {
        const { id } = c.req.valid('param');
        const result = await c.var.services.shares.read(
            id,
            c.req.valid('header')['x-share-token'],
            getCookie(c, SHARES.accessCookieName),
        );
        const { attachments, allowMedia } = result.passwordRequired
            ? { attachments: false, allowMedia: false }
            : result;
        if (!result.passwordRequired) setAccessCookie(c, id, result.access);
        return c.json(
            {
                password_required: result.passwordRequired,
                note: result.passwordRequired
                    ? null
                    : {
                          title: result.note.title ?? '',
                          format: result.note.format,
                          schema_version: result.note.schema_version,
                          doc: result.note.format === 'rich' ? result.note.doc : null,
                          markdown: result.note.format === 'rich' ? null : (result.note.markdown ?? ''),
                          updated_at: result.note.updated_at,
                      },
                expires_at: result.expiresAt,
                attachments,
                thumbnails: result.passwordRequired || !attachments ? [] : thumbnailIds(result.note.thumbnails),
                allow_media: allowMedia,
            },
            200,
        );
    });

    app.openapi(verifyShare, async (c) => {
        const { id } = c.req.valid('param');
        const grant = await c.var.services.shares.verifyPassword(
            id,
            c.req.valid('header')['x-share-token'],
            c.req.valid('json').password,
        );
        setAccessCookie(c, id, grant);
        return c.body(null, 204);
    });

    for (const [route, variant] of [
        [readShareFile, 'body'],
        [readShareThumb, 'thumb'],
    ] as const) {
        app.openapi(route, async (c) => {
            const { id, attachment_id } = c.req.valid('param');
            const { attachment, object } = await c.var.services.shares.openFile(
                id,
                attachment_id,
                variant,
                getCookie(c, SHARES.accessCookieName),
                c.req.raw.headers,
            );
            return fileResponse(attachment, object, variant);
        });
    }
}

const BreakerSchema = z
    .object({
        configured: z.boolean().openapi({ description: '部署里有没有配置 CF_API_TOKEN。没有配置时熔断不生效' }),
        ready: z.boolean().openapi({ description: '封禁规则已经建好，而且是给当前的规范源建的' }),
        active: z.boolean().openapi({ description: '封禁规则此刻是否启用。启用时分享的请求到不了 Worker' }),
        host: z.string().nullable().openapi({ description: '规则保护的主机名' }),
        tripped_at: TimestampSchema.nullable(),
        held_today: z.boolean().openapi({ description: '今天手动解除过，今天之内不再自动触发' }),
        last_error: z.string().nullable().openapi({ description: '最近一次调用 Cloudflare 接口失败的原因' }),
        last_error_at: TimestampSchema.nullable(),
        threshold: z.int().openapi({ description: '实际生效的阈值：不低于分享页每日请求预算' }),
        share_requests_today: z.int(),
    })
    .openapi('ShareBreaker', { description: '分享熔断的状态（docs/12-sharing.md 第 2.4 节）' });

const breakerResponse = { content: { 'application/json': { schema: BreakerSchema } } };

const getBreaker = createRoute({
    method: 'get',
    path: '/api/v1/instance/share-breaker',
    operationId: 'getShareBreaker',
    tags: ['shares'],
    summary: '分享熔断的状态',
    middleware: [requireSession] as const,
    responses: {
        200: { description: '状态', ...breakerResponse },
        401: errorResponse('没有会话或会话已失效'),
    },
});

const initBreaker = createRoute({
    method: 'post',
    path: '/api/v1/instance/share-breaker/init',
    operationId: 'initShareBreaker',
    tags: ['shares'],
    summary: '初始化熔断规则',
    description:
        '在实例的域名上创建一条停用状态的封禁规则。需要配置 CF_API_TOKEN 和自定义域名。可以重复执行。' +
        '域名上已有别的自定义规则时只追加一条，不动别的。',
    middleware: [requireReauth] as const,
    responses: {
        200: { description: '初始化之后的状态', ...breakerResponse },
        400: errorResponse('查不到实例的域名（没有用自定义域名，或者令牌的资源范围不对）'),
        401: errorResponse('没有会话或会话已失效'),
        403: errorResponse('需要再次验证身份'),
        502: errorResponse('调用 Cloudflare 接口失败'),
        503: errorResponse('没有配置 CF_API_TOKEN'),
    },
});

const liftBreaker = createRoute({
    method: 'post',
    path: '/api/v1/instance/share-breaker/lift',
    operationId: 'liftShareBreaker',
    tags: ['shares'],
    summary: '手动解除熔断',
    description: '停用封禁规则。解除之后今天之内不再自动触发。写保护期间也可以操作。',
    middleware: [requireReauth] as const,
    responses: {
        200: { description: '解除之后的状态', ...breakerResponse },
        400: errorResponse('熔断规则还没有初始化'),
        401: errorResponse('没有会话或会话已失效'),
        403: errorResponse('需要再次验证身份'),
        502: errorResponse('调用 Cloudflare 接口失败'),
        503: errorResponse('没有配置 CF_API_TOKEN'),
    },
});

const toBreakerJson = (status: ShareBreakerStatus) => ({
    configured: status.configured,
    ready: status.ready,
    active: status.active,
    host: status.host,
    tripped_at: status.trippedAt,
    held_today: status.heldToday,
    last_error: status.lastError,
    last_error_at: status.lastErrorAt,
    threshold: status.threshold,
    share_requests_today: status.shareRequestsToday,
});

export function registerShareBreakerRoutes(app: OpenAPIHono<AppEnv>): void {
    app.openapi(getBreaker, async (c) => c.json(toBreakerJson(await c.var.services.breaker.status()), 200));
    app.openapi(initBreaker, async (c) => c.json(toBreakerJson(await c.var.services.breaker.init()), 200));
    app.openapi(liftBreaker, async (c) => c.json(toBreakerJson(await c.var.services.breaker.lift()), 200));
}

/** 通过分享读附件的路径。它的响应头和主人读附件时一样，由文件响应自己设置。 */
export const isShareFilePath = (path: string): boolean => /^\/api\/v1\/public\/shares\/[^/]+\/files\//.test(path);

/** 访客用的接口都在这个前缀下。边缘熔断封禁的也是它（docs/12-sharing.md 第 2.4 节）。 */
export const PUBLIC_PREFIX = '/api/v1/public/';
