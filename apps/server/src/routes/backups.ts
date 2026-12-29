// 定期备份的接口（docs/10-api.md 第 2.6.1 节，docs/16-deployment.md 第 8.5 节）。
//
// 笔记的恢复没有专门的接口：浏览器读取备份的内容，再用普通的写接口把数据写回去。
// 验证码器（格式 3 起）例外：网页碰不到它的接口，由服务端从备份文件里原样写回（POST /backups/{id}/otp-restore）。
// 实例没有启用附件（没有绑定 R2、设置里也没填 R2 的访问密钥，或者在设置里关了）时，这里所有的接口都返回
// 404 attachments_disabled（StorageService.require）。
import { createRoute, type OpenAPIHono, z } from '@hono/zod-openapi';
import type { AppEnv } from '../env';
import { AppError } from '../errors';
import { fromBase64Url, timingSafeEqual } from '../infra/crypto';
import { internalCallToken } from '../infra/secrets';
import { requireReauth, requireSession } from '../middleware/session';
import type { BackupRow } from '../repositories/backup.repository';
import { BackupSettingsSchema } from './instance';
import { errorResponse, TimestampSchema } from './schemas';

// 备份的 id 是服务端生成的 UUID
const BackupIdSchema = z.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);

const BackupSchema = z
    .object({
        id: BackupIdSchema,
        status: z.enum(['running', 'complete', 'failed']).openapi({
            description: 'running：正在进行，分多次完成。complete：可以用来恢复。failed：没有做成，原因见 error',
        }),
        triggered_by: z.enum(['schedule', 'manual']),
        started_at: TimestampSchema,
        completed_at: TimestampSchema.nullable(),
        bytes: z.int().openapi({ description: '占用的字节数' }),
        note_count: z.int(),
        chunk_count: z.int().openapi({ description: '分段的个数。分段的文件名是 00000.ndjson、00001.ndjson……' }),
        error: z.string().nullable().openapi({
            description: '失败的原因：storage_full（空间不够，被跳过）、stalled（太久没有完成，被放弃）',
        }),
    })
    .openapi('Backup');

const BackupListSchema = z
    .object({
        settings: BackupSettingsSchema,
        backups: z.array(BackupSchema).openapi({ description: '新的在前' }),
        total_bytes: z.int().openapi({ description: '全部备份占用的空间。它计入附件的总容量' }),
        next_backup_at: TimestampSchema.nullable().openapi({
            description: '下一次定期备份最早什么时候开始。没有开启定期备份时为 null。到时间而数据没有变化的话会跳过',
        }),
    })
    .openapi('BackupList');

const toBackupJson = (row: BackupRow) => ({
    id: row.id,
    status: (['running', 'complete', 'failed'].includes(row.status) ? row.status : 'failed') as
        'running' | 'complete' | 'failed',
    triggered_by: (row.triggered_by === 'manual' ? 'manual' : 'schedule') as 'schedule' | 'manual',
    started_at: row.started_at,
    completed_at: row.completed_at,
    bytes: row.bytes,
    note_count: row.note_count,
    chunk_count: row.chunk_count,
    error: row.error,
});

const disabled = errorResponse('此实例没有启用 R2，没有定期备份');
const unauthenticated = errorResponse('没有会话或会话已失效');
const reauth = errorResponse('需要再次验证身份');

const listBackups = createRoute({
    method: 'get',
    path: '/api/v1/backups',
    operationId: 'listBackups',
    tags: ['backups'],
    summary: '备份列表、占用空间、下次备份时间',
    middleware: [requireSession] as const,
    responses: {
        200: { description: '备份', content: { 'application/json': { schema: BackupListSchema } } },
        401: unauthenticated,
        404: disabled,
    },
});

const startBackup = createRoute({
    method: 'post',
    path: '/api/v1/backups',
    operationId: 'startBackup',
    tags: ['backups'],
    summary: '立即开始一次备份',
    description:
        '备份分多次完成，这个接口只是开始它；之后用列表接口查看进度。已经有一份在进行时返回那一份。' +
        '手动开始的不看周期，也不看数据有没有变化。',
    middleware: [requireSession] as const,
    responses: {
        200: { description: '正在进行的备份', content: { 'application/json': { schema: BackupSchema } } },
        401: unauthenticated,
        404: disabled,
        503: errorResponse('写保护中'),
        507: errorResponse('存储空间不够放下一份新的备份'),
    },
});

const getBackupFile = createRoute({
    method: 'get',
    path: '/api/v1/backups/{id}/files/{name}',
    operationId: 'getBackupFile',
    tags: ['backups'],
    summary: '读取备份的一个文件',
    description:
        'name 是 manifest.json（清单），或者清单里列出的分段文件名。分段是每行一条记录的 JSON 文本。' +
        '恢复和下载都通过它在浏览器里完成。',
    middleware: [requireReauth] as const,
    request: { params: z.object({ id: BackupIdSchema, name: z.string().min(1).max(32) }) },
    responses: {
        200: {
            description: '文件内容。清单是一个 JSON 对象；分段是每行一个 JSON 对象的文本',
            content: { 'application/octet-stream': { schema: z.string().openapi({ format: 'binary' }) } },
        },
        401: unauthenticated,
        403: reauth,
        404: errorResponse('备份或文件不存在，或者此实例没有启用 R2'),
    },
});

const restoreOtp = createRoute({
    method: 'post',
    path: '/api/v1/backups/{id}/otp-restore',
    operationId: 'restoreOtpFromBackup',
    tags: ['backups'],
    summary: '从这份备份原样写回验证码器',
    description:
        '格式 3 起的备份带着验证码器的密文、两把公钥和恢复密钥槽。服务端原样写回，不解密；之后在 App 里用恢复密钥' +
        '或者还记得它的手机解锁。只在现在没有启用验证码器时可以（否则 409 otp_exists，要先在 App 里停用或重置）。' +
        '一次读一段：done 为假时把 next_chunk 作为 from_chunk 再请求一次。最后一步才写回验证码器本身，没做完之前 App 看不到它。',
    middleware: [requireReauth] as const,
    request: {
        params: z.object({ id: BackupIdSchema }),
        body: {
            content: {
                'application/json': {
                    schema: z
                        .object({ from_chunk: z.int().min(0).optional() })
                        .openapi('OtpRestoreRequest', { description: '第一次请求不带 from_chunk' }),
                },
            },
            required: true,
        },
    },
    responses: {
        200: {
            description: '进度',
            content: {
                'application/json': {
                    schema: z
                        .object({
                            done: z.boolean(),
                            next_chunk: z.int().optional(),
                            items: z.int().openapi({ description: '这份备份里验证码器的条数（账号和分组合计）' }),
                        })
                        .openapi('OtpRestoreProgress'),
                },
            },
        },
        400: errorResponse('参数不合法，或者备份里的验证码器损坏了'),
        401: unauthenticated,
        403: reauth,
        404: errorResponse('备份不存在、此实例没有启用 R2，或者这份备份里没有验证码器'),
        409: errorResponse(
            '验证码器正在使用（otp_exists），或者写回期间被启用过、换了一份备份、两次写回撞在一起（conflict），要从头再来',
        ),
        503: errorResponse('写保护中'),
    },
});

const deleteBackup = createRoute({
    method: 'delete',
    path: '/api/v1/backups/{id}',
    operationId: 'deleteBackup',
    tags: ['backups'],
    summary: '删除一份备份',
    middleware: [requireReauth] as const,
    request: { params: z.object({ id: BackupIdSchema }) },
    responses: {
        204: { description: '已删除' },
        401: unauthenticated,
        403: reauth,
        404: errorResponse('备份不存在，或者此实例没有启用 R2'),
        503: errorResponse('写保护中'),
    },
});

const deleteAllBackups = createRoute({
    method: 'delete',
    path: '/api/v1/backups',
    operationId: 'deleteAllBackups',
    tags: ['backups'],
    summary: '删除全部备份',
    middleware: [requireReauth] as const,
    responses: {
        200: {
            description: '删除了多少份',
            content: { 'application/json': { schema: z.object({ removed: z.int() }).openapi('BackupsRemoved') } },
        },
        401: unauthenticated,
        403: reauth,
        404: disabled,
        503: errorResponse('写保护中'),
    },
});

/** 定时任务调用自己时用的路径。不在接口契约里：它不是给客户端用的。 */
export const BACKUP_STEP_PATH = '/api/v1/internal/backup-step';
export const INTERNAL_TOKEN_HEADER = 'X-Internal-Token';

export function registerBackupRoutes(app: OpenAPIHono<AppEnv>): void {
    app.openapi(listBackups, async (c) => {
        const overview = await c.var.services.backups.overview();
        return c.json(
            {
                settings: overview.settings,
                backups: overview.backups.map(toBackupJson),
                total_bytes: overview.totalBytes,
                next_backup_at: overview.nextBackupAt,
            },
            200,
        );
    });

    app.openapi(startBackup, async (c) => {
        const backups = c.var.services.backups;
        const backup = await backups.startManual();
        // 先推进几段再说，不等定时任务：数据少的实例几秒钟就能做完。
        // 不阻塞响应；没有执行上下文时（测试里）留给下一次定时任务
        try {
            c.executionCtx.waitUntil(backups.tick().catch(() => undefined));
        } catch {
            // 没有执行上下文
        }
        return c.json(toBackupJson(backup), 200);
    });

    app.openapi(getBackupFile, async (c) => {
        const { id, name } = c.req.valid('param');
        const object = await c.var.services.backups.openFile(id, name);
        return new Response(object.body, {
            status: 200,
            headers: {
                'Content-Type': name.endsWith('.json') ? 'application/json' : 'application/x-ndjson',
                'Content-Length': String(object.size),
            },
        });
    });

    app.openapi(restoreOtp, async (c) => {
        const progress = await c.var.services.backups.restoreOtp(
            c.req.valid('param').id,
            c.req.valid('json').from_chunk ?? null,
        );
        return c.json(
            {
                done: progress.done,
                ...(progress.nextChunk !== null ? { next_chunk: progress.nextChunk } : {}),
                items: progress.items,
            },
            200,
        );
    });

    app.openapi(deleteBackup, async (c) => {
        await c.var.services.backups.remove(c.req.valid('param').id);
        return c.body(null, 204);
    });

    app.openapi(deleteAllBackups, async (c) => c.json({ removed: await c.var.services.backups.removeAll() }, 200));

    // 推进一段备份。只接受带着内部令牌的调用：令牌由 INSTANCE_SECRET 派生，外面的人算不出来
    app.post(BACKUP_STEP_PATH, async (c) => {
        const expected = await internalCallToken(c.env.INSTANCE_SECRET);
        const given = fromBase64Url(c.req.header(INTERNAL_TOKEN_HEADER) ?? '');
        if (!expected || !given || !(await timingSafeEqual(expected, given))) {
            // 和不存在的接口一样回答，外面看不出有这个接口
            throw new AppError(404, 'unknown_endpoint', 'No such endpoint');
        }
        return c.json(await c.var.services.backups.step(), 200);
    });
}
