// 同步协议的读取与推送（docs/09-sync-protocol.md 第 4、5 节）。
import { SYNC } from '../config';
import { AppError } from '../errors';
import type { Database } from '../infra/database';
import type { AttachmentRepository, AttachmentRow } from '../repositories/attachment.repository';
import type { FolderRepository, FolderRow } from '../repositories/folder.repository';
import type { NoteContentRow, NoteRepository, NoteRow } from '../repositories/note.repository';
import type { Scope, SyncRepository } from '../repositories/sync.repository';
import type { TombstoneRepository, TombstoneRow } from '../repositories/tombstone.repository';
import type { MutationResult, MutationService } from './mutation.service';

export const MUTATION_TYPES = [
    'folder.put',
    'folder.delete',
    'folder.restore',
    'folder.purge',
    'note.create',
    'note.put_meta',
    'note.put_content',
    'note.delete',
    'note.restore',
    'note.purge',
] as const;

export type MutationType = (typeof MUTATION_TYPES)[number];

/**
 * 推送里的一个变更。所有类型共用一个扁平的结构，用到哪些字段取决于 type。
 * 不做成「每种类型一个结构」的联合类型，是为了让 App 的代码生成器好处理（docs/10-api.md 第 4 节）。
 */
export interface WireMutation {
    mutation_id: string;
    type: MutationType;
    id: string;
    name?: string;
    parent_id?: string | null;
    sort_key?: string;
    folder_id?: string | null;
    title?: string;
    pinned?: boolean;
    format?: string;
    doc?: string | null;
    markdown?: string;
    excerpt?: string;
    /** 私密流：名称（或标题和摘要）的密文、条目的密钥、正文的密文 */
    meta_enc?: string;
    wrapped_dek?: string;
    content_enc?: string;
    /** note.purge：安全清除 */
    secure?: boolean;
    schema_version?: number;
    base_content_version?: number;
    attachment_ids?: string[];
    created_at?: number;
    updated_at?: number;
}

export interface ChangesPage {
    epoch: number;
    /** 这条流当前的序号 */
    seq: number;
    folders: FolderRow[];
    notes: NoteRow[];
    attachments: AttachmentRow[];
    deleted: TombstoneRow[];
    next_cursor: number;
    has_more: boolean;
}

export interface ContentsPage {
    contents: NoteContentRow[];
    /** 这次没有返回的 id，客户端继续请求 */
    remaining_ids: string[];
    /** 已经不存在的 id */
    missing_ids: string[];
}

const missingField = (field: string): MutationResult => ({
    status: 'rejected',
    changeSeq: null,
    contentVersion: null,
    folder: null,
    note: null,
    error: { code: 'invalid_request', message: `This mutation needs the field ${field}` },
    hasMore: false,
});

export class SyncService {
    constructor(
        private readonly db: Database,
        private readonly sync: SyncRepository,
        private readonly folders: FolderRepository,
        private readonly notes: NoteRepository,
        private readonly tombstones: TombstoneRepository,
        private readonly attachments: AttachmentRepository,
        private readonly mutations: MutationService,
    ) {}

    /** 各流的当前序号，用来判断有没有新变更。私密流在未解锁时为 null：上了锁，连「有没有变化」也不说。 */
    async head(vaultUnlocked: boolean): Promise<{ epoch: number; normal: number; vault: number | null }> {
        const head = await this.sync.head();
        return { epoch: head.epoch, normal: head.normal, vault: vaultUnlocked ? head.vault : null };
    }

    /**
     * 增量拉取：序号大于游标的所有行，按序号升序，一页大约 limit 行，但不会把同一个序号拆到两页。
     *
     * 做法：四张表各取「limit + 一个序号最多的行数」行，在内存里合并后找出第 limit 行的序号作为截止点，
     * 只返回序号不超过截止点的行。多取的那一段保证了截止点及之前的行在每张表里都已经取全。
     */
    async changes(scope: Scope, cursor: number, limit: number): Promise<ChangesPage> {
        const fetchSize = limit + SYNC.maxRowsPerSeq;
        const [headResult, folderResult, noteResult, tombstoneResult, attachmentResult] = await this.db.batch([
            this.sync.headStatement(),
            this.folders.listSinceStatement(scope, cursor, fetchSize),
            this.notes.listSinceStatement(scope, cursor, fetchSize),
            this.tombstones.listSinceStatement(scope, cursor, fetchSize),
            this.attachments.listSinceStatement(scope, cursor, fetchSize),
        ]);
        const head = this.sync.headFrom(headResult);
        const seq = scope === 'normal' ? head.normal : head.vault;
        const minValid = scope === 'normal' ? head.min_valid_normal : head.min_valid_vault;

        // 游标太旧：它之后被物理删除的条目，墓碑可能已经回收了，客户端无从得知。
        // 游标比服务端的序号还大：数据库被恢复到过去的某个时间点。两种情况都要全量重同步。
        // 游标 0 例外，它始终可用：0 表示「我什么都没有」，没有需要靠墓碑删掉的东西，全量重同步就是从它开始的
        if ((cursor !== 0 && cursor < minValid) || cursor > seq) {
            throw new AppError(410, 'cursor_expired', 'The sync cursor has expired; a full resync is required', {
                epoch: head.epoch,
                seq,
            });
        }

        const folders = (folderResult?.results ?? []) as unknown as FolderRow[];
        const notes = (noteResult?.results ?? []) as unknown as NoteRow[];
        const deleted = (tombstoneResult?.results ?? []) as unknown as TombstoneRow[];
        const attachments = (attachmentResult?.results ?? []) as unknown as AttachmentRow[];

        const seqs = [...folders, ...notes, ...deleted, ...attachments]
            .map((row) => row.change_seq)
            .sort((a, b) => a - b);
        const truncated = [folders, notes, deleted, attachments].some((rows) => rows.length === fetchSize);
        if (seqs.length <= limit && !truncated) {
            // 全部取完了。游标直接推进到这条流当前的序号（与上面的查询在同一个快照里读到的）
            return { epoch: head.epoch, seq, folders, notes, attachments, deleted, next_cursor: seq, has_more: false };
        }

        const cutoff = seqs[Math.min(limit, seqs.length) - 1]!;
        const upTo = <T extends { change_seq: number }>(rows: T[]): T[] =>
            rows.filter((row) => row.change_seq <= cutoff);
        return {
            epoch: head.epoch,
            seq,
            folders: upTo(folders),
            notes: upTo(notes),
            attachments: upTo(attachments),
            deleted: upTo(deleted),
            next_cursor: cutoff,
            has_more: true,
        };
    }

    /**
     * 批量取正文。按字节数分页：累计超过约 1 MB 就停下，没返回的 id 放在 remaining_ids 里。
     * 先只查大小，决定这一页放哪几篇，再取这几篇的正文，避免把用不上的大字段读出来。
     */
    async contents(scope: Scope, ids: string[]): Promise<ContentsPage> {
        const unique = [...new Set(ids)];
        if (unique.length === 0) return { contents: [], remaining_ids: [], missing_ids: [] };
        const sizes = new Map((await this.notes.sizes(scope, unique)).map((row) => [row.id, row.content_size]));

        const chosen: string[] = [];
        const remaining: string[] = [];
        let total = 0;
        for (const id of unique) {
            const size = sizes.get(id);
            if (size === undefined) continue;
            // 至少返回一篇，哪怕它自己就超过了一页的大小
            if (chosen.length > 0 && total + size > SYNC.contentsPageBytes) {
                remaining.push(id);
            } else {
                chosen.push(id);
                total += size;
            }
        }

        const rows = chosen.length > 0 ? await this.notes.contents(scope, chosen) : [];
        const byId = new Map(rows.map((row) => [row.id, row]));
        return {
            // 按请求里的顺序返回
            contents: chosen.flatMap((id) => byId.get(id) ?? []),
            remaining_ids: remaining,
            missing_ids: unique.filter((id) => !sizes.has(id)),
        };
    }

    /** 批量推送：逐个执行、逐个返回结果，一个失败不影响其它。 */
    async push(scope: Scope, mutations: WireMutation[]): Promise<{ mutationId: string; result: MutationResult }[]> {
        const out: { mutationId: string; result: MutationResult }[] = [];
        for (const mutation of mutations) {
            out.push({ mutationId: mutation.mutation_id, result: await this.apply(scope, mutation) });
        }
        return out;
    }

    /** 按类型把一个变更交给对应的写入方法。必需的字段缺失时拒绝这一个变更，不影响同一批里的其它变更。 */
    private apply(scope: Scope, m: WireMutation): Promise<MutationResult> {
        const target = { mutationId: m.mutation_id, id: m.id };
        switch (m.type) {
            case 'folder.put':
                return this.mutations.putFolder(scope, {
                    ...target,
                    name: m.name,
                    metaEnc: m.meta_enc,
                    wrappedDek: m.wrapped_dek,
                    parentId: m.parent_id,
                    sortKey: m.sort_key,
                    createdAt: m.created_at,
                    updatedAt: m.updated_at,
                });
            case 'folder.delete':
                return this.mutations.deleteFolder(scope, target);
            case 'folder.restore':
                return this.mutations.restoreFolder(scope, target);
            case 'folder.purge':
                return this.mutations.purgeFolder(scope, target);
            case 'note.create': {
                const missing = missingContentField(scope, m);
                if (missing) return Promise.resolve(missingField(missing));
                return this.mutations.createNote(scope, {
                    ...target,
                    folderId: m.folder_id ?? null,
                    title: m.title,
                    wrappedDek: m.wrapped_dek,
                    pinned: m.pinned ?? false,
                    format: m.format!,
                    doc: m.doc,
                    markdown: m.markdown,
                    excerpt: m.excerpt,
                    contentEnc: m.content_enc,
                    metaEnc: m.meta_enc,
                    schemaVersion: m.schema_version!,
                    attachmentIds: m.attachment_ids,
                    createdAt: m.created_at,
                    updatedAt: m.updated_at,
                });
            }
            case 'note.put_meta':
                return this.mutations.putNoteMeta(scope, {
                    ...target,
                    title: m.title,
                    metaEnc: m.meta_enc,
                    wrappedDek: m.wrapped_dek,
                    folderId: m.folder_id,
                    pinned: m.pinned,
                    updatedAt: m.updated_at,
                });
            case 'note.put_content': {
                if (m.base_content_version === undefined) return Promise.resolve(missingField('base_content_version'));
                const missing = missingContentField(scope, m);
                if (missing) return Promise.resolve(missingField(missing));
                return this.mutations.putNoteContent(scope, {
                    ...target,
                    baseContentVersion: m.base_content_version,
                    format: m.format!,
                    doc: m.doc,
                    markdown: m.markdown,
                    excerpt: m.excerpt,
                    contentEnc: m.content_enc,
                    metaEnc: m.meta_enc,
                    schemaVersion: m.schema_version!,
                    attachmentIds: m.attachment_ids,
                    updatedAt: m.updated_at,
                });
            }
            case 'note.delete':
                return this.mutations.deleteNote(scope, target);
            case 'note.restore':
                return this.mutations.restoreNote(scope, target);
            case 'note.purge':
                return this.mutations.purgeNote(scope, { ...target, secure: m.secure });
        }
    }
}

/** 带正文的变更缺了哪个必需的字段。普通流的正文是 markdown，私密流的是 content_enc。 */
function missingContentField(scope: Scope, m: WireMutation): string | null {
    if (m.format === undefined) return 'format';
    if (scope === 'vault' ? m.content_enc === undefined : m.markdown === undefined) {
        return scope === 'vault' ? 'content_enc' : 'markdown';
    }
    if (m.schema_version === undefined) return 'schema_version';
    return null;
}
