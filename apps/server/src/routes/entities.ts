// 文件夹、笔记、变更结果在接口里的形态，同步接口和普通区的接口共用。
//
// 普通区和私密笔记本的条目各有一套形态（一边是 title、doc，另一边是 meta_enc、content_enc），
// 不做成「二选一」的联合类型：同步接口里它们放在各自的数组里（folders / vault_folders ……），
// 这样每个数组里的结构是确定的，App 的代码生成器也好处理（docs/10-api.md 第 2.5、4 节）。
import { z } from '@hono/zod-openapi';
import { ATTACHMENTS, VAULT } from '../config';
import type { AttachmentRow } from '../repositories/attachment.repository';
import type { FolderRow } from '../repositories/folder.repository';
import type { NoteContentRow, NoteRow } from '../repositories/note.repository';
import type { MutationResult } from '../services/mutation.service';
import type { Scope } from '../repositories/sync.repository';
import { Base64UrlSchema, ErrorCodeSchema, TimestampSchema } from './schemas';

/** 主键由客户端生成，UUID 的标准写法（小写，带连字符）。 */
export const IdSchema = z
    .string()
    .regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/)
    .openapi({ description: '客户端生成的 UUID（建议 v7），小写', example: '0192f3a4-5b6c-7d8e-9f01-23456789abcd' });

/** 变更 id：客户端为每次写操作生成，重试时保持不变，服务端靠它识别重复的请求。 */
export const MutationIdSchema = z
    .string()
    .min(8)
    .max(64)
    .regex(/^[A-Za-z0-9_-]+$/)
    .openapi({ description: '客户端为每次写操作生成的 id，重试时保持不变' });

export const ScopeSchema = z.enum(['normal', 'vault']).openapi('SyncScope', {
    description: 'normal 是普通区，vault 是私密笔记本。两条流的序号互相独立',
});

/** 同级排序用的键，按字符串比较。由客户端生成（分数索引）。 */
export const SortKeySchema = z.string().min(1).max(64);

// 下面几个字符串的长度上限只是为了挡住明显不合理的请求；
// 准确的上限（按 UTF-8 字节或按 Unicode 字符）在服务层检查，超出时给出明确的错误
export const FolderNameSchema = z.string().max(1000);
export const TitleSchema = z.string().max(2500);
export const ExcerptSchema = z.string().max(1000);
export const FormatSchema = z.string().min(1).max(32).openapi({
    description: '笔记类型：rich（富文本）或 markdown。客户端遇到不认识的值时把笔记显示为只读',
});
export const DocSchema = z.string().nullable().openapi({
    description: '富文本笔记的 Tiptap JSON（字符串形式）。Markdown 笔记为 null',
});
export const MarkdownSchema = z.string().openapi({
    description: '富文本笔记是派生的 Markdown；Markdown 笔记是源码本身',
});
export const SchemaVersionSchema = z.int().min(0).max(1_000_000).openapi({
    description: '编辑器 schema 版本。Markdown 笔记固定为 0',
});
export const ContentVersionSchema = z.int().min(0).openapi({ description: '正文每保存一次加 1' });
export const AttachmentIdsSchema = z
    .array(IdSchema)
    .max(ATTACHMENTS.maxRefsPerNote)
    .openapi({
        description:
            '这篇正文引用的附件，由客户端从正文里提取。服务端据此维护引用关系，不解析正文。' +
            '不带这个字段时引用关系保持原样；不认识的、还没上传完的 id 被忽略',
    });

export const FolderSchema = z
    .object({
        id: IdSchema,
        parent_id: IdSchema.nullable().openapi({ description: '所在的文件夹。null 表示在根下' }),
        name: z.string(),
        sort_key: z.string(),
        created_at: TimestampSchema,
        updated_at: TimestampSchema,
        deleted_at: TimestampSchema.nullable().openapi({ description: '非空表示在回收站' }),
        change_seq: z.int(),
    })
    .openapi('Folder');

export const NoteSchema = z
    .object({
        id: IdSchema,
        folder_id: IdSchema.nullable().openapi({ description: '所在的文件夹。null 表示在根下' }),
        title: z.string(),
        excerpt: z.string().openapi({ description: '列表里显示的摘要，由客户端生成' }),
        format: FormatSchema,
        pinned: z.boolean(),
        schema_version: SchemaVersionSchema,
        content_version: ContentVersionSchema,
        content_size: z.int().openapi({ description: '正文的字节数' }),
        created_at: TimestampSchema,
        updated_at: TimestampSchema.openapi({ description: '客户端的编辑时间，只用于显示和排序' }),
        deleted_at: TimestampSchema.nullable().openapi({ description: '非空表示在回收站' }),
        change_seq: z.int(),
    })
    .openapi('Note', { description: '笔记的元数据，不含正文' });

export const NoteContentSchema = z
    .object({
        id: IdSchema,
        format: FormatSchema,
        schema_version: SchemaVersionSchema,
        content_version: ContentVersionSchema,
        doc: DocSchema,
        markdown: MarkdownSchema,
    })
    .openapi('NoteContent');

// ---------------------------------------------------------------- 私密笔记本里的条目

// 这几个上限只是为了挡住明显不合理的请求；是不是合法的信封、是不是超长，在服务层检查并给出明确的错误
export const MetaEncSchema = Base64UrlSchema.max(VAULT.noteMetaEncChars * 2).openapi({
    description: '元数据的密文信封：文件夹的名称，或者笔记的标题和摘要。只有客户端能解开',
});
export const WrappedDekSchema = Base64UrlSchema.max(VAULT.wrappedKeyChars * 2).openapi({
    description: '这个条目自己的密钥，被 Vault Key 加密过（密文信封，种类 2）',
});
export const ContentEncSchema = Base64UrlSchema.openapi({
    description: '整篇正文的密文信封。附加认证数据里的修订号是保存成功之后的 content_version',
});

export const VaultFolderSchema = z
    .object({
        id: IdSchema,
        parent_id: IdSchema.nullable(),
        meta_enc: MetaEncSchema,
        wrapped_dek: WrappedDekSchema,
        sort_key: z.string(),
        created_at: TimestampSchema,
        updated_at: TimestampSchema,
        deleted_at: TimestampSchema.nullable(),
        change_seq: z.int(),
    })
    .openapi('VaultFolder', { description: '私密笔记本里的文件夹。树形结构是明文，名称是密文' });

export const VaultNoteSchema = z
    .object({
        id: IdSchema,
        folder_id: IdSchema.nullable(),
        meta_enc: MetaEncSchema,
        wrapped_dek: WrappedDekSchema,
        format: FormatSchema,
        pinned: z.boolean(),
        schema_version: SchemaVersionSchema,
        content_version: ContentVersionSchema,
        content_size: z.int().openapi({ description: '正文密文的字符数' }),
        created_at: TimestampSchema,
        updated_at: TimestampSchema,
        deleted_at: TimestampSchema.nullable(),
        change_seq: z.int(),
    })
    .openapi('VaultNote', { description: '私密笔记的元数据。标题和摘要在 meta_enc 里' });

export const VaultNoteContentSchema = z
    .object({
        id: IdSchema,
        format: FormatSchema,
        schema_version: SchemaVersionSchema,
        content_version: ContentVersionSchema,
        content_enc: ContentEncSchema,
    })
    .openapi('VaultNoteContent');

export const VaultAttachmentSchema = z
    .object({
        id: IdSchema,
        status: z.enum(['pending', 'committed']),
        size: z.int().openapi({ description: '密文的字节数' }),
        meta_enc: MetaEncSchema.openapi({ description: '文件名、类型、尺寸、时长的密文信封' }),
        wrapped_dek: WrappedDekSchema,
        nonce_prefix: Base64UrlSchema.openapi({ description: '分块加密的 nonce 前缀，19 字节' }),
        sha256: z.string().nullable().openapi({ description: '密文的 SHA-256，Base64URL' }),
        has_thumb: z.boolean(),
        created_at: TimestampSchema,
        change_seq: z.int(),
    })
    .openapi('VaultAttachment', {
        description: '私密附件的元数据。文件本身用 GET /files/{id} 读取，得到的是分块密文',
    });

export const AttachmentKindSchema = z.enum(['image', 'video', 'audio', 'file']).openapi('AttachmentKind', {
    description: '附件的种类。image、video、audio 在笔记里直接显示或播放，file 显示成一个可以下载的卡片',
});

export const AttachmentSchema = z
    .object({
        id: IdSchema,
        kind: AttachmentKindSchema,
        status: z.enum(['pending', 'committed']).openapi({ description: 'pending：上传还没完成。committed：可以使用' }),
        size: z.int().openapi({ description: '文件的字节数' }),
        name: z.string(),
        mime: z.string(),
        width: z.int().nullable(),
        height: z.int().nullable(),
        duration_ms: z.int().nullable(),
        sha256: z.string().nullable().openapi({ description: '文件内容的 SHA-256，Base64URL。客户端上传时提供' }),
        has_thumb: z.boolean(),
        created_at: TimestampSchema,
        change_seq: z.int(),
    })
    .openapi('Attachment', { description: '附件的元数据。文件本身用 GET /files/{id} 读取' });

export const MutationStatusSchema = z
    .enum(['ok', 'adjusted', 'conflict', 'gone', 'rejected'])
    .openapi('MutationStatus', {
        description:
            'ok：已应用。adjusted：已应用，但服务端改了某个字段（例如目标文件夹已删除，改放到根下）。' +
            'conflict：正文的基准版本过期。gone：目标已被物理删除。rejected：不合法，见 error',
    });

export const MutationErrorSchema = z
    .object({
        code: ErrorCodeSchema,
        message: z.string().openapi({ description: '只用于调试，不直接显示给用户' }),
        details: z.record(z.string(), z.unknown()).optional(),
    })
    .openapi('MutationError');

export const MutationResultSchema = z
    .object({
        mutation_id: MutationIdSchema,
        status: MutationStatusSchema,
        change_seq: z.int().nullable().openapi({ description: '这次写入的同步序号' }),
        content_version: ContentVersionSchema.nullable(),
        // 下面几项没有时不出现，而不是给 null：「可为空的对象」在 OpenAPI 里没有各种生成器都认的写法
        folder: FolderSchema.optional(),
        note: NoteSchema.optional(),
        vault_folder: VaultFolderSchema.optional(),
        vault_note: VaultNoteSchema.optional(),
        error: MutationErrorSchema.optional(),
        has_more: z.boolean().openapi({ description: '物理删除文件夹时：这次没有删完，需要用同一个变更再发一次' }),
    })
    .openapi('MutationResult', {
        description:
            'folder：文件夹变更时，服务端当前的状态。note：笔记变更时，服务端当前的元数据，冲突时据此得知最新版本。' +
            '私密流的变更用 vault_folder 和 vault_note。error：被拒绝的原因。这几项没有时不出现',
    });

// ---------------------------------------------------------------- 转换

export const toFolderJson = (row: FolderRow) => ({
    id: row.id,
    parent_id: row.parent_id,
    name: row.name ?? '',
    sort_key: row.sort_key,
    created_at: row.created_at,
    updated_at: row.updated_at,
    deleted_at: row.deleted_at,
    change_seq: row.change_seq,
});

export const toNoteJson = (row: NoteRow) => ({
    id: row.id,
    folder_id: row.folder_id,
    title: row.title ?? '',
    excerpt: row.excerpt ?? '',
    format: row.format,
    pinned: row.pinned === 1,
    schema_version: row.schema_version,
    content_version: row.content_version,
    content_size: row.content_size,
    created_at: row.created_at,
    updated_at: row.updated_at,
    deleted_at: row.deleted_at,
    change_seq: row.change_seq,
});

export const toVaultFolderJson = (row: FolderRow) => ({
    id: row.id,
    parent_id: row.parent_id,
    meta_enc: row.meta_enc ?? '',
    wrapped_dek: row.wrapped_dek ?? '',
    sort_key: row.sort_key,
    created_at: row.created_at,
    updated_at: row.updated_at,
    deleted_at: row.deleted_at,
    change_seq: row.change_seq,
});

export const toVaultNoteJson = (row: NoteRow) => ({
    id: row.id,
    folder_id: row.folder_id,
    meta_enc: row.meta_enc ?? '',
    wrapped_dek: row.wrapped_dek ?? '',
    format: row.format,
    pinned: row.pinned === 1,
    schema_version: row.schema_version,
    content_version: row.content_version,
    content_size: row.content_size,
    created_at: row.created_at,
    updated_at: row.updated_at,
    deleted_at: row.deleted_at,
    change_seq: row.change_seq,
});

export const toVaultNoteContentJson = (
    row: Pick<NoteContentRow, 'id' | 'format' | 'schema_version' | 'content_version' | 'content_enc'>,
) => ({
    id: row.id,
    format: row.format,
    schema_version: row.schema_version,
    content_version: row.content_version,
    content_enc: row.content_enc ?? '',
});

export const toVaultAttachmentJson = (row: AttachmentRow) => ({
    id: row.id,
    status: (row.status === 'committed' ? 'committed' : 'pending') as 'pending' | 'committed',
    size: row.size,
    meta_enc: row.meta_enc ?? '',
    wrapped_dek: row.wrapped_dek ?? '',
    nonce_prefix: row.nonce_prefix ?? '',
    sha256: row.sha256,
    has_thumb: row.thumb_r2_key !== null,
    created_at: row.created_at,
    change_seq: row.change_seq,
});

const ATTACHMENT_KINDS: readonly string[] = ['image', 'video', 'audio', 'file'];

export const toAttachmentJson = (row: AttachmentRow) => ({
    id: row.id,
    // 不认识的种类（更新的版本写入的）按普通文件处理
    kind: (ATTACHMENT_KINDS.includes(row.kind) ? row.kind : 'file') as 'image' | 'video' | 'audio' | 'file',
    status: (row.status === 'committed' ? 'committed' : 'pending') as 'pending' | 'committed',
    size: row.size,
    name: row.name ?? '',
    mime: row.mime ?? 'application/octet-stream',
    width: row.width,
    height: row.height,
    duration_ms: row.duration_ms,
    sha256: row.sha256,
    has_thumb: row.thumb_r2_key !== null,
    created_at: row.created_at,
    change_seq: row.change_seq,
});

export const toNoteContentJson = (
    row: Pick<NoteContentRow, 'id' | 'format' | 'schema_version' | 'content_version' | 'doc' | 'markdown'>,
) => ({
    id: row.id,
    format: row.format,
    schema_version: row.schema_version,
    content_version: row.content_version,
    doc: row.doc,
    markdown: row.markdown ?? '',
});

export const toMutationResultJson = (scope: Scope, mutationId: string, result: MutationResult) => ({
    mutation_id: mutationId,
    status: result.status,
    change_seq: result.changeSeq,
    content_version: result.contentVersion,
    ...(result.folder
        ? scope === 'vault'
            ? { vault_folder: toVaultFolderJson(result.folder) }
            : { folder: toFolderJson(result.folder) }
        : {}),
    ...(result.note
        ? scope === 'vault'
            ? { vault_note: toVaultNoteJson(result.note) }
            : { note: toNoteJson(result.note) }
        : {}),
    ...(result.error ? { error: result.error } : {}),
    has_more: result.hasMore,
});
