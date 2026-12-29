// 附件的接口（docs/10-api.md 第 2.6 节，docs/11-attachments.md）。
//
// 上传的请求体是文件本身，不是 JSON：直接把流转给 R2，不读进内存。
// 实例没有启用附件（没有绑定 R2、设置里也没填 R2 的访问密钥，或者在设置里关了）时，这里所有的接口都返回
// 404 attachments_disabled（StorageService.require）。
import { createRoute, type OpenAPIHono, z } from '@hono/zod-openapi';
import type { Context } from 'hono';
import type { StoredObject } from '../infra/object-store';
import { ATTACHMENTS, INLINE_MIME_TYPES, THUMB_MIME_TYPES } from '../config';
import type { AppEnv } from '../env';
import { AppError } from '../errors';
import { requireRequestBudget } from '../middleware/guards';
import { requireSession } from '../middleware/session';
import type { AttachmentRow } from '../repositories/attachment.repository';
import type { UploadSession, VaultGate } from '../services/attachment.service';
import {
    AttachmentKindSchema,
    AttachmentSchema,
    IdSchema,
    MetaEncSchema,
    ScopeSchema,
    toAttachmentJson,
    WrappedDekSchema,
} from './entities';
import { Base64UrlSchema, errorResponse, TimestampSchema } from './schemas';

const json = <T extends z.ZodType>(schema: T) => ({ content: { 'application/json': { schema } }, required: true });
/** 二进制的请求体。类型有多个时，生成的客户端固定发第一个 */
const binary = (...types: string[]) => ({
    content: Object.fromEntries(types.map((type) => [type, { schema: z.string().openapi({ format: 'binary' }) }])),
    required: true,
});

const idParam = z.object({ id: IdSchema });

// ---------------------------------------------------------------- schema

const MIME_PATTERN = /^[a-z0-9][a-z0-9!#$&^_.+-]{0,63}\/[a-z0-9][a-z0-9!#$&^_.+-]{0,63}$/;

const InitSchema = z
    .object({
        id: IdSchema,
        scope: ScopeSchema.default('normal'),
        kind: AttachmentKindSchema,
        size: z
            .int()
            .min(1)
            .max(ATTACHMENTS.partSize * ATTACHMENTS.maxParts)
            .openapi({ description: '文件的字节数。私密附件是密文的字节数' }),
        thumb_size: z.int().min(0).max(ATTACHMENTS.thumbMaxBytes).default(0).openapi({
            description: '缩略图的字节数，没有则为 0。它计入配额，之后上传的缩略图必须正好这么大',
        }),
        name: z.string().max(ATTACHMENTS.nameChars).default(''),
        mime: z
            .string()
            .max(129)
            .default('application/octet-stream')
            .openapi({ description: '文件类型。不合法的值按 application/octet-stream 处理' }),
        width: z.int().min(1).max(1_000_000).nullable().default(null),
        height: z.int().min(1).max(1_000_000).nullable().default(null),
        duration_ms: z.int().min(0).nullable().default(null),
        sha256: z
            .string()
            .regex(/^[A-Za-z0-9_-]{43}$/)
            .nullable()
            .default(null)
            .openapi({ description: '文件内容的 SHA-256，Base64URL。由客户端计算，服务端只保存，下载方自行校验' }),
        meta_enc: MetaEncSchema.optional().openapi({
            description: '仅私密附件，必填：文件名、类型、尺寸、时长的密文信封。此时 name、mime 等明文字段不要填',
        }),
        wrapped_dek: WrappedDekSchema.optional().openapi({ description: '仅私密附件，必填' }),
        nonce_prefix: Base64UrlSchema.optional().openapi({
            description: '仅私密附件，必填：分块加密的 nonce 前缀，19 字节',
        }),
    })
    .openapi('AttachmentInit', {
        description:
            '私密附件（scope 为 vault）在客户端加密后上传，size 是密文的字节数，kind 一律填 file；' +
            '它的上传分片是 8,388,736 字节（8 个密文分块）。此后这个附件的所有操作都要求解锁态',
    });

const UploadStateSchema = z
    .object({
        mode: z.enum(['single', 'multipart']).openapi({
            description: 'single：整个文件用 PUT …/body 一次传完。multipart：按分片用 PUT …/parts/{n} 逐个上传',
        }),
        part_size: z.int().openapi({ description: '分片的字节数。最后一片是剩下的部分。single 时就是文件的大小' }),
        total_parts: z.int(),
        completed_parts: z.array(z.int()).openapi({ description: '已经传完的分片序号，从 1 开始，升序' }),
        expires_at: TimestampSchema.openapi({ description: '过了这个时间还没完成的上传会被清掉' }),
    })
    .openapi('UploadState');

const UploadSessionSchema = z
    .object({ attachment: AttachmentSchema, upload: UploadStateSchema })
    .openapi('UploadSession', {
        description: 'attachment.status 是 committed 时上传已经完成，不需要再传任何东西',
    });

const LargestSchema = z
    .object({
        items: z.array(
            z
                .object({
                    attachment: AttachmentSchema,
                    notes: z
                        .array(z.object({ id: IdSchema, title: z.string() }))
                        .openapi({ description: '引用它的笔记。为空表示已经没有笔记在用，过了宽限期会被回收' }),
                })
                .openapi('AttachmentUsage'),
        ),
    })
    .openapi('AttachmentUsageList');

const toSessionJson = (session: UploadSession) => ({
    attachment: toAttachmentJson(session.attachment),
    upload: {
        mode: session.upload.mode,
        part_size: session.upload.partSize,
        total_parts: session.upload.totalParts,
        completed_parts: session.upload.completedParts,
        expires_at: session.upload.expiresAt,
    },
});

// ---------------------------------------------------------------- 路由定义

const disabled = errorResponse('此实例没有启用附件');
const unauthenticated = errorResponse('没有会话或会话已失效');

const initUpload = createRoute({
    method: 'post',
    path: '/api/v1/attachments',
    operationId: 'initAttachmentUpload',
    tags: ['attachments'],
    summary: '初始化上传，预留配额',
    description:
        '附件 id 由客户端生成。同一个 id 再次调用返回当前的进度（续传），不重复预留配额。' +
        '不超过 16 MiB 的文件一次传完，更大的分片上传。',
    middleware: [requireSession] as const,
    request: { body: json(InitSchema) },
    responses: {
        200: { description: '上传会话', content: { 'application/json': { schema: UploadSessionSchema } } },
        400: errorResponse('参数不合法'),
        401: unauthenticated,
        403: errorResponse('这种类型的文件被限额设置禁止了'),
        404: disabled,
        409: errorResponse('这个 id 已经用于另一个文件'),
        410: errorResponse('这个 id 的附件已经被删除'),
        413: errorResponse('文件超过了大小上限'),
        423: errorResponse('私密笔记本未解锁'),
        503: errorResponse('写保护中'),
        507: errorResponse('附件的总容量已达上限'),
    },
});

const listLargest = createRoute({
    method: 'get',
    path: '/api/v1/attachments',
    operationId: 'listLargestAttachments',
    tags: ['attachments'],
    summary: '最大的若干个附件，以及引用它们的笔记',
    description: '设置页用它帮主人找出占空间的文件。',
    middleware: [requireSession] as const,
    request: {
        query: z.object({ limit: z.coerce.number().int().min(1).max(ATTACHMENTS.largestPageSize).default(20) }),
    },
    responses: {
        200: { description: '按大小从大到小', content: { 'application/json': { schema: LargestSchema } } },
        401: unauthenticated,
        404: disabled,
    },
});

const getUpload = createRoute({
    method: 'get',
    path: '/api/v1/attachments/{id}/upload',
    operationId: 'getAttachmentUpload',
    tags: ['attachments'],
    summary: '查询上传的进度（续传用）',
    middleware: [requireSession] as const,
    request: { params: idParam },
    responses: {
        200: { description: '上传会话', content: { 'application/json': { schema: UploadSessionSchema } } },
        401: unauthenticated,
        404: errorResponse('附件不存在，或者此实例没有启用附件'),
        410: errorResponse('这个附件已经被删除'),
    },
});

const putBody = createRoute({
    method: 'put',
    path: '/api/v1/attachments/{id}/body',
    operationId: 'uploadAttachmentBody',
    tags: ['attachments'],
    summary: '小文件单次上传',
    description: '请求体是文件本身，必须带 Content-Length，且等于初始化时声明的大小。',
    middleware: [requireSession] as const,
    request: { params: idParam, body: binary('application/octet-stream') },
    responses: {
        204: { description: '已收到' },
        400: errorResponse('大小不对，或者内容与声明的校验值不符'),
        401: unauthenticated,
        404: errorResponse('附件不存在，或者此实例没有启用附件'),
        409: errorResponse('这个附件已经上传完成'),
        503: errorResponse('写保护中'),
    },
});

const putPart = createRoute({
    method: 'put',
    path: '/api/v1/attachments/{id}/parts/{n}',
    operationId: 'uploadAttachmentPart',
    tags: ['attachments'],
    summary: '上传一个分片',
    description: '分片序号从 1 开始。同一个分片重复上传是安全的，后一次覆盖前一次。',
    middleware: [requireSession] as const,
    request: {
        params: z.object({ id: IdSchema, n: z.coerce.number().int().min(1).max(ATTACHMENTS.maxParts) }),
        body: binary('application/octet-stream'),
    },
    responses: {
        204: { description: '已收到' },
        400: errorResponse('分片序号或大小不对'),
        401: unauthenticated,
        404: errorResponse('附件不存在，或者此实例没有启用附件'),
        409: errorResponse('这个附件已经上传完成'),
        503: errorResponse('写保护中'),
    },
});

const putThumb = createRoute({
    method: 'put',
    path: '/api/v1/attachments/{id}/thumb',
    operationId: 'uploadAttachmentThumb',
    tags: ['attachments'],
    summary: '上传缩略图',
    description: '缩略图由客户端生成，最长边 480 像素。在完成上传之前调用。类型只能是 JPEG、PNG 或 WebP。',
    middleware: [requireSession] as const,
    // 列出具体的类型，不用 image/*：生成器认不出通配的类型。App 的缩略图统一是 JPEG，所以放第一个
    request: { params: idParam, body: binary('image/jpeg', 'image/png', 'image/webp') },
    responses: {
        204: { description: '已收到' },
        400: errorResponse('大小或类型不对'),
        401: unauthenticated,
        404: errorResponse('附件不存在，或者此实例没有启用附件'),
        409: errorResponse('这个附件已经上传完成'),
        503: errorResponse('写保护中'),
    },
});

const completeUpload = createRoute({
    method: 'post',
    path: '/api/v1/attachments/{id}/complete',
    operationId: 'completeAttachmentUpload',
    tags: ['attachments'],
    summary: '完成上传',
    description: '之后附件可以被笔记引用。上传完 24 小时内没有被任何笔记引用的附件会被回收。',
    middleware: [requireSession] as const,
    request: { params: idParam },
    responses: {
        200: { description: '附件的元数据', content: { 'application/json': { schema: AttachmentSchema } } },
        400: errorResponse('上传的文件与声明的不符'),
        401: unauthenticated,
        404: errorResponse('附件不存在，或者此实例没有启用附件'),
        409: errorResponse('文件还没有传完。details.missing_parts 是缺的分片'),
        410: errorResponse('这个附件已经被删除'),
        503: errorResponse('写保护中'),
    },
});

const RestoreSchema = z
    .object({
        kind: AttachmentKindSchema,
        size: z
            .int()
            .min(1)
            .max(ATTACHMENTS.partSize * ATTACHMENTS.maxParts),
        name: z.string().max(ATTACHMENTS.nameChars).default(''),
        mime: z.string().max(129).default('application/octet-stream'),
        width: z.int().min(1).max(1_000_000).nullable().default(null),
        height: z.int().min(1).max(1_000_000).nullable().default(null),
        duration_ms: z.int().min(0).nullable().default(null),
        sha256: z
            .string()
            .regex(/^[A-Za-z0-9_-]{43}$/)
            .nullable()
            .default(null),
        created_at: TimestampSchema.nullable().default(null),
        scope: ScopeSchema.default('normal'),
        meta_enc: MetaEncSchema.optional().openapi({
            description:
                '仅私密附件，必填：元数据的密文信封。备份之后重建过私密笔记本时，是客户端用现在的 Vault Key 重新加密过的',
        }),
        wrapped_dek: WrappedDekSchema.optional().openapi({
            description: '仅私密附件，必填：用现在的 Vault Key 包着的附件密钥',
        }),
        nonce_prefix: Base64UrlSchema.optional().openapi({ description: '仅私密附件，必填：来自备份' }),
        keep_thumb: z.boolean().default(true).openapi({
            description:
                '缩略图要不要一起放回来。私密附件的缩略图绑定着当时的 Vault Key，重建过私密笔记本之后解不开，此时传 false',
        }),
    })
    .openapi('AttachmentRestore', {
        description:
            '附件的元数据，来自备份。私密附件（scope 为 vault）的 kind 填 file，name、mime 等明文字段不填，size 是密文的字节数',
    });

const restoreAttachment = createRoute({
    method: 'post',
    path: '/api/v1/attachments/{id}/restore',
    operationId: 'restoreAttachment',
    tags: ['attachments'],
    summary: '把一个已经被回收的附件放回来',
    description:
        '从备份恢复笔记时用：笔记引用的附件可能已经被回收，但文件还留在存储桶里。' +
        '文件还在就按备份里的元数据把记录补回来；附件本来就在时直接返回它。文件已经不在了返回 404。' +
        '私密附件要求解锁态。',
    middleware: [requireSession] as const,
    request: { params: idParam, body: json(RestoreSchema) },
    responses: {
        200: { description: '附件的元数据', content: { 'application/json': { schema: AttachmentSchema } } },
        400: errorResponse('参数不合法'),
        401: unauthenticated,
        404: errorResponse('文件已经不在了，或者此实例没有启用附件'),
        409: errorResponse('这个附件正在上传'),
        423: errorResponse('这是私密附件，而私密笔记本未解锁'),
        503: errorResponse('写保护中'),
    },
});

const cancelUpload = createRoute({
    method: 'delete',
    path: '/api/v1/attachments/{id}/upload',
    operationId: 'cancelAttachmentUpload',
    tags: ['attachments'],
    summary: '取消上传，释放预留的配额',
    middleware: [requireSession] as const,
    request: { params: idParam },
    responses: {
        204: { description: '已取消（或者本来就不存在）' },
        401: unauthenticated,
        404: disabled,
        409: errorResponse('上传已经完成，不能取消'),
        503: errorResponse('写保护中'),
    },
});

const fileResponses = {
    200: {
        description: '文件内容',
        content: { 'application/octet-stream': { schema: z.string().openapi({ format: 'binary' }) } },
    },
    206: { description: '请求了 Range 时：文件的一部分' },
    304: { description: '带了 If-None-Match 且内容没变' },
    401: unauthenticated,
    404: errorResponse('附件不存在，或者此实例没有启用附件'),
    416: errorResponse('请求的范围超出了文件大小'),
    423: errorResponse('这是私密附件，而私密笔记本未解锁'),
};

const getFile = createRoute({
    method: 'get',
    path: '/api/v1/files/{id}',
    operationId: 'getFile',
    tags: ['attachments'],
    summary: '下载或播放附件',
    description:
        '支持 Range（视频拖动进度条靠它）和 If-None-Match。' +
        '图片、常见的音视频和 PDF 可以在浏览器里直接打开，其余类型只能下载。',
    middleware: [requireSession] as const,
    request: { params: idParam },
    responses: fileResponses,
});

const getThumb = createRoute({
    method: 'get',
    path: '/api/v1/files/{id}/thumb',
    operationId: 'getFileThumb',
    tags: ['attachments'],
    summary: '附件的缩略图',
    description: '每日请求预算用完后暂停到 UTC 零点。原文件不受影响。',
    middleware: [requireSession, requireRequestBudget] as const,
    request: { params: idParam },
    responses: { ...fileResponses, 503: errorResponse('今日的请求额度已用完（budget_exhausted）') },
});

// ---------------------------------------------------------------- 处理

/** 上传请求的正文和长度。没有 Content-Length 的请求（分块传输）不接受：R2 要事先知道长度。 */
function uploadBody(c: Context<AppEnv>): { body: ReadableStream<Uint8Array>; length: number } {
    const header = c.req.header('Content-Length');
    const length = header === undefined ? NaN : Number(header);
    const body = c.req.raw.body as ReadableStream<Uint8Array> | null;
    if (!Number.isInteger(length) || length < 1 || !body) {
        throw new AppError(400, 'invalid_request', 'An upload needs Content-Length and a request body');
    }
    return { body, length };
}

/** Content-Disposition 里的文件名：一个只含 ASCII 的后备名，加上按 RFC 5987 编码的原名。 */
function disposition(inline: boolean, name: string): string {
    const fallback = name.replace(/[^\x20-\x7e]|["\\/]/g, '_').slice(0, 100) || 'file';
    const encoded = encodeURIComponent(name || 'file').replace(
        /['()*]/g,
        (ch) => '%' + ch.charCodeAt(0).toString(16).toUpperCase(),
    );
    return `${inline ? 'inline' : 'attachment'}; filename="${fallback}"; filename*=UTF-8''${encoded}`;
}

/**
 * 把 R2 的对象变成响应（docs/11-attachments.md 第 3 节）。
 * 响应头的意图：即使文件是 HTML，直接打开也不能执行脚本；浏览器不许猜类型；别的网站不许引用。
 */
export function fileResponse(attachment: AttachmentRow, object: StoredObject, variant: 'body' | 'thumb'): Response {
    const headers = new Headers();
    let type: string;
    let inline: boolean;
    if (attachment.scope === 'vault') {
        // 私密附件和它的缩略图都是密文，只能由客户端下载后解密
        type = 'application/octet-stream';
        inline = false;
    } else if (variant === 'thumb') {
        const stored = object.contentType ?? '';
        type = THUMB_MIME_TYPES.has(stored) ? stored : 'image/jpeg';
        inline = true;
    } else {
        inline = INLINE_MIME_TYPES.has(attachment.mime ?? '');
        type = inline ? attachment.mime! : 'application/octet-stream';
    }
    headers.set('Content-Type', type);
    headers.set(
        'Content-Disposition',
        disposition(inline, variant === 'thumb' ? 'thumbnail' : (attachment.name ?? '')),
    );
    headers.set('ETag', object.httpEtag);
    headers.set('Accept-Ranges', 'bytes');
    headers.set('Cache-Control', `private, max-age=${ATTACHMENTS.cacheMaxAgeSec}`);
    headers.set('Content-Security-Policy', "sandbox; default-src 'none'");
    headers.set('X-Content-Type-Options', 'nosniff');
    headers.set('Cross-Origin-Resource-Policy', 'same-origin');
    headers.set('Referrer-Policy', 'no-referrer');

    if (!object.body) return new Response(null, { status: 304, headers });

    const range = object.range;
    if (range) {
        const { offset, length } = range;
        headers.set('Content-Range', `bytes ${offset}-${offset + length - 1}/${object.size}`);
        headers.set('Content-Length', String(length));
        return new Response(object.body, { status: 206, headers });
    }
    headers.set('Content-Length', String(object.size));
    return new Response(object.body, { status: 200, headers });
}

/** 私密附件的门：碰到私密附件时才调用。会话处于解锁态就顺延一下，否则 423。 */
const vaultGate =
    (c: Context<AppEnv>): VaultGate =>
    () =>
        c.var.services.vault.requireUnlocked(c.var.session!);

export function registerAttachmentRoutes(app: OpenAPIHono<AppEnv>): void {
    app.openapi(initUpload, async (c) => {
        const body = c.req.valid('json');
        const mime = body.mime.toLowerCase();
        const session = await c.var.services.attachments.init(
            {
                id: body.id,
                scope: body.scope,
                kind: body.kind,
                size: body.size,
                thumbSize: body.thumb_size,
                name: body.name,
                mime: MIME_PATTERN.test(mime) ? mime : 'application/octet-stream',
                width: body.width,
                height: body.height,
                durationMs: body.duration_ms,
                sha256: body.sha256,
                metaEnc: body.meta_enc ?? null,
                wrappedDek: body.wrapped_dek ?? null,
                noncePrefix: body.nonce_prefix ?? null,
            },
            vaultGate(c),
        );
        return c.json(toSessionJson(session), 200);
    });

    app.openapi(listLargest, async (c) => {
        const items = await c.var.services.attachments.listLargest(c.req.valid('query').limit);
        return c.json(
            {
                items: items.map((item) => ({
                    attachment: toAttachmentJson(item.attachment),
                    notes: item.references.map((reference) => ({
                        id: reference.note_id,
                        title: reference.title ?? '',
                    })),
                })),
            },
            200,
        );
    });

    app.openapi(getUpload, async (c) =>
        c.json(toSessionJson(await c.var.services.attachments.getUpload(c.req.valid('param').id, vaultGate(c))), 200),
    );

    app.openapi(putBody, async (c) => {
        const { body, length } = uploadBody(c);
        await c.var.services.attachments.putBody(c.req.valid('param').id, body, length, vaultGate(c));
        return c.body(null, 204);
    });

    app.openapi(putPart, async (c) => {
        const { id, n } = c.req.valid('param');
        const { body, length } = uploadBody(c);
        await c.var.services.attachments.putPart(id, n, body, length, vaultGate(c));
        return c.body(null, 204);
    });

    app.openapi(putThumb, async (c) => {
        const { body, length } = uploadBody(c);
        const type = (c.req.header('Content-Type') ?? '').split(';')[0]!.trim().toLowerCase();
        await c.var.services.attachments.putThumb(c.req.valid('param').id, body, length, type, vaultGate(c));
        return c.body(null, 204);
    });

    app.openapi(completeUpload, async (c) =>
        c.json(toAttachmentJson(await c.var.services.attachments.complete(c.req.valid('param').id, vaultGate(c))), 200),
    );

    app.openapi(restoreAttachment, async (c) => {
        const body = c.req.valid('json');
        const mime = body.mime.toLowerCase();
        const row = await c.var.services.attachments.restore(
            {
                id: c.req.valid('param').id,
                scope: body.scope,
                kind: body.kind,
                size: body.size,
                name: body.name,
                mime: MIME_PATTERN.test(mime) ? mime : 'application/octet-stream',
                width: body.width,
                height: body.height,
                durationMs: body.duration_ms,
                sha256: body.sha256,
                createdAt: body.created_at,
                metaEnc: body.meta_enc ?? null,
                wrappedDek: body.wrapped_dek ?? null,
                noncePrefix: body.nonce_prefix ?? null,
                keepThumb: body.keep_thumb,
            },
            vaultGate(c),
        );
        return c.json(toAttachmentJson(row), 200);
    });

    app.openapi(cancelUpload, async (c) => {
        await c.var.services.attachments.cancel(c.req.valid('param').id, vaultGate(c));
        return c.body(null, 204);
    });

    app.openapi(getFile, async (c) => {
        const { attachment, object } = await c.var.services.attachments.open(
            c.req.valid('param').id,
            'body',
            c.req.raw.headers,
            vaultGate(c),
        );
        return fileResponse(attachment, object, 'body');
    });

    app.openapi(getThumb, async (c) => {
        const { attachment, object } = await c.var.services.attachments.open(
            c.req.valid('param').id,
            'thumb',
            c.req.raw.headers,
            vaultGate(c),
        );
        return fileResponse(attachment, object, 'thumb');
    });
}

/** 这些路径的请求体是文件，不受 JSON 请求体大小上限的约束（它们各自核对长度）。 */
export const isUploadPath = (method: string, path: string): boolean =>
    method === 'PUT' && /^\/api\/v1\/attachments\/[^/]+\/(body|thumb|parts\/\d+)$/.test(path);

/** 文件下载的响应头由它自己设置（内容安全策略、缓存都与普通接口不同）。 */
export const isFilePath = (path: string): boolean => path.startsWith('/api/v1/files/');
