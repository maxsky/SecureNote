// 从备份恢复（docs/16-deployment.md 第 8.5 节）。
//
// 恢复没有专门的接口：浏览器读出备份里的内容，再用平时保存笔记的那些接口写回去。
// 所以恢复出来的内容和手工写进去的一样，会正常地同步到别的设备。
//
// 两种范围：选中的若干篇笔记，或者整份备份。两种方式：
// - 覆盖：笔记还在就把它的内容换成备份里的；已经不在了就按原来的 id 放回来，
//   原来的 id 用不了（彻底删除过的 id 不能复活）时换一个新的。
// - 副本：一律新建一篇，不动现有的。
// 备份之后新建的内容不会被删除。
//
// 普通区和私密笔记本各走各的一套写入（RestoreTarget），流程相同。私密的那一套由调用方给出：
// 先解开备份里的密文（vault-backup.ts），再交给私密笔记本的数据源用现在的 Vault Key 重新加密写进去。
// 私密笔记本没有解锁、或者解不开这份备份时，私密条目跳过，在结果里计数。
import type { AttachmentRestore, Note } from '@securenote/api-contract';
import type { AttachmentsGateway } from '../../attachments/core/attachments.gateway';
import type { FoldersGateway } from '../../folders/core/folders.gateway';
import type { NotesGateway } from '../../notes/core/notes.gateway';
import { isApiError } from '../../shell/core/api';
import {
    aliveFolders,
    type BackupAttachment,
    type BackupFolder,
    type BackupIndex,
    type BackupNote,
    type BackupScope,
    type ReadFile,
    readNotes,
    scopeOf,
} from './backup-format';
import type { SealedAttachmentRestore } from './vault-backup';

export type RestoreMode = 'overwrite' | 'copy';

/** 一篇笔记的明文：普通笔记直接来自备份，私密笔记是解开之后的 */
export interface PlainNote {
    title: string;
    excerpt: string;
    format: string;
    /** 富文本的文档，JSON 文本。Markdown 笔记为 null */
    doc: string | null;
    markdown: string;
}

/** 写进某一边（普通区或私密笔记本）用的接口。 */
export interface RestoreTarget {
    notes: Pick<NotesGateway, 'create' | 'saveContent' | 'patch' | 'restore'>;
    folders: Pick<FoldersGateway, 'put'>;
    /** 现在的笔记（含回收站里的）。没有就是不存在 */
    currentNote(id: string): Pick<Note, 'content_version' | 'deleted_at'> | undefined;
    /** 这个文件夹现在在不在（不在回收站里） */
    folderAlive(id: string): boolean;
}

/** 私密笔记本那一边：另外要能解开备份里的密文。解不开时抛出错误 */
export interface VaultRestoreTarget extends RestoreTarget {
    openNote(note: BackupNote): Promise<PlainNote>;
    /** 文件夹的名称。解不开的给一个说明性的名字 */
    folderName(folder: BackupFolder): string;
    /** 私密附件的密文换到现在的 Vault Key 下 */
    sealAttachment(attachment: BackupAttachment): Promise<SealedAttachmentRestore>;
    /** 私密附件的文件名（在密文里），列出没能放回来的附件时用。解不开时为 null */
    attachmentName(attachment: BackupAttachment): Promise<string | null>;
}

export interface RestoreDeps {
    normal: RestoreTarget;
    /** 私密笔记本没有解锁、或者解不开这份备份里的私密条目时为 null：私密条目跳过 */
    vault: VaultRestoreTarget | null;
    attachments: Pick<AttachmentsGateway, 'restore'>;
    newId(): string;
    newMutationId(): string;
    /** 副本的标题后缀 */
    copySuffix: string;
    describeError(error: unknown): string;
}

/** 写进一边的数量 */
export interface ScopeCounts {
    /** 按原来的 id 写回去的笔记 */
    restored: number;
    /** 作为新笔记建出来的（选了「副本」，或者原来的 id 用不了） */
    copies: number;
    folders: number;
}

export interface RestoreReport extends ScopeCounts {
    /** 私密笔记本里写回去的 */
    vault: ScopeCounts;
    /** 没有处理的私密笔记：私密笔记本没有解锁，或者解不开这份备份 */
    skippedVault: number;
    /** 整体恢复时跳过的、备份时就在回收站里的笔记 */
    skippedTrashed: number;
    failed: { title: string; reason: string }[];
    /** 文件已经不在了、没能放回来的附件的名字 */
    missingAttachments: string[];
}

export interface RestoreRequest {
    index: BackupIndex;
    read: ReadFile;
    /** 要恢复的笔记，两边的都可以有。'all' 是整体恢复：连同文件夹，但不包括备份时在回收站里的 */
    noteIds: string[] | 'all';
    mode: RestoreMode;
    onProgress?(done: number, total: number): void;
}

const isGone = (error: unknown): boolean => isApiError(error) && error.code === 'gone';

const toRestoreBody = (attachment: BackupAttachment): AttachmentRestore => ({
    kind: attachment.kind,
    size: attachment.size,
    name: attachment.name ?? '',
    mime: attachment.mime ?? 'application/octet-stream',
    width: attachment.width,
    height: attachment.height,
    duration_ms: attachment.duration_ms,
    sha256: attachment.sha256,
    created_at: attachment.created_at,
    keep_thumb: true,
});

/** 私密附件：明文的几项服务端不知道，种类一律是 file */
const toVaultRestoreBody = (attachment: BackupAttachment, sealed: SealedAttachmentRestore): AttachmentRestore => ({
    scope: 'vault',
    kind: 'file',
    size: attachment.size,
    name: '',
    mime: 'application/octet-stream',
    width: null,
    height: null,
    duration_ms: null,
    sha256: attachment.sha256,
    created_at: attachment.created_at,
    ...sealed,
});

const plainOf = (note: BackupNote): PlainNote => ({
    title: note.title ?? '',
    excerpt: note.excerpt ?? '',
    format: note.format,
    doc: note.content.doc,
    markdown: note.content.markdown ?? '',
});

const emptyCounts = (): ScopeCounts => ({ restored: 0, copies: 0, folders: 0 });

export async function restoreFromBackup(request: RestoreRequest, deps: RestoreDeps): Promise<RestoreReport> {
    const { index, mode } = request;
    const whole = request.noteIds === 'all';
    const report: RestoreReport = {
        ...emptyCounts(),
        vault: emptyCounts(),
        skippedVault: 0,
        skippedTrashed: 0,
        failed: [],
        missingAttachments: [],
    };

    // ---- 要恢复哪些笔记
    const wanted = whole ? null : new Set(request.noteIds as string[]);
    const candidates = index.notes.filter((note) => wanted === null || wanted.has(note.id));
    const trashed = (note: { deleted_at: number | null }): boolean => whole && note.deleted_at !== null;
    report.skippedTrashed = candidates.filter(trashed).length;
    const picked = candidates.filter((note) => !trashed(note));
    const idsOf = (scope: BackupScope) =>
        new Set(picked.filter((note) => scopeOf(note) === scope).map((note) => note.id));
    const normalIds = idsOf('normal');
    const vaultIds = deps.vault ? idsOf('vault') : new Set<string>();
    if (!deps.vault) report.skippedVault = picked.length - normalIds.size;

    let done = 0;
    const total = normalIds.size + vaultIds.size;
    request.onProgress?.(0, total);
    const tick = () => request.onProgress?.(++done, total);

    // 附件：笔记引用的附件可能已经被回收，文件还在的话把记录补回来。每个附件只试一次
    const attachmentOk = new Map<string, boolean>();
    const ensureAttachments = async (noteId: string, vault: VaultRestoreTarget | null): Promise<string[]> => {
        const usable: string[] = [];
        for (const id of index.references.get(noteId) ?? []) {
            let ok = attachmentOk.get(id);
            if (ok === undefined) {
                const meta = index.attachments.get(id);
                try {
                    if (!meta) throw new Error('The backup has no record of this attachment');
                    const body = vault
                        ? toVaultRestoreBody(meta, await vault.sealAttachment(meta))
                        : toRestoreBody(meta);
                    await deps.attachments.restore(id, body);
                    ok = true;
                } catch {
                    ok = false;
                    const name = meta && vault ? await vault.attachmentName(meta).catch(() => null) : meta?.name;
                    report.missingAttachments.push(name || id);
                }
                attachmentOk.set(id, ok);
            }
            if (ok) usable.push(id);
        }
        return usable;
    };

    /** 写进一边：整体恢复时先建文件夹，再写笔记 */
    async function restoreScope(
        target: RestoreTarget,
        vault: VaultRestoreTarget | null,
        ids: Set<string>,
        counts: ScopeCounts,
    ): Promise<void> {
        // ---- 文件夹：只有整体恢复才动。备份里的 id → 现在可以用的 id
        const folderIds = new Map<string, string>();
        if (whole) {
            for (const folder of aliveFolders(index, vault ? 'vault' : 'normal')) {
                const name = vault ? vault.folderName(folder) : (folder.name ?? '');
                const parentId = folder.parent_id === null ? null : (folderIds.get(folder.parent_id) ?? null);
                const body = {
                    mutation_id: deps.newMutationId(),
                    name,
                    parent_id: parentId,
                    sort_key: folder.sort_key,
                };
                try {
                    try {
                        await target.folders.put(folder.id, body);
                        folderIds.set(folder.id, folder.id);
                    } catch (error) {
                        if (!isGone(error)) throw error;
                        // 这个文件夹被彻底删除过，原来的 id 不能再用
                        const id = deps.newId();
                        await target.folders.put(id, { ...body, mutation_id: deps.newMutationId() });
                        folderIds.set(folder.id, id);
                    }
                    counts.folders++;
                } catch (error) {
                    report.failed.push({ title: name, reason: deps.describeError(error) });
                }
            }
        }
        /** 笔记放进哪个文件夹：整体恢复用上面建好的；只恢复几篇时，原来的文件夹还在就放回去，否则放在根下 */
        const folderFor = (id: string | null): string | null => {
            if (id === null) return null;
            if (whole) return folderIds.get(id) ?? null;
            return target.folderAlive(id) ? id : null;
        };

        for await (const note of readNotes(request.read, index, ids)) {
            let title = note.title ?? '';
            try {
                const plain = vault ? await vault.openNote(note) : plainOf(note);
                title = plain.title;
                const content = {
                    format: plain.format,
                    doc: plain.doc,
                    markdown: plain.markdown,
                    excerpt: plain.excerpt,
                    schema_version: note.schema_version,
                    attachment_ids: await ensureAttachments(note.id, vault),
                    updated_at: note.updated_at,
                };
                const folderId = folderFor(note.folder_id);
                const create = (id: string, noteTitle: string) =>
                    target.notes.create({
                        mutation_id: deps.newMutationId(),
                        id,
                        folder_id: folderId,
                        title: noteTitle,
                        pinned: note.pinned === 1,
                        ...content,
                    });

                const current = mode === 'overwrite' ? target.currentNote(note.id) : undefined;
                if (mode === 'copy') {
                    await create(deps.newId(), `${title}${deps.copySuffix}`);
                    counts.copies++;
                } else if (current) {
                    const save = (base: number) =>
                        target.notes.saveContent(note.id, {
                            mutation_id: deps.newMutationId(),
                            base_content_version: base,
                            ...content,
                        });
                    try {
                        await save(current.content_version);
                    } catch (error) {
                        // 本机记的版本落后了（别的设备刚改过）：以服务端的最新版本为基准再覆盖一次
                        const latest =
                            isApiError(error) && error.code === 'conflict'
                                ? (error.details.note as Note | undefined)
                                : undefined;
                        if (!latest) throw error;
                        await save(latest.content_version);
                    }
                    if (current.deleted_at !== null) await target.notes.restore('note', note.id);
                    await target.notes.patch(note.id, {
                        mutation_id: deps.newMutationId(),
                        title,
                        folder_id: folderId,
                        pinned: note.pinned === 1,
                    });
                    counts.restored++;
                } else {
                    try {
                        await create(note.id, title);
                        counts.restored++;
                    } catch (error) {
                        if (!isGone(error)) throw error;
                        // 这篇笔记被彻底删除过，原来的 id 不能再用：换一个新的
                        await create(deps.newId(), title);
                        counts.copies++;
                    }
                }
            } catch (error) {
                report.failed.push({ title, reason: deps.describeError(error) });
            }
            tick();
        }
    }

    await restoreScope(deps.normal, null, normalIds, report);
    if (deps.vault) await restoreScope(deps.vault, deps.vault, vaultIds, report.vault);
    return report;
}
