// 普通区的接口：文件夹、笔记、回收站、搜索（docs/10-api.md 第 2.4 节）。
//
// 写接口是 MutationService 的薄封装，与同步推送走同一段代码。区别只在于结果的表达方式：
// 推送把每个变更的结果放在响应体里，这里把它翻译成 HTTP 状态码。
import { createRoute, type OpenAPIHono, z } from '@hono/zod-openapi';
import type { ContentfulStatusCode } from 'hono/utils/http-status';
import type { AppEnv } from '../env';
import { AppError, type ErrorCode } from '../errors';
import { requireReadBudget } from '../middleware/guards';
import { requireSession } from '../middleware/session';
import type { MutationResult } from '../services/mutation.service';
import {
    AttachmentIdsSchema,
    ContentVersionSchema,
    DocSchema,
    ExcerptSchema,
    FolderNameSchema,
    FolderSchema,
    FormatSchema,
    IdSchema,
    MarkdownSchema,
    MutationIdSchema,
    NoteSchema,
    SchemaVersionSchema,
    SortKeySchema,
    TitleSchema,
    toFolderJson,
    toNoteJson,
} from './entities';
import { errorResponse, TimestampSchema } from './schemas';

const SCOPE = 'normal' as const;

const json = <T extends z.ZodType>(schema: T) => ({ content: { 'application/json': { schema } }, required: true });
const ok = <T extends z.ZodType>(description: string, schema: T) => ({
    description,
    content: { 'application/json': { schema } },
});

const REJECTED_STATUS: Partial<Record<ErrorCode, ContentfulStatusCode>> = {
    invalid_request: 400,
    too_large: 413,
    conflict: 409,
    database_full: 507,
};

/**
 * 把一个变更的结果变成 HTTP 的语义：成功的原样返回，其余的抛出对应的错误。
 * conflict 的错误详情里带着服务端当前的元数据，客户端据此得知最新的版本。
 */
function settle(result: MutationResult): MutationResult {
    switch (result.status) {
        case 'ok':
        case 'adjusted':
            return result;
        case 'conflict':
            throw new AppError(409, 'conflict', 'The content was modified elsewhere', {
                note: result.note ? toNoteJson(result.note) : null,
            });
        case 'gone':
            throw new AppError(410, 'gone', 'This item no longer exists');
        case 'rejected': {
            const error = result.error ?? { code: 'invalid_request' as const, message: 'Invalid request' };
            throw new AppError(REJECTED_STATUS[error.code] ?? 400, error.code, error.message, error.details);
        }
    }
}

/** 删除、恢复这类操作没有要重试的内容，变更 id 由服务端生成。 */
const serverMutationId = (): string => crypto.randomUUID();

// ---------------------------------------------------------------- schema

const idParam = z.object({ id: IdSchema });

const FolderListSchema = z.object({ items: z.array(FolderSchema) }).openapi('FolderList');

const FolderResultSchema = z
    .object({
        folder: FolderSchema,
        adjusted: z.boolean().openapi({ description: '服务端改了某个字段（例如目标文件夹已删除，改放到根下）' }),
    })
    .openapi('FolderResult');

const FolderPutSchema = z
    .object({
        mutation_id: MutationIdSchema,
        name: FolderNameSchema.optional(),
        parent_id: IdSchema.nullable().optional(),
        sort_key: SortKeySchema.optional(),
    })
    .openapi('FolderPutRequest', { description: '新建时名称和排序键必填；更新时只改出现的字段' });

const NoteListSchema = z
    .object({
        items: z.array(NoteSchema),
        next_cursor: z.string().nullable().openapi({ description: '不透明的游标，原样传回。没有下一页时为 null' }),
    })
    .openapi('NoteList');

const NoteResultSchema = z.object({ note: NoteSchema, adjusted: z.boolean() }).openapi('NoteResult');

const NoteDetailSchema = z
    .object({ note: NoteSchema, doc: DocSchema, markdown: MarkdownSchema })
    .openapi('NoteDetail', { description: '元数据和正文' });

const contentFields = {
    format: FormatSchema,
    doc: DocSchema.optional(),
    markdown: MarkdownSchema,
    excerpt: ExcerptSchema.default(''),
    schema_version: SchemaVersionSchema,
    attachment_ids: AttachmentIdsSchema.optional(),
    updated_at: TimestampSchema.optional(),
};

const NoteCreateSchema = z
    .object({
        mutation_id: MutationIdSchema,
        id: IdSchema,
        folder_id: IdSchema.nullable().default(null),
        title: TitleSchema.default(''),
        pinned: z.boolean().default(false),
        ...contentFields,
    })
    .openapi('NoteCreateRequest');

const NotePatchSchema = z
    .object({
        mutation_id: MutationIdSchema,
        title: TitleSchema.optional(),
        folder_id: IdSchema.nullable().optional(),
        pinned: z.boolean().optional(),
        updated_at: TimestampSchema.optional(),
    })
    .openapi('NotePatchRequest', { description: '只改出现的字段' });

const NoteContentPutSchema = z
    .object({
        mutation_id: MutationIdSchema,
        base_content_version: ContentVersionSchema.openapi({ description: '客户端载入这篇笔记时的正文版本' }),
        ...contentFields,
    })
    .openapi('NoteContentPutRequest');

const NoteContentSavedSchema = z
    .object({ content_version: ContentVersionSchema, change_seq: z.int() })
    .openapi('NoteContentSaved');

const TrashSchema = z
    .object({
        folders: z.array(FolderSchema).openapi({ description: '只在第一页给出' }),
        notes: z.array(NoteSchema),
        next_cursor: z.string().nullable(),
    })
    .openapi('Trash');

const trashParam = z.object({ type: z.enum(['folder', 'note']), id: IdSchema });

const RestoredSchema = z
    .object({
        folder: FolderSchema.optional(),
        note: NoteSchema.optional(),
        adjusted: z.boolean().openapi({ description: '原来所在的文件夹已不可用，恢复到了根下' }),
    })
    .openapi('Restored', { description: '恢复的是文件夹时带 folder，是笔记时带 note' });

const PurgedSchema = z
    .object({
        has_more: z.boolean().openapi({ description: '文件夹里的内容太多，这次没有删完，需要再请求一次' }),
    })
    .openapi('Purged');

const pageQuery = {
    limit: z.coerce.number().int().min(1).max(200).default(50),
    cursor: z.string().min(1).max(512).optional(),
};

// ---------------------------------------------------------------- 路由定义

const common = {
    401: errorResponse('没有会话或会话已失效'),
};
const writeErrors = {
    ...common,
    400: errorResponse('参数不合法'),
    410: errorResponse('条目已经不存在'),
    503: errorResponse('写保护中'),
};

const listFolders = createRoute({
    method: 'get',
    path: '/api/v1/folders',
    operationId: 'listFolders',
    tags: ['folders'],
    summary: '整棵文件夹树',
    description: '不含回收站里的文件夹。',
    middleware: [requireSession] as const,
    responses: { 200: ok('全部文件夹', FolderListSchema), ...common },
});

const putFolder = createRoute({
    method: 'put',
    path: '/api/v1/folders/{id}',
    operationId: 'putFolder',
    tags: ['folders'],
    summary: '创建或更新文件夹',
    middleware: [requireSession] as const,
    request: { params: idParam, body: json(FolderPutSchema) },
    responses: {
        200: ok('文件夹当前的状态', FolderResultSchema),
        ...writeErrors,
        413: errorResponse('名称太长'),
        507: errorResponse('数据库容量已达上限'),
    },
});

const deleteFolder = createRoute({
    method: 'delete',
    path: '/api/v1/folders/{id}',
    operationId: 'deleteFolder',
    tags: ['folders'],
    summary: '把文件夹移入回收站',
    description: '里面的文件夹和笔记随之不可见，但不逐条修改；恢复文件夹时它们一起回来。',
    middleware: [requireSession] as const,
    request: { params: idParam },
    responses: { 200: ok('文件夹当前的状态', FolderResultSchema), ...writeErrors },
});

const listNotes = createRoute({
    method: 'get',
    path: '/api/v1/notes',
    operationId: 'listNotes',
    tags: ['notes'],
    summary: '列出笔记的元数据',
    description: '置顶的在前，再按编辑时间倒序。不含回收站里的笔记。',
    middleware: [requireSession] as const,
    request: {
        query: z.object({
            // 不用 union：生成器（swagger_parser）认不出 anyOf 的参数，整个接口不会生成（docs/10-api.md 第 4 节）
            folder_id: z
                .string()
                .regex(/^(root|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/)
                .optional()
                .openapi({ description: '文件夹 id；root 表示根下；不传表示全部笔记' }),
            ...pageQuery,
        }),
    },
    responses: {
        200: ok('一页笔记', NoteListSchema),
        ...common,
        400: errorResponse('参数不合法'),
        404: errorResponse('文件夹不存在'),
    },
});

const getNote = createRoute({
    method: 'get',
    path: '/api/v1/notes/{id}',
    operationId: 'getNote',
    tags: ['notes'],
    summary: '元数据和正文',
    middleware: [requireSession] as const,
    request: { params: idParam },
    responses: { 200: ok('笔记', NoteDetailSchema), ...common, 404: errorResponse('笔记不存在') },
});

const createNote = createRoute({
    method: 'post',
    path: '/api/v1/notes',
    operationId: 'createNote',
    tags: ['notes'],
    summary: '创建笔记',
    description: 'id 由客户端生成。同一个 id 再次提交时视为重试，返回已有的笔记。',
    middleware: [requireSession] as const,
    request: { body: json(NoteCreateSchema) },
    responses: {
        200: ok('笔记当前的元数据', NoteResultSchema),
        ...writeErrors,
        413: errorResponse('正文或标题太长'),
        507: errorResponse('数据库容量已达上限'),
    },
});

const patchNote = createRoute({
    method: 'patch',
    path: '/api/v1/notes/{id}',
    operationId: 'updateNote',
    tags: ['notes'],
    summary: '改标题、移动、置顶',
    middleware: [requireSession] as const,
    request: { params: idParam, body: json(NotePatchSchema) },
    responses: { 200: ok('笔记当前的元数据', NoteResultSchema), ...writeErrors, 413: errorResponse('标题太长') },
});

const putNoteContent = createRoute({
    method: 'put',
    path: '/api/v1/notes/{id}/content',
    operationId: 'putNoteContent',
    tags: ['notes'],
    summary: '保存正文',
    description:
        '乐观并发：base_content_version 必须等于当前版本，否则返回 409，错误详情里带着当前的元数据。' +
        '响应丢失后带着同一个 mutation_id 重试不算冲突。可以带一个不同的 format，表示类型转换。',
    middleware: [requireSession] as const,
    request: { params: idParam, body: json(NoteContentPutSchema) },
    responses: {
        200: ok('新的版本号', NoteContentSavedSchema),
        ...writeErrors,
        409: errorResponse('基准版本过期'),
        413: errorResponse('正文太长'),
        507: errorResponse('数据库容量已达上限'),
    },
});

const deleteNote = createRoute({
    method: 'delete',
    path: '/api/v1/notes/{id}',
    operationId: 'deleteNote',
    tags: ['notes'],
    summary: '把笔记移入回收站',
    middleware: [requireSession] as const,
    request: { params: idParam },
    responses: { 200: ok('笔记当前的元数据', NoteResultSchema), ...writeErrors },
});

const listTrash = createRoute({
    method: 'get',
    path: '/api/v1/trash',
    operationId: 'listTrash',
    tags: ['trash'],
    summary: '回收站',
    description: '直接被删除的文件夹和笔记，最近删除的在前。被删除的文件夹里面的内容不单独列出。',
    middleware: [requireSession] as const,
    request: { query: z.object(pageQuery) },
    responses: { 200: ok('回收站里的条目', TrashSchema), ...common, 400: errorResponse('参数不合法') },
});

const restoreTrash = createRoute({
    method: 'post',
    path: '/api/v1/trash/{type}/{id}/restore',
    operationId: 'restoreFromTrash',
    tags: ['trash'],
    summary: '恢复',
    description: '原来所在的文件夹已不可用时，恢复到根下。',
    middleware: [requireSession] as const,
    request: { params: trashParam },
    responses: { 200: ok('恢复后的状态', RestoredSchema), ...writeErrors },
});

const purgeTrash = createRoute({
    method: 'delete',
    path: '/api/v1/trash/{type}/{id}',
    operationId: 'purgeFromTrash',
    tags: ['trash'],
    summary: '彻底删除',
    description: '不可恢复。只能删除回收站里的条目。文件夹连同里面所有的内容一起删除，内容很多时要多请求几次。',
    middleware: [requireSession] as const,
    request: { params: trashParam },
    responses: { 200: ok('删除的进度', PurgedSchema), ...writeErrors, 409: errorResponse('条目不在回收站里') },
});

const search = createRoute({
    method: 'get',
    path: '/api/v1/search',
    operationId: 'searchNotes',
    tags: ['notes'],
    summary: '搜索标题和正文',
    description:
        '英文不区分大小写。回收站里的和私密笔记本里的搜不到。最近编辑的在前。每日请求预算或读取行预算用完后暂停到 UTC 零点。',
    middleware: [requireSession, requireReadBudget] as const,
    request: {
        query: z.object({
            q: z.string().trim().min(1).max(100).openapi({ description: '关键词，1–100 个字符' }),
            in: z.enum(['all', 'body']).default('all').openapi({
                description:
                    'all：标题和正文都搜。body：只搜正文，给本地缓存了全部标题的客户端用，它自己搜标题，服务端少扫一遍笔记表',
            }),
            ...pageQuery,
        }),
    },
    responses: {
        200: ok('一页结果', NoteListSchema),
        ...common,
        400: errorResponse('参数不合法'),
        503: errorResponse('今日的额度已用完（budget_exhausted），details.budget 说明是哪一项'),
    },
});

// ---------------------------------------------------------------- 处理函数

export function registerLibraryRoutes(app: OpenAPIHono<AppEnv>): void {
    app.openapi(listFolders, async (c) => {
        const folders = await c.var.services.library.listFolders(SCOPE);
        return c.json({ items: folders.map(toFolderJson) }, 200);
    });

    app.openapi(putFolder, async (c) => {
        const body = c.req.valid('json');
        const result = settle(
            await c.var.services.mutations.putFolder(SCOPE, {
                mutationId: body.mutation_id,
                id: c.req.valid('param').id,
                name: body.name,
                parentId: body.parent_id,
                sortKey: body.sort_key,
            }),
        );
        return c.json({ folder: toFolderJson(result.folder!), adjusted: result.status === 'adjusted' }, 200);
    });

    app.openapi(deleteFolder, async (c) => {
        const result = settle(
            await c.var.services.mutations.deleteFolder(SCOPE, {
                mutationId: serverMutationId(),
                id: c.req.valid('param').id,
            }),
        );
        return c.json({ folder: toFolderJson(result.folder!), adjusted: false }, 200);
    });

    app.openapi(listNotes, async (c) => {
        const query = c.req.valid('query');
        const page = await c.var.services.library.listNotes(SCOPE, query.folder_id, query.cursor, query.limit);
        return c.json({ items: page.items.map(toNoteJson), next_cursor: page.nextCursor }, 200);
    });

    app.openapi(getNote, async (c) => {
        const detail = await c.var.services.library.getNote(SCOPE, c.req.valid('param').id);
        return c.json({ note: toNoteJson(detail.note), doc: detail.doc, markdown: detail.markdown }, 200);
    });

    app.openapi(createNote, async (c) => {
        const body = c.req.valid('json');
        const result = settle(
            await c.var.services.mutations.createNote(SCOPE, {
                mutationId: body.mutation_id,
                id: body.id,
                folderId: body.folder_id,
                title: body.title,
                pinned: body.pinned,
                format: body.format,
                doc: body.doc ?? null,
                markdown: body.markdown,
                excerpt: body.excerpt,
                schemaVersion: body.schema_version,
                attachmentIds: body.attachment_ids,
                updatedAt: body.updated_at,
            }),
        );
        return c.json({ note: toNoteJson(result.note!), adjusted: result.status === 'adjusted' }, 200);
    });

    app.openapi(patchNote, async (c) => {
        const body = c.req.valid('json');
        const result = settle(
            await c.var.services.mutations.putNoteMeta(SCOPE, {
                mutationId: body.mutation_id,
                id: c.req.valid('param').id,
                title: body.title,
                folderId: body.folder_id,
                pinned: body.pinned,
                updatedAt: body.updated_at,
            }),
        );
        return c.json({ note: toNoteJson(result.note!), adjusted: result.status === 'adjusted' }, 200);
    });

    app.openapi(putNoteContent, async (c) => {
        const body = c.req.valid('json');
        const result = settle(
            await c.var.services.mutations.putNoteContent(SCOPE, {
                mutationId: body.mutation_id,
                id: c.req.valid('param').id,
                baseContentVersion: body.base_content_version,
                format: body.format,
                doc: body.doc ?? null,
                markdown: body.markdown,
                excerpt: body.excerpt,
                schemaVersion: body.schema_version,
                attachmentIds: body.attachment_ids,
                updatedAt: body.updated_at,
            }),
        );
        return c.json({ content_version: result.contentVersion!, change_seq: result.changeSeq! }, 200);
    });

    app.openapi(deleteNote, async (c) => {
        const result = settle(
            await c.var.services.mutations.deleteNote(SCOPE, {
                mutationId: serverMutationId(),
                id: c.req.valid('param').id,
            }),
        );
        return c.json({ note: toNoteJson(result.note!), adjusted: false }, 200);
    });

    app.openapi(listTrash, async (c) => {
        const query = c.req.valid('query');
        const trash = await c.var.services.library.listTrash(SCOPE, query.cursor, query.limit);
        return c.json(
            {
                folders: trash.folders.map(toFolderJson),
                notes: trash.notes.items.map(toNoteJson),
                next_cursor: trash.notes.nextCursor,
            },
            200,
        );
    });

    app.openapi(restoreTrash, async (c) => {
        const { type, id } = c.req.valid('param');
        const target = { mutationId: serverMutationId(), id };
        const { mutations } = c.var.services;
        const result = settle(
            type === 'folder'
                ? await mutations.restoreFolder(SCOPE, target)
                : await mutations.restoreNote(SCOPE, target),
        );
        return c.json(
            {
                ...(result.folder ? { folder: toFolderJson(result.folder) } : {}),
                ...(result.note ? { note: toNoteJson(result.note) } : {}),
                adjusted: result.status === 'adjusted',
            },
            200,
        );
    });

    app.openapi(purgeTrash, async (c) => {
        const { type, id } = c.req.valid('param');
        const { library, mutations } = c.var.services;
        await library.requireTrashed(SCOPE, type, id);
        const target = { mutationId: serverMutationId(), id };
        const result = settle(
            type === 'folder' ? await mutations.purgeFolder(SCOPE, target) : await mutations.purgeNote(SCOPE, target),
        );
        return c.json({ has_more: result.hasMore }, 200);
    });

    app.openapi(search, async (c) => {
        const query = c.req.valid('query');
        const page = await c.var.services.library.search(
            SCOPE,
            query.q,
            query.cursor,
            query.limit,
            query.in === 'body',
        );
        return c.json({ items: page.items.map(toNoteJson), next_cursor: page.nextCursor }, 200);
    });
}
