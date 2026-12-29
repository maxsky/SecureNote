// 同步接口（docs/09-sync-protocol.md，docs/10-api.md 第 2.8 节）。
import { createRoute, type OpenAPIHono, z } from '@hono/zod-openapi';
import type { Context } from 'hono';
import { SYNC } from '../config';
import type { AppEnv } from '../env';
import { requireRequestBudget } from '../middleware/guards';
import { requireSession } from '../middleware/session';
import type { Scope } from '../repositories/sync.repository';
import { MUTATION_TYPES } from '../services/sync.service';
import {
    AttachmentIdsSchema,
    AttachmentSchema,
    ContentEncSchema,
    ContentVersionSchema,
    DocSchema,
    ExcerptSchema,
    FolderNameSchema,
    FolderSchema,
    FormatSchema,
    IdSchema,
    MarkdownSchema,
    MetaEncSchema,
    MutationIdSchema,
    MutationResultSchema,
    NoteContentSchema,
    NoteSchema,
    SchemaVersionSchema,
    ScopeSchema,
    SortKeySchema,
    TitleSchema,
    toAttachmentJson,
    toFolderJson,
    toMutationResultJson,
    toNoteContentJson,
    toNoteJson,
    toVaultAttachmentJson,
    toVaultFolderJson,
    toVaultNoteContentJson,
    toVaultNoteJson,
    VaultAttachmentSchema,
    VaultFolderSchema,
    VaultNoteContentSchema,
    VaultNoteSchema,
    WrappedDekSchema,
} from './entities';
import { errorResponse, TimestampSchema } from './schemas';

const json = <T extends z.ZodType>(schema: T) => ({ content: { 'application/json': { schema } }, required: true });

/**
 * 私密流要求解锁态：读和写都是（docs/07-auth.md 第 7.5 节）。没有解锁态的会话连密文都拿不到。
 * 普通流不受私密笔记本的状态影响。
 */
async function openScope(c: Context<AppEnv>, scope: Scope): Promise<Scope> {
    if (scope === 'vault') await c.var.services.vault.requireUnlocked(c.var.session!);
    return scope;
}

// ---------------------------------------------------------------- schema

const HeadSchema = z
    .object({
        epoch: z
            .int()
            .openapi({ description: '纪元。数据库被恢复到过去的时间点之后会加 1，客户端发现它变了就全量重同步' }),
        normal: z.int().openapi({ description: '普通流当前的序号' }),
        vault: z.int().nullable().openapi({ description: '私密流当前的序号。未解锁时为 null' }),
    })
    .openapi('SyncHead');

const DeletedSchema = z
    .object({
        type: z.enum(['folder', 'note', 'attachment']),
        id: IdSchema,
    })
    .openapi('SyncDeleted', { description: '已被物理删除的条目' });

const ChangesSchema = z
    .object({
        epoch: z.int(),
        seq: z.int().openapi({ description: '这条流当前的序号' }),
        folders: z.array(FolderSchema),
        notes: z.array(NoteSchema).openapi({ description: '只有元数据，不含正文' }),
        attachments: z.array(AttachmentSchema).openapi({ description: '上传完成的附件。只有元数据，文件用到时才取' }),
        vault_folders: z.array(VaultFolderSchema).openapi({
            description: '私密流的文件夹。拉取普通流时这三个 vault_ 数组是空的；拉取私密流时上面三个是空的',
        }),
        vault_notes: z.array(VaultNoteSchema),
        vault_attachments: z.array(VaultAttachmentSchema),
        deleted: z
            .array(DeletedSchema)
            .openapi({ description: '进回收站的条目不在这里，它们带着 deleted_at 出现在上面的数组里' }),
        next_cursor: z.int().openapi({ description: '下一次拉取用的游标' }),
        has_more: z.boolean(),
    })
    .openapi('SyncChanges');

const ContentsRequestSchema = z
    .object({
        scope: ScopeSchema,
        ids: z.array(IdSchema).min(1).max(SYNC.maxContentIds),
    })
    .openapi('SyncContentsRequest');

const ContentsSchema = z
    .object({
        contents: z.array(NoteContentSchema),
        vault_contents: z.array(VaultNoteContentSchema).openapi({ description: '私密流的正文（密文）' }),
        remaining_ids: z
            .array(IdSchema)
            .openapi({ description: '这次没有返回的 id（响应按字节数分页），客户端继续请求' }),
        missing_ids: z.array(IdSchema).openapi({ description: '已经不存在的 id' }),
    })
    .openapi('SyncContents');

const MutationSchema = z
    .object({
        mutation_id: MutationIdSchema,
        type: z.enum(MUTATION_TYPES),
        id: IdSchema,
        name: FolderNameSchema.optional(),
        parent_id: IdSchema.nullable().optional(),
        sort_key: SortKeySchema.optional(),
        folder_id: IdSchema.nullable().optional(),
        title: TitleSchema.optional(),
        pinned: z.boolean().optional(),
        format: FormatSchema.optional(),
        doc: DocSchema.optional(),
        markdown: MarkdownSchema.optional(),
        excerpt: ExcerptSchema.optional(),
        meta_enc: MetaEncSchema.optional(),
        wrapped_dek: WrappedDekSchema.optional(),
        content_enc: ContentEncSchema.optional(),
        secure: z
            .boolean()
            .optional()
            .openapi({
                description:
                    '只用于 note.purge：安全清除。只被这篇笔记引用的附件立刻删除，文件也立刻从存储桶里删掉。' +
                    '把笔记移入私密笔记本之后清除原来的明文时用',
            }),
        schema_version: SchemaVersionSchema.optional(),
        base_content_version: ContentVersionSchema.optional(),
        attachment_ids: AttachmentIdsSchema.optional(),
        created_at: TimestampSchema.optional(),
        updated_at: TimestampSchema.optional(),
    })
    .openapi('Mutation', {
        description:
            '一个变更。所有类型共用这个扁平的结构，用到哪些字段取决于 type：' +
            'folder.put 用 name、parent_id、sort_key；note.create 用 folder_id、title、pinned 和正文的各个字段；' +
            'note.put_meta 用 title、folder_id、pinned；note.put_content 用 base_content_version 和正文的各个字段；' +
            '其余类型只需要 id。更新时没有出现的字段保持原样。' +
            '私密流里没有明文：名称和标题换成 meta_enc，正文换成 content_enc，新建时带上 wrapped_dek；' +
            '带了 name、title、doc、markdown、excerpt 的变更会被拒绝',
    });

const PushRequestSchema = z
    .object({
        scope: ScopeSchema,
        mutations: z.array(MutationSchema).min(1).max(SYNC.maxMutationsPerPush),
    })
    .openapi('SyncPushRequest');

const PushSchema = z.object({ results: z.array(MutationResultSchema) }).openapi('SyncPush');

// ---------------------------------------------------------------- 路由

const head = createRoute({
    method: 'get',
    path: '/api/v1/sync/head',
    operationId: 'getSyncHead',
    tags: ['sync'],
    summary: '各流的当前序号',
    description: '用来判断有没有新变更。只读两行，可以频繁调用。每日请求预算用完后暂停到 UTC 零点。',
    middleware: [requireSession, requireRequestBudget] as const,
    responses: {
        200: { description: '当前序号', content: { 'application/json': { schema: HeadSchema } } },
        401: errorResponse('没有会话或会话已失效'),
        503: errorResponse('今日的请求额度已用完（budget_exhausted）'),
    },
});

const changes = createRoute({
    method: 'get',
    path: '/api/v1/sync/changes',
    operationId: 'getSyncChanges',
    tags: ['sync'],
    summary: '增量拉取元数据',
    description: '返回序号大于游标的所有行，按序号升序。一页大约 limit 行，但不会把同一个序号的行拆到两页。',
    middleware: [requireSession] as const,
    request: {
        query: z.object({
            scope: ScopeSchema,
            cursor: z.coerce
                .number()
                .int()
                .min(0)
                .openapi({
                    description: '上一次拉取得到的 next_cursor；首次同步用 0',
                    // z.coerce 把 null 转成 0，生成器据此把它当成可空、可选；这里写明是必填的非负整数，和校验一致
                    type: 'integer',
                    minimum: 0,
                    param: { required: true },
                }),
            limit: z.coerce.number().int().min(1).max(SYNC.changesPageSize).default(SYNC.changesPageSize),
        }),
    },
    responses: {
        200: { description: '一页变更', content: { 'application/json': { schema: ChangesSchema } } },
        400: errorResponse('参数不合法'),
        401: errorResponse('没有会话或会话已失效'),
        410: errorResponse('游标已失效，需要全量重同步'),
        423: errorResponse('私密笔记本未解锁'),
    },
});

const contents = createRoute({
    method: 'post',
    path: '/api/v1/sync/contents',
    operationId: 'getSyncContents',
    tags: ['sync'],
    summary: '批量取正文',
    middleware: [requireSession] as const,
    request: { body: json(ContentsRequestSchema) },
    responses: {
        200: { description: '正文', content: { 'application/json': { schema: ContentsSchema } } },
        400: errorResponse('参数不合法'),
        401: errorResponse('没有会话或会话已失效'),
        423: errorResponse('私密笔记本未解锁'),
    },
});

const push = createRoute({
    method: 'post',
    path: '/api/v1/sync/push',
    operationId: 'pushSyncMutations',
    tags: ['sync'],
    summary: '批量推送变更',
    description: '逐个执行、逐个返回结果，一个失败不影响其它。同一条数据的变更要串行推送。',
    middleware: [requireSession] as const,
    request: { body: json(PushRequestSchema) },
    responses: {
        200: { description: '每个变更的结果，顺序与请求一致', content: { 'application/json': { schema: PushSchema } } },
        400: errorResponse('参数不合法'),
        401: errorResponse('没有会话或会话已失效'),
        423: errorResponse('私密笔记本未解锁'),
        503: errorResponse('写保护中'),
    },
});

export function registerSyncRoutes(app: OpenAPIHono<AppEnv>): void {
    app.openapi(head, async (c) => {
        // 解锁着的会话来探测，也算一次有私密笔记本的请求：顺延一下解锁态
        const unlocked = await c.var.services.vault.touch(c.var.session!);
        return c.json(await c.var.services.sync.head(unlocked), 200);
    });

    app.openapi(changes, async (c) => {
        const query = c.req.valid('query');
        const scope = await openScope(c, query.scope);
        const page = await c.var.services.sync.changes(scope, query.cursor, query.limit);
        const vault = scope === 'vault';
        return c.json(
            {
                epoch: page.epoch,
                seq: page.seq,
                folders: vault ? [] : page.folders.map(toFolderJson),
                notes: vault ? [] : page.notes.map(toNoteJson),
                attachments: vault ? [] : page.attachments.map(toAttachmentJson),
                vault_folders: vault ? page.folders.map(toVaultFolderJson) : [],
                vault_notes: vault ? page.notes.map(toVaultNoteJson) : [],
                vault_attachments: vault ? page.attachments.map(toVaultAttachmentJson) : [],
                deleted: page.deleted.map((row) => ({
                    type: row.entity_type as 'folder' | 'note' | 'attachment',
                    id: row.id,
                })),
                next_cursor: page.next_cursor,
                has_more: page.has_more,
            },
            200,
        );
    });

    app.openapi(contents, async (c) => {
        const body = c.req.valid('json');
        const scope = await openScope(c, body.scope);
        const page = await c.var.services.sync.contents(scope, body.ids);
        const vault = scope === 'vault';
        return c.json(
            {
                contents: vault ? [] : page.contents.map(toNoteContentJson),
                vault_contents: vault ? page.contents.map(toVaultNoteContentJson) : [],
                remaining_ids: page.remaining_ids,
                missing_ids: page.missing_ids,
            },
            200,
        );
    });

    app.openapi(push, async (c) => {
        const body = c.req.valid('json');
        const scope = await openScope(c, body.scope);
        const results = await c.var.services.sync.push(scope, body.mutations);
        return c.json({ results: results.map((r) => toMutationResultJson(scope, r.mutationId, r.result)) }, 200);
    });
}
