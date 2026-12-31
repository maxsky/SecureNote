// 附件存储的设置：从哪里来、总开关、在设置里填 R2 的访问密钥（docs/11-attachments.md 第 0 节）。
import { createRoute, type OpenAPIHono, z } from '@hono/zod-openapi';
import type { AppEnv } from '../env';
import { requireReauth, requireSession } from '../middleware/session';
import { ACCESS_KEY_PATTERN, ACCOUNT_ID_PATTERN, BUCKET_NAME_PATTERN } from '../settings';
import { errorResponse, TimestampSchema } from './schemas';

const StorageStatusSchema = z
    .object({
        source: z.enum(['binding', 's3', 'none']).openapi({
            description: '存储从哪里来：binding 是部署配置里的 R2 绑定，s3 是设置里填的访问密钥，none 是都没有',
        }),
        enabled: z.boolean().openapi({ description: '附件的总开关' }),
        active: z.boolean().openapi({ description: '附件现在能不能用：有存储，而且总开关开着' }),
        s3: z
            .object({
                account_id: z.string(),
                bucket: z.string(),
                access_key_id: z.string(),
                enabled_at: TimestampSchema,
            })
            .nullable()
            .openapi({ description: '设置里填的那套密钥。Secret Access Key 不返回' }),
        region: z.string().nullable().optional().openapi({
            description:
                '存储桶所在的区域，Cloudflare 的区域代码（大写，例如 APAC）。只有部署时绑定的存储桶知道；用设置里填的密钥、取不到时为 null',
        }),
        s3_unreadable: z.boolean().openapi({
            description: '设置里填了密钥，但解不开（更换过 INSTANCE_SECRET），需要重新填一次',
        }),
    })
    .openapi('StorageStatus');

const statusResponse = (description: string) => ({
    description,
    content: { 'application/json': { schema: StorageStatusSchema } },
});

const json = <T extends z.ZodType>(schema: T) => ({ content: { 'application/json': { schema } }, required: true });

const getStorage = createRoute({
    method: 'get',
    path: '/api/v1/instance/storage',
    operationId: 'getStorage',
    tags: ['instance'],
    summary: '附件存储的状态',
    middleware: [requireSession] as const,
    responses: {
        200: statusResponse('附件存储的状态'),
        401: errorResponse('没有会话或会话已失效'),
    },
});

const patchStorage = createRoute({
    method: 'patch',
    path: '/api/v1/instance/storage',
    operationId: 'setStorageEnabled',
    tags: ['instance'],
    summary: '附件的总开关',
    description: '关掉后附件和定期备份暂停，文件和记录都留着，重新打开后一切照旧。需要最近再次验证过身份。',
    middleware: [requireReauth] as const,
    request: { body: json(z.object({ enabled: z.boolean() }).openapi('StorageSwitchRequest')) },
    responses: {
        200: statusResponse('新的状态'),
        401: errorResponse('没有会话或会话已失效'),
        403: errorResponse('需要再次验证身份'),
    },
});

const putStorageS3 = createRoute({
    method: 'put',
    path: '/api/v1/instance/storage/s3',
    operationId: 'enableStorageS3',
    tags: ['instance'],
    summary: '在设置里填 R2 的访问密钥（或换一套）',
    description:
        '服务端用这套密钥当场写入、读回、删除一个探测对象，都成功才保存，并打开总开关。' +
        'Secret Access Key 用 INSTANCE_SECRET 派生的密钥加密后保存，之后不再返回。' +
        '部署配置里已经有 R2 绑定时返回 409。需要最近再次验证过身份。',
    middleware: [requireReauth] as const,
    request: {
        body: json(
            z
                .object({
                    account_id: z.string().regex(ACCOUNT_ID_PATTERN).openapi({ description: 'Cloudflare 的账号 ID' }),
                    bucket: z.string().regex(BUCKET_NAME_PATTERN).openapi({ description: '存储桶的名字' }),
                    access_key_id: z.string().regex(ACCESS_KEY_PATTERN),
                    secret_access_key: z.string().min(16).max(256),
                })
                .openapi('StorageS3Request'),
        ),
    },
    responses: {
        200: statusResponse('已保存并开启'),
        400: errorResponse(
            '写法不对，或者用这套密钥读写存储桶没有成功（storage_check_failed，details.reason 说明原因）',
        ),
        401: errorResponse('没有会话或会话已失效'),
        403: errorResponse('需要再次验证身份'),
        409: errorResponse('部署配置里已经有 R2 绑定'),
        503: errorResponse('暂时连不上 R2（storage_unreachable）'),
    },
});

const deleteStorageS3 = createRoute({
    method: 'delete',
    path: '/api/v1/instance/storage/s3',
    operationId: 'removeStorageS3',
    tags: ['instance'],
    summary: '删掉设置里的 R2 访问密钥',
    description: '附件和定期备份随之停用，存储桶里的文件和数据库里的记录都留着。需要最近再次验证过身份。',
    middleware: [requireReauth] as const,
    responses: {
        204: { description: '已删除' },
        401: errorResponse('没有会话或会话已失效'),
        403: errorResponse('需要再次验证身份'),
    },
});

export function registerStorageRoutes(app: OpenAPIHono<AppEnv>): void {
    app.openapi(getStorage, async (c) => c.json(await c.var.services.storage.status(), 200));

    app.openapi(patchStorage, async (c) =>
        c.json(await c.var.services.storage.setEnabled(c.req.valid('json').enabled), 200),
    );

    app.openapi(putStorageS3, async (c) => c.json(await c.var.services.storage.enableS3(c.req.valid('json')), 200));

    app.openapi(deleteStorageS3, async (c) => {
        await c.var.services.storage.removeS3();
        return c.body(null, 204);
    });
}
