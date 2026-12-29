// 文件夹和笔记所有写入的唯一入口（docs/09-sync-protocol.md 第 5–7 节）。
//
// 同步推送（/sync/push）和 Web 的单条写接口走的是这里的同一段代码，
// 所以 Web 和 App 同时改一篇笔记时行为一致。
//
// 普通区和私密笔记本共用这段代码，规则完全相同，区别只在内容的形态：
// 普通区的条目带明文（名称、标题、正文），私密笔记本里的条目带密文（meta_enc、content_enc、wrapped_dek）。
// 服务端不解密，只核对「放进来的确实是这种密文」和长度。放错了地方的字段一律拒绝：
// 一个有毛病的客户端把明文标题发进了私密流，不应该被悄悄存下来。
//
// 每个变更的做法都是「先读现状、判断，再用一个批次写入」。D1 没有交互式事务，
// 读和写之间可能插进别的写，所以批次的开头放断言语句，把判断时依据的事实再确认一遍：
// 断言不成立时整批回滚，然后重新判断一次。
import { ATTACHMENTS, CONTENT_LIMITS, ENVELOPE_KIND, SYNC, VAULT } from '../config';
import type { ErrorCode } from '../errors';
import type { Clock } from '../infra/clock';
import { isEnvelope } from '../infra/crypto';
import { type Database, isCasFailure } from '../infra/database';
import {
    type AppliedMutationRepository,
    type AppliedMutationRow,
    isDuplicateMutation,
} from '../repositories/applied-mutation.repository';
import type { AttachmentRepository, AttachmentRow } from '../repositories/attachment.repository';
import type { FolderLink, FolderPatch, FolderRepository, FolderRow } from '../repositories/folder.repository';
import type {
    NoteContentInput,
    NoteContentRow,
    NoteFormat,
    NoteMetaPatch,
    NoteRepository,
    NoteRow,
} from '../repositories/note.repository';
import type { ShareRepository } from '../repositories/share.repository';
import type { Scope, SyncRepository } from '../repositories/sync.repository';
import type { EntityType, TombstoneRepository } from '../repositories/tombstone.repository';
import type { InstanceService } from './instance.service';

/** 一个变更的结果（docs/09-sync-protocol.md 第 5.2 节）。 */
export type MutationStatus = 'ok' | 'adjusted' | 'conflict' | 'gone' | 'rejected';

export interface MutationError {
    code: ErrorCode;
    message: string;
    details?: Record<string, unknown>;
}

export interface MutationResult {
    status: MutationStatus;
    /** 这次写入的同步序号。没有写入时是条目当前的序号；条目不存在时为 null */
    changeSeq: number | null;
    /** 笔记当前的正文版本 */
    contentVersion: number | null;
    /** 文件夹变更：服务端当前的状态 */
    folder: FolderRow | null;
    /** 笔记变更：服务端当前的元数据。冲突时客户端靠它得知最新的版本 */
    note: NoteRow | null;
    /** 被拒绝的原因 */
    error: MutationError | null;
    /** 物理删除文件夹时：这次请求没有删完，需要再发一次 */
    hasMore: boolean;
}

export interface FolderPutInput {
    mutationId: string;
    id: string;
    /** 普通区：新建时必填；更新时只改出现的字段 */
    name?: string;
    /** 私密笔记本：名称的密文。新建时必填 */
    metaEnc?: string;
    /** 私密笔记本：这个文件夹的密钥（被 Vault Key 加密过）。新建时必填 */
    wrappedDek?: string;
    parentId?: string | null;
    sortKey?: string;
    createdAt?: number;
    updatedAt?: number;
}

export interface NoteContentFields {
    format: string;
    /** 普通区：富文本笔记的 JSON。Markdown 笔记没有 */
    doc?: string | null;
    /** 普通区：必填 */
    markdown?: string;
    excerpt?: string;
    /** 私密笔记本：整篇正文的密文，必填 */
    contentEnc?: string;
    /** 私密笔记本：标题和摘要的密文。新建时必填；保存正文时可以一起换（摘要变了） */
    metaEnc?: string;
    schemaVersion: number;
    /** 这篇正文引用的附件。不带时引用关系保持原样 */
    attachmentIds?: string[];
    updatedAt?: number;
}

export interface NoteCreateInput extends NoteContentFields {
    mutationId: string;
    id: string;
    folderId: string | null;
    title?: string;
    /** 私密笔记本：这篇笔记的密钥（被 Vault Key 加密过），必填 */
    wrappedDek?: string;
    pinned: boolean;
    createdAt?: number;
}

export interface NoteMetaInput {
    mutationId: string;
    id: string;
    title?: string;
    /** 私密笔记本：标题和摘要的密文 */
    metaEnc?: string;
    wrappedDek?: string;
    folderId?: string | null;
    pinned?: boolean;
    updatedAt?: number;
}

export interface NoteContentPutInput extends NoteContentFields {
    mutationId: string;
    id: string;
    baseContentVersion: number;
}

export interface TargetInput {
    mutationId: string;
    id: string;
}

export interface PurgeInput extends TargetInput {
    /**
     * 安全清除：只被这篇笔记引用的附件立刻删除，文件也立刻从存储桶里删掉，不等平时的宽限期。
     * 把笔记移入私密笔记本之后清除原来的明文时用（docs/09-sync-protocol.md 第 9.1 节）。
     */
    secure?: boolean;
}

/**
 * 立刻从存储桶里删掉文件。由附件服务提供：它只删待删除清单里确实有的那些
 * （附件在读出来之后、删除之前又被别的笔记引用了的话，它不在清单里，文件不能动）。
 */
export type ObjectShredder = (keys: string[]) => Promise<void>;

const EMPTY: MutationResult = {
    status: 'ok',
    changeSeq: null,
    contentVersion: null,
    folder: null,
    note: null,
    error: null,
    hasMore: false,
};

const rejected = (code: ErrorCode, message: string, details?: Record<string, unknown>): MutationResult => ({
    ...EMPTY,
    status: 'rejected',
    error: { code, message, ...(details ? { details } : {}) },
});

const GONE: MutationResult = { ...EMPTY, status: 'gone' };

const folderResult = (folder: FolderRow, status: MutationStatus = 'ok'): MutationResult => ({
    ...EMPTY,
    status,
    changeSeq: folder.change_seq,
    folder,
});

const noteResult = (note: NoteRow, status: MutationStatus = 'ok'): MutationResult => ({
    ...EMPTY,
    status,
    changeSeq: note.change_seq,
    contentVersion: note.content_version,
    note,
});

/**
 * 重发的变更上一回已经生效（处理过的变更里有它）：什么都不写，返回当时的状态、序号和正文版本，
 * 再带上条目现在的样子（别处后来的修改在里面）。正文版本给当时的：客户端据此知道自己手里的正文是哪一版，
 * 别处后来存的正文由拉取取回，不会被当成已经有了（docs/09-sync-protocol.md 第 5.3 节）。
 */
const replay = (applied: AppliedMutationRow, current: { folder?: FolderRow; note?: NoteRow }): MutationResult => ({
    ...EMPTY,
    status: applied.status,
    changeSeq: applied.change_seq,
    contentVersion: applied.content_version ?? current.note?.content_version ?? null,
    folder: current.folder ?? null,
    note: current.note ?? null,
});

const encoder = new TextEncoder();
const byteLength = (text: string): number => encoder.encode(text).length;
/** 按 Unicode 字符计数，一个表情或一个生僻字算一个 */
const charLength = (text: string): number => [...text].length;

/** 文件夹可以放东西：它存在，而且它和它的祖先都不在回收站里。 */
const isUsable = (chain: FolderLink[]): boolean => chain.length > 0 && chain.every((link) => link.deleted_at === null);

export class MutationService {
    constructor(
        private readonly clock: Clock,
        private readonly db: Database,
        private readonly sync: SyncRepository,
        private readonly folders: FolderRepository,
        private readonly notes: NoteRepository,
        private readonly tombstones: TombstoneRepository,
        private readonly attachments: AttachmentRepository,
        private readonly shares: ShareRepository,
        private readonly applied: AppliedMutationRepository,
        private readonly instance: InstanceService,
        private readonly shred: ObjectShredder,
    ) {}

    // ---------------------------------------------------------------- 文件夹

    /** 创建或更新文件夹。更新时只改出现的字段，后写覆盖。 */
    putFolder(scope: Scope, input: FolderPutInput): Promise<MutationResult> {
        return this.guarded(async () => {
            const [existing, applied] = await Promise.all([
                this.folders.find(scope, input.id),
                this.previously(scope, 'folder', input),
            ]);
            if (existing && applied) return replay(applied, { folder: existing });
            return existing ? this.updateFolder(scope, existing, input) : this.createFolder(scope, input);
        });
    }

    private async createFolder(scope: Scope, input: FolderPutInput): Promise<MutationResult> {
        if (await this.tombstones.find('folder', input.id)) return GONE;
        const label = this.checkFolderLabel(scope, input, true);
        if ('status' in label) return label;
        if (input.sortKey === undefined) return rejected('invalid_request', 'A new folder needs a sort key');
        if (await this.instance.isDatabaseFull()) return rejected('database_full', 'The database is full');

        let parentId = input.parentId ?? null;
        let adjusted = false;
        if (parentId !== null) {
            const chain = await this.folders.ancestry(scope, parentId);
            if (!isUsable(chain)) {
                // 目标文件夹已经被删除：改放到根下，并告诉客户端
                parentId = null;
                adjusted = true;
            } else if (chain.length + 1 > CONTENT_LIMITS.folderDepth) {
                return rejected('invalid_request', 'Folders are nested too deeply', {
                    reason: 'too_deep',
                    max_depth: CONTENT_LIMITS.folderDepth,
                });
            }
        }

        const now = this.clock.now();
        const row = {
            id: input.id,
            parent_id: parentId,
            name: label.name ?? null,
            meta_enc: label.meta_enc ?? null,
            wrapped_dek: label.wrapped_dek ?? null,
            sort_key: input.sortKey,
            created_at: input.createdAt ?? now,
            updated_at: input.updatedAt ?? now,
        };
        const results = await this.db.batch([
            this.folders.assertAbsentStatement(input.id),
            this.tombstones.assertAbsentStatement('folder', input.id),
            ...(parentId !== null ? [this.folders.assertUsableStatement(scope, parentId)] : []),
            this.sync.bumpStatement(scope),
            this.folders.insertStatement(scope, row, input.mutationId),
            this.applied.insertStatement(
                scope,
                input.mutationId,
                { type: 'folder', id: input.id },
                adjusted ? 'adjusted' : 'ok',
                null,
                now,
            ),
        ]);
        const seq = this.sync.seqFrom(results[parentId !== null ? 3 : 2]);
        return folderResult(
            { ...row, deleted_at: null, change_seq: seq, mutation_id: input.mutationId },
            adjusted ? 'adjusted' : 'ok',
        );
    }

    private async updateFolder(scope: Scope, existing: FolderRow, input: FolderPutInput): Promise<MutationResult> {
        // 同一个变更再来一次：上一次已经生效，只是响应丢了
        if (existing.mutation_id === input.mutationId) return folderResult(existing);

        const patch: FolderPatch = {};
        const guards: D1PreparedStatement[] = [];
        let adjusted = false;

        const label = this.checkFolderLabel(scope, input, false);
        if ('status' in label) return label;
        if (label.name !== undefined && label.name !== existing.name) patch.name = label.name;
        if (label.meta_enc !== undefined && label.meta_enc !== existing.meta_enc) patch.meta_enc = label.meta_enc;
        if (label.wrapped_dek !== undefined && label.wrapped_dek !== existing.wrapped_dek) {
            patch.wrapped_dek = label.wrapped_dek;
        }
        if (input.sortKey !== undefined && input.sortKey !== existing.sort_key) patch.sort_key = input.sortKey;

        if (input.parentId !== undefined && input.parentId !== existing.parent_id) {
            const parentId = input.parentId;
            if (parentId === null) {
                patch.parent_id = null;
            } else {
                const chain = await this.folders.ancestry(scope, parentId);
                if (!isUsable(chain)) {
                    adjusted = true;
                    if (existing.parent_id !== null) patch.parent_id = null;
                } else if (chain.some((link) => link.id === existing.id)) {
                    // 目标是它自己或它的后代：移过去会成环
                    return rejected('invalid_request', 'A folder cannot be moved into itself', { reason: 'cycle' });
                } else {
                    const height = await this.folders.subtreeHeight(scope, existing.id);
                    if (chain.length + height > CONTENT_LIMITS.folderDepth) {
                        return rejected('invalid_request', 'Folders are nested too deeply', {
                            reason: 'too_deep',
                            max_depth: CONTENT_LIMITS.folderDepth,
                        });
                    }
                    patch.parent_id = parentId;
                    guards.push(
                        this.folders.assertUsableStatement(scope, parentId),
                        this.folders.assertNoCycleStatement(scope, existing.id, parentId),
                    );
                }
            }
        }

        // 什么都没变就不写，不消耗写入额度
        if (Object.keys(patch).length === 0) return folderResult(existing, adjusted ? 'adjusted' : 'ok');
        patch.updated_at = input.updatedAt ?? this.clock.now();
        const status = adjusted ? 'adjusted' : 'ok';
        return folderResult(
            await this.writeFolder(scope, existing, patch, guards, input.mutationId, [], status),
            status,
        );
    }

    /**
     * 把文件夹移入回收站。只改这一行，它下面的内容是否已删除由祖先推导。
     * 里面的笔记的分享在同一批里撤销：回收站里的东西不应该还能被外人看到（docs/12-sharing.md 第 6 节）。
     */
    deleteFolder(scope: Scope, input: TargetInput): Promise<MutationResult> {
        return this.guarded(async () => {
            const [existing, applied] = await Promise.all([
                this.folders.find(scope, input.id),
                this.previously(scope, 'folder', input),
            ]);
            if (!existing) return GONE;
            if (applied) return replay(applied, { folder: existing });
            if (existing.deleted_at !== null) return folderResult(existing);
            const patch: FolderPatch = { deleted_at: this.clock.now() };
            const revoke = [this.shares.deleteByFolderStatement(scope, existing.id)];
            return folderResult(await this.writeFolder(scope, existing, patch, [], input.mutationId, revoke));
        });
    }

    /** 把文件夹移出回收站。原来所在的文件夹已不可用时，恢复到根下。 */
    restoreFolder(scope: Scope, input: TargetInput): Promise<MutationResult> {
        return this.guarded(async () => {
            const [existing, applied] = await Promise.all([
                this.folders.find(scope, input.id),
                this.previously(scope, 'folder', input),
            ]);
            if (!existing) return GONE;
            if (applied) return replay(applied, { folder: existing });
            if (existing.deleted_at === null) return folderResult(existing);

            const patch: FolderPatch = { deleted_at: null };
            const guards: D1PreparedStatement[] = [];
            let adjusted = false;
            if (existing.parent_id !== null) {
                if (isUsable(await this.folders.ancestry(scope, existing.parent_id))) {
                    guards.push(this.folders.assertUsableStatement(scope, existing.parent_id));
                } else {
                    patch.parent_id = null;
                    adjusted = true;
                }
            }
            const status = adjusted ? 'adjusted' : 'ok';
            return folderResult(
                await this.writeFolder(scope, existing, patch, guards, input.mutationId, [], status),
                status,
            );
        });
    }

    /**
     * 物理删除文件夹，连同它下面所有的文件夹和笔记，逐个写墓碑。
     * 分批执行：一个序号最多涉及一批的行数；一次请求最多做几批，做不完时 hasMore 为真，客户端再发一次。
     * 文件夹自己最后才删，所以重复调用会从上次停下的地方继续。
     */
    async purgeFolder(scope: Scope, input: TargetInput): Promise<MutationResult> {
        if (!(await this.folders.find(scope, input.id))) return this.goneUnlessPurged('folder', input.id);

        let seq: number | null = null;
        for (let batch = 0; batch < SYNC.purgeBatchesPerRequest; batch++) {
            const noteIds = await this.notes.idsInSubtree(scope, input.id, SYNC.purgeBatchSize);
            if (noteIds.length > 0) {
                const results = await this.db.batch([
                    this.sync.bumpStatement(scope),
                    this.tombstones.insertStatement(scope, 'note', noteIds, this.clock.now()),
                    ...this.deleteNotesStatements(scope, noteIds),
                ]);
                seq = this.sync.seqFrom(results[0]);
                continue;
            }

            // 笔记删完了，删文件夹：先删下面的，最后一批带上它自己
            const below = await this.folders.descendantIds(scope, input.id, SYNC.purgeBatchSize - 1);
            const isLast = below.length < SYNC.purgeBatchSize - 1;
            const folderIds = isLast ? [...below, input.id] : below;
            const results = await this.db.batch([
                this.sync.bumpStatement(scope),
                this.tombstones.insertStatement(scope, 'folder', folderIds, this.clock.now()),
                // 删除进行期间如果有别的设备往这些文件夹里放了东西，把它们改放到根下，不让它们变成找不到的孤儿
                this.notes.detachFromFoldersStatement(scope, folderIds),
                this.folders.detachFromParentsStatement(scope, folderIds),
                this.folders.deleteStatement(scope, folderIds),
            ]);
            seq = this.sync.seqFrom(results[0]);
            if (isLast) return { ...EMPTY, changeSeq: seq };
        }
        return { ...EMPTY, changeSeq: seq, hasMore: true };
    }

    // ---------------------------------------------------------------- 笔记

    /** 创建笔记，带元数据和初始正文。id 已存在时视为重试。 */
    createNote(scope: Scope, input: NoteCreateInput): Promise<MutationResult> {
        return this.guarded(async () => {
            const existing = await this.notes.find(scope, input.id);
            if (existing) return noteResult(existing);
            if (await this.tombstones.find('note', input.id)) return GONE;

            const label = this.checkNoteLabel(scope, input, true);
            if ('status' in label) return label;
            const content = this.checkContent(scope, input);
            if ('status' in content) return content;
            if (await this.instance.isDatabaseFull()) return rejected('database_full', 'The database is full');

            let folderId = input.folderId;
            let adjusted = false;
            if (folderId !== null && !isUsable(await this.folders.ancestry(scope, folderId))) {
                folderId = null;
                adjusted = true;
            }

            const now = this.clock.now();
            const note = {
                id: input.id,
                folder_id: folderId,
                title: label.title ?? null,
                meta_enc: label.meta_enc ?? null,
                wrapped_dek: label.wrapped_dek ?? null,
                pinned: input.pinned ? 1 : 0,
                created_at: input.createdAt ?? now,
            };
            const guards = [
                this.notes.assertAbsentStatement(input.id),
                this.tombstones.assertAbsentStatement('note', input.id),
                ...(folderId !== null ? [this.folders.assertUsableStatement(scope, folderId)] : []),
            ];
            const results = await this.db.batch([
                ...guards,
                this.sync.bumpStatement(scope),
                ...this.notes.insertStatements(scope, note, content, input.mutationId),
                ...this.referenceStatements(scope, input.id, input.attachmentIds),
            ]);
            return noteResult(
                {
                    ...note,
                    excerpt: content.excerpt,
                    format: content.format,
                    schema_version: content.schema_version,
                    content_version: 1,
                    content_size: content.content_size,
                    updated_at: content.updated_at,
                    deleted_at: null,
                    change_seq: this.sync.seqFrom(results[guards.length]),
                    mutation_id: input.mutationId,
                },
                adjusted ? 'adjusted' : 'ok',
            );
        });
    }

    /** 更新标题、所在文件夹、置顶。只改出现的字段，后写覆盖，不算冲突。 */
    putNoteMeta(scope: Scope, input: NoteMetaInput): Promise<MutationResult> {
        return this.guarded(async () => {
            const [existing, applied] = await Promise.all([
                this.notes.find(scope, input.id),
                this.previously(scope, 'note', input),
            ]);
            if (!existing) return GONE;
            if (applied) return replay(applied, { note: existing });
            if (existing.mutation_id === input.mutationId) return noteResult(existing);

            const patch: NoteMetaPatch = {};
            const guards: D1PreparedStatement[] = [];
            let adjusted = false;

            const label = this.checkNoteLabel(scope, input, false);
            if ('status' in label) return label;
            if (label.title !== undefined && label.title !== existing.title) patch.title = label.title;
            if (label.meta_enc !== undefined && label.meta_enc !== existing.meta_enc) patch.meta_enc = label.meta_enc;
            if (label.wrapped_dek !== undefined && label.wrapped_dek !== existing.wrapped_dek) {
                patch.wrapped_dek = label.wrapped_dek;
            }
            if (input.pinned !== undefined && (input.pinned ? 1 : 0) !== existing.pinned) {
                patch.pinned = input.pinned ? 1 : 0;
            }
            if (input.folderId !== undefined && input.folderId !== existing.folder_id) {
                const folderId = input.folderId;
                if (folderId === null) {
                    patch.folder_id = null;
                } else if (isUsable(await this.folders.ancestry(scope, folderId))) {
                    patch.folder_id = folderId;
                    guards.push(this.folders.assertUsableStatement(scope, folderId));
                } else {
                    adjusted = true;
                    if (existing.folder_id !== null) patch.folder_id = null;
                }
            }

            if (Object.keys(patch).length === 0) return noteResult(existing, adjusted ? 'adjusted' : 'ok');
            // 移动和置顶不算编辑，不改编辑时间；客户端改标题时自己带上
            if (input.updatedAt !== undefined) patch.updated_at = input.updatedAt;
            const status = adjusted ? 'adjusted' : 'ok';
            return noteResult(
                await this.writeNoteMeta(scope, existing, patch, guards, input.mutationId, [], status),
                status,
            );
        });
    }

    /**
     * 保存正文。乐观并发：基准版本必须等于当前版本，否则整批回滚。
     * 可以同时带一个不同的类型，表示类型转换。
     */
    async putNoteContent(scope: Scope, input: NoteContentPutInput): Promise<MutationResult> {
        const content = this.checkContent(scope, input);
        if ('status' in content) return content;

        // 数据库满了之后只拒绝让正文变大的保存
        if (await this.instance.isDatabaseFull()) {
            const current = await this.notes.find(scope, input.id);
            if (!current) return GONE;
            if (current.mutation_id !== input.mutationId && content.content_size > current.content_size) {
                const applied = await this.previously(scope, 'note', input);
                if (applied) return replay(applied, { note: current });
                return rejected('database_full', 'The database is full; larger content cannot be saved');
            }
        }

        try {
            const results = await this.db.batch([
                this.notes.assertVersionStatement(scope, input.id, input.baseContentVersion),
                this.sync.bumpStatement(scope),
                ...this.notes.updateContentStatements(scope, input.id, content, input.mutationId),
                ...this.referenceStatements(scope, input.id, input.attachmentIds),
                this.applied.insertStatement(
                    scope,
                    input.mutationId,
                    { type: 'note', id: input.id },
                    'ok',
                    input.baseContentVersion + 1,
                    this.clock.now(),
                ),
            ]);
            return {
                ...EMPTY,
                changeSeq: this.sync.seqFrom(results[1]),
                contentVersion: input.baseContentVersion + 1,
            };
        } catch (err) {
            // 重发的变更不会通过版本的断言：版本号只增不减。同一个变更同时到了两次时，后写的那次撞上主键
            if (!isCasFailure(err) && !isDuplicateMutation(err)) throw err;
        }

        // 断言没通过。再读一次，分清是哪种情况
        const [current, applied] = await Promise.all([
            this.notes.find(scope, input.id),
            this.previously(scope, 'note', input),
        ]);
        if (!current) return GONE;
        // 这个变更上一次其实已经生效，只是响应丢了：按成功处理，不制造冲突副本。
        // 处理过的变更里有它时，别处后来又改过也认得出（D44）；30 天前的已经回收，靠行上的编号和比较正文
        if (applied) return replay(applied, { note: current });
        if (current.mutation_id === input.mutationId) return noteResult(current);
        // 行上只记着最后一次的变更：上一次生效之后别处又改过这篇（比如改了标题），就认不出来了。
        // 要存的正文和现在的一模一样，也当作已经存上，什么都不写（D44）。客户端重发时原样发上一次的内容，私密笔记连密文也不变
        const [stored] = await this.notes.contents(scope, [input.id]);
        if (stored && sameContent(stored, content)) return noteResult(current);
        return noteResult(current, 'conflict');
    }

    /** 把笔记移入回收站。它的分享在同一批里撤销，恢复之后也不会回来。 */
    deleteNote(scope: Scope, input: TargetInput): Promise<MutationResult> {
        return this.guarded(async () => {
            const [existing, applied] = await Promise.all([
                this.notes.find(scope, input.id),
                this.previously(scope, 'note', input),
            ]);
            if (!existing) return GONE;
            if (applied) return replay(applied, { note: existing });
            if (existing.deleted_at !== null) return noteResult(existing);
            const patch: NoteMetaPatch = { deleted_at: this.clock.now() };
            const revoke = [this.shares.deleteByNotesStatement([existing.id])];
            return noteResult(await this.writeNoteMeta(scope, existing, patch, [], input.mutationId, revoke));
        });
    }

    /** 把笔记移出回收站。原来所在的文件夹已不可用时，恢复到根下。 */
    restoreNote(scope: Scope, input: TargetInput): Promise<MutationResult> {
        return this.guarded(async () => {
            const [existing, applied] = await Promise.all([
                this.notes.find(scope, input.id),
                this.previously(scope, 'note', input),
            ]);
            if (!existing) return GONE;
            if (applied) return replay(applied, { note: existing });

            const patch: NoteMetaPatch = {};
            const guards: D1PreparedStatement[] = [];
            let adjusted = false;
            if (existing.deleted_at !== null) patch.deleted_at = null;
            if (existing.folder_id !== null) {
                if (isUsable(await this.folders.ancestry(scope, existing.folder_id))) {
                    guards.push(this.folders.assertUsableStatement(scope, existing.folder_id));
                } else {
                    // 笔记自己不在回收站，但它所在的文件夹在：恢复就是把它拿出来放到根下
                    patch.folder_id = null;
                    adjusted = true;
                }
            }
            if (Object.keys(patch).length === 0) return noteResult(existing);
            const status = adjusted ? 'adjusted' : 'ok';
            return noteResult(
                await this.writeNoteMeta(scope, existing, patch, guards, input.mutationId, [], status),
                status,
            );
        });
    }

    /**
     * 物理删除笔记，写墓碑。
     *
     * 带「安全清除」时，只被这篇笔记引用的附件在同一批里一起删除，随后立刻从存储桶里删掉文件。
     * 文件先记进待删除的清单（删除时间记为 0，表示不用等宽限期）：万一这一步删文件没成，
     * 下一次定时任务会照着清单再删，不会留下没人管的明文。
     */
    purgeNote(scope: Scope, input: PurgeInput): Promise<MutationResult> {
        let doomed: AttachmentRow[] = [];
        return this.guarded(async () => {
            // 每一轮重新算：上一轮读到的可能已经不作数了
            doomed = [];
            if (!(await this.notes.find(scope, input.id))) return this.goneUnlessPurged('note', input.id);
            doomed = input.secure ? await this.attachments.exclusiveTo(scope, input.id) : [];
            // 在读完之后取时间，并且整批语句都用这一个：真实的时钟在两次读取之间是会走的
            const now = this.clock.now();
            const results = await this.db.batch([
                this.notes.assertExistsStatement(scope, input.id),
                this.sync.bumpStatement(scope),
                this.tombstones.insertStatement(scope, 'note', [input.id], now),
                ...this.deleteNotesStatements(scope, [input.id], now),
                // 上面那一步刚把这些附件标成「此刻起没有被引用」，所以截止时间取此刻之后
                ...(doomed.length > 0
                    ? this.attachments.retireStatements(
                          scope,
                          doomed.map((row) => row.id),
                          now + 1,
                          now,
                          0,
                      )
                    : []),
            ]);
            return { ...EMPTY, changeSeq: this.sync.seqFrom(results[1]) };
        }).then(async (result) => {
            if (result.status === 'ok' && doomed.length > 0) {
                const keys = doomed.flatMap((row) => [row.r2_key, ...(row.thumb_r2_key ? [row.thumb_r2_key] : [])]);
                // 删文件失败不算这次删除失败：笔记和附件的记录已经没了，文件在清单里，定时任务会补删
                await this.shred(keys).catch((err: unknown) =>
                    console.error('secure purge left objects', err instanceof Error ? err.message : 'unknown error'),
                );
            }
            return result;
        });
    }

    /**
     * 物理删除一批笔记，共用一个序号。回收站到期清理用；调用方保证一批不超过一个序号允许的行数。
     * 不存在的 id 会被忽略，但仍然留下墓碑，这没有害处。
     */
    async purgeNotes(scope: Scope, ids: string[]): Promise<void> {
        if (ids.length === 0) return;
        await this.db.batch([
            this.sync.bumpStatement(scope),
            this.tombstones.insertStatement(scope, 'note', ids, this.clock.now()),
            ...this.deleteNotesStatements(scope, ids),
        ]);
    }

    // ---------------------------------------------------------------- 内部

    /** 把这篇笔记的附件引用改成客户端声明的那些。客户端没有声明时不动。 */
    private referenceStatements(scope: Scope, noteId: string, ids: string[] | undefined): D1PreparedStatement[] {
        if (ids === undefined) return [];
        return this.attachments.syncReferencesStatements(scope, noteId, [...new Set(ids)], this.clock.now());
    }

    /**
     * 物理删除笔记，连同指向它们的行（没有外键，都要显式删）：附件引用、分享、正文。
     * 先放开对附件的引用：只被它们引用的附件从此开始计回收的宽限期。
     */
    private deleteNotesStatements(
        scope: Scope,
        ids: string[],
        /** 「此刻」。同一批语句必须用同一个时间：安全清除靠它认出「刚刚被这一批放开的附件」 */
        now: number = this.clock.now(),
    ): D1PreparedStatement[] {
        return [
            ...this.attachments.releaseByNotesStatements(ids, now),
            this.shares.deleteByNotesStatement(ids),
            ...this.notes.deleteStatements(scope, ids),
        ];
    }

    /**
     * 执行一次「读现状、判断、写入」。批次开头的断言没通过，说明读和写之间现状变了，重新来一次。
     * 连续两次都撞上的可能性极小，真遇到了就让客户端重试。
     */
    private async guarded(attempt: () => Promise<MutationResult>): Promise<MutationResult> {
        for (let round = 0; round < 2; round++) {
            try {
                return await attempt();
            } catch (err) {
                // 同一个变更同时到了两次、另一次先记下了：再来一轮就会认出它
                if (!isCasFailure(err) && !isDuplicateMutation(err)) throw err;
            }
        }
        return rejected('conflict', 'The same item is being modified elsewhere; try again');
    }

    /** 条目不存在时：已经物理删除过的按成功处理（重复的物理删除），否则是「没有了」。 */
    /** 这个变更是不是处理过（同一个编号、同一条数据）。是的话返回当时记下的结果 */
    private async previously(
        scope: Scope,
        type: 'folder' | 'note',
        input: { mutationId: string; id: string },
    ): Promise<AppliedMutationRow | null> {
        const row = await this.applied.find(input.mutationId);
        return row && row.scope === scope && row.entity_type === type && row.entity_id === input.id ? row : null;
    }

    private async goneUnlessPurged(type: EntityType, id: string): Promise<MutationResult> {
        const tombstone = await this.tombstones.find(type, id);
        return tombstone ? { ...EMPTY, changeSeq: tombstone.change_seq } : GONE;
    }

    private async writeFolder(
        scope: Scope,
        existing: FolderRow,
        patch: FolderPatch,
        guards: D1PreparedStatement[],
        mutationId: string,
        /** 要和这次修改一起生效的别的语句 */
        extra: D1PreparedStatement[] = [],
        /** 记进处理过的变更里的状态 */
        status: 'ok' | 'adjusted' = 'ok',
    ): Promise<FolderRow> {
        const head = [this.folders.assertExistsStatement(scope, existing.id), ...guards];
        const results = await this.db.batch([
            ...head,
            this.sync.bumpStatement(scope),
            this.folders.updateStatement(scope, existing.id, patch, mutationId),
            this.applied.insertStatement(
                scope,
                mutationId,
                { type: 'folder', id: existing.id },
                status,
                null,
                this.clock.now(),
            ),
            ...extra,
        ]);
        return { ...existing, ...patch, change_seq: this.sync.seqFrom(results[head.length]), mutation_id: mutationId };
    }

    private async writeNoteMeta(
        scope: Scope,
        existing: NoteRow,
        patch: NoteMetaPatch,
        guards: D1PreparedStatement[],
        mutationId: string,
        /** 要和这次修改一起生效的别的语句 */
        extra: D1PreparedStatement[] = [],
        /** 记进处理过的变更里的状态 */
        status: 'ok' | 'adjusted' = 'ok',
    ): Promise<NoteRow> {
        const head = [this.notes.assertExistsStatement(scope, existing.id), ...guards];
        const results = await this.db.batch([
            ...head,
            this.sync.bumpStatement(scope),
            this.notes.updateMetaStatement(scope, existing.id, patch, mutationId),
            this.applied.insertStatement(
                scope,
                mutationId,
                { type: 'note', id: existing.id },
                status,
                null,
                this.clock.now(),
            ),
            ...extra,
        ]);
        return { ...existing, ...patch, change_seq: this.sync.seqFrom(results[head.length]), mutation_id: mutationId };
    }

    /**
     * 文件夹的名称：普通区是明文的 name，私密笔记本里是 meta_enc 和 wrapped_dek。
     * 返回这次提交里出现的那几项；creating 为真时必需的项不能缺。
     */
    private checkFolderLabel(
        scope: Scope,
        input: Pick<FolderPutInput, 'name' | 'metaEnc' | 'wrappedDek'>,
        creating: boolean,
    ): { name?: string; meta_enc?: string; wrapped_dek?: string } | MutationResult {
        if (scope === 'vault') {
            if (present(input.name)) return MISPLACED_PLAIN;
            if (creating && (input.metaEnc === undefined || input.wrappedDek === undefined)) {
                return rejected('invalid_request', 'A new vault folder needs meta_enc and wrapped_dek');
            }
            return (
                checkCipher(input.metaEnc, ENVELOPE_KIND.folderMeta, VAULT.folderMetaEncChars, 'meta_enc') ??
                checkWrappedDek(input.wrappedDek) ?? {
                    ...(input.metaEnc !== undefined ? { meta_enc: input.metaEnc } : {}),
                    ...(input.wrappedDek !== undefined ? { wrapped_dek: input.wrappedDek } : {}),
                }
            );
        }
        if (present(input.metaEnc) || present(input.wrappedDek)) return MISPLACED_CIPHER;
        if (input.name === undefined) {
            return creating ? rejected('invalid_request', 'A new folder needs a name and a sort key') : {};
        }
        if (input.name.trim() === '') return rejected('invalid_request', 'The folder name cannot be empty');
        if (charLength(input.name) > CONTENT_LIMITS.folderNameChars) {
            return rejected('too_large', 'The folder name is too long', { max_chars: CONTENT_LIMITS.folderNameChars });
        }
        return { name: input.name };
    }

    /** 笔记的标题：普通区是明文的 title，私密笔记本里是 meta_enc（标题和摘要）和 wrapped_dek。 */
    private checkNoteLabel(
        scope: Scope,
        input: { title?: string; metaEnc?: string; wrappedDek?: string },
        creating: boolean,
    ): { title?: string; meta_enc?: string; wrapped_dek?: string } | MutationResult {
        if (scope === 'vault') {
            if (present(input.title)) return MISPLACED_PLAIN;
            if (creating && (input.metaEnc === undefined || input.wrappedDek === undefined)) {
                return rejected('invalid_request', 'A new vault note needs meta_enc and wrapped_dek');
            }
            return (
                checkCipher(input.metaEnc, ENVELOPE_KIND.noteMeta, VAULT.noteMetaEncChars, 'meta_enc') ??
                checkWrappedDek(input.wrappedDek) ?? {
                    ...(input.metaEnc !== undefined ? { meta_enc: input.metaEnc } : {}),
                    ...(input.wrappedDek !== undefined ? { wrapped_dek: input.wrappedDek } : {}),
                }
            );
        }
        if (present(input.metaEnc) || present(input.wrappedDek)) return MISPLACED_CIPHER;
        const title = input.title ?? (creating ? '' : undefined);
        if (title === undefined) return {};
        if (charLength(title) > CONTENT_LIMITS.titleChars) {
            return rejected('too_large', 'The title is too long', { max_chars: CONTENT_LIMITS.titleChars });
        }
        return { title };
    }

    /**
     * 检查提交的正文：类型与字段是否相符、各部分是否超长。
     * 服务端不解析正文的内部结构，那由客户端的编辑器保证（每个请求只有 10 毫秒 CPU）。
     */
    private checkContent(scope: Scope, input: NoteContentFields): NoteContentInput | MutationResult {
        if (input.format !== 'rich' && input.format !== 'markdown') {
            return rejected('invalid_request', 'Unknown note format', { format: input.format });
        }
        const format: NoteFormat = input.format;
        if ((input.attachmentIds?.length ?? 0) > ATTACHMENTS.maxRefsPerNote) {
            return rejected('too_large', 'The note references too many attachments', {
                max: ATTACHMENTS.maxRefsPerNote,
            });
        }
        const updatedAt = input.updatedAt ?? this.clock.now();

        if (scope === 'vault') {
            // 笔记的类型和 schema 版本是明文（服务端知道类型，不知道内容），规则与普通区相同
            if (present(input.doc) || present(input.markdown) || present(input.excerpt)) return MISPLACED_PLAIN;
            if (format === 'markdown' ? input.schemaVersion !== 0 : input.schemaVersion < 1) {
                return rejected('invalid_request', 'schema_version does not match the note format');
            }
            if (input.contentEnc === undefined) return rejected('invalid_request', 'A vault note needs content_enc');
            const invalid =
                checkCipher(input.contentEnc, ENVELOPE_KIND.noteContent, VAULT.contentEncChars, 'content_enc') ??
                checkCipher(input.metaEnc, ENVELOPE_KIND.noteMeta, VAULT.noteMetaEncChars, 'meta_enc');
            if (invalid) return invalid;
            return {
                format,
                doc: null,
                markdown: null,
                excerpt: null,
                content_enc: input.contentEnc,
                meta_enc: input.metaEnc ?? null,
                schema_version: input.schemaVersion,
                // 密文是 Base64URL 文本，一个字符一个字节
                content_size: input.contentEnc.length,
                updated_at: updatedAt,
            };
        }

        if (present(input.contentEnc) || present(input.metaEnc)) return MISPLACED_CIPHER;
        if (input.markdown === undefined) return rejected('invalid_request', 'markdown is missing');
        const doc = input.doc ?? null;
        const excerpt = input.excerpt ?? '';
        if (charLength(excerpt) > CONTENT_LIMITS.excerptChars) {
            return rejected('too_large', 'The excerpt is too long', { max_chars: CONTENT_LIMITS.excerptChars });
        }

        const markdownBytes = byteLength(input.markdown);
        let docBytes = 0;
        if (format === 'markdown') {
            // Markdown 笔记只有源码，不带 JSON；它没有 schema 版本的问题，固定为 0
            if (doc !== null) return rejected('invalid_request', 'A Markdown note must not carry doc');
            if (input.schemaVersion !== 0)
                return rejected('invalid_request', 'A Markdown note must have schema_version 0');
            if (markdownBytes > CONTENT_LIMITS.markdownSourceBytes) {
                return rejected('too_large', 'The Markdown source exceeds the limit', {
                    max_bytes: CONTENT_LIMITS.markdownSourceBytes,
                });
            }
        } else {
            if (doc === null) return rejected('invalid_request', 'A rich text note needs doc');
            if (input.schemaVersion < 1)
                return rejected('invalid_request', 'A rich text note needs schema_version 1 or higher');
            docBytes = byteLength(doc);
            if (docBytes > CONTENT_LIMITS.richDocBytes) {
                return rejected('too_large', 'The content exceeds the limit', {
                    max_bytes: CONTENT_LIMITS.richDocBytes,
                });
            }
            if (markdownBytes > CONTENT_LIMITS.richMarkdownBytes) {
                return rejected('too_large', 'The derived Markdown exceeds the limit', {
                    max_bytes: CONTENT_LIMITS.richMarkdownBytes,
                });
            }
        }

        return {
            format,
            doc,
            markdown: input.markdown,
            excerpt,
            content_enc: null,
            meta_enc: null,
            schema_version: input.schemaVersion,
            content_size: docBytes + markdownBytes,
            updated_at: updatedAt,
        };
    }
}

const present = (value: unknown): boolean => value !== undefined && value !== null;

/** 存着的正文和要存的是不是同一份：类型、schema 版本，普通笔记的 doc 和 Markdown，私密笔记的密文 */
const sameContent = (stored: NoteContentRow, next: NoteContentInput): boolean =>
    stored.format === next.format &&
    stored.schema_version === next.schema_version &&
    stored.doc === next.doc &&
    stored.markdown === next.markdown &&
    stored.content_enc === next.content_enc;

const MISPLACED_PLAIN = rejected('invalid_request', 'Vault items cannot carry plaintext fields', {
    reason: 'plaintext_in_vault',
});
const MISPLACED_CIPHER = rejected('invalid_request', 'Normal items cannot carry ciphertext fields', {
    reason: 'ciphertext_in_normal',
});

/** 一段密文：没带就不查；太长是 too_large；不是这种信封是 invalid_request。 */
function checkCipher(value: string | undefined, kind: number, maxChars: number, field: string): MutationResult | null {
    if (value === undefined) return null;
    if (value.length > maxChars) return rejected('too_large', `${field} is too long`, { field, max_chars: maxChars });
    if (!isEnvelope(value, kind, VAULT.envelopeMinChars, maxChars)) {
        return rejected('invalid_request', `${field} is not a valid ciphertext envelope`, { field });
    }
    return null;
}

/** 被加密的密钥长度是固定的：信封头加 32 字节的密钥加认证标签。 */
function checkWrappedDek(value: string | undefined): MutationResult | null {
    if (value === undefined) return null;
    if (!isEnvelope(value, ENVELOPE_KIND.wrappedDek, VAULT.wrappedKeyChars, VAULT.wrappedKeyChars)) {
        return rejected('invalid_request', 'wrapped_dek is not a valid ciphertext envelope', { field: 'wrapped_dek' });
    }
    return null;
}
