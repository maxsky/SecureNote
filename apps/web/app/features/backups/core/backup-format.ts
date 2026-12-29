// 备份的内容：清单，和每行一条记录的分段（docs/16-deployment.md 第 8.5 节）。
// 这里把它们读成浏览和恢复用得上的形状。
//
// 格式 2 起，清单里带着私密笔记本的 vk_id、盐、KDF 参数和两个必备的密钥槽（同加密导出），
// 备份之后重建过私密笔记本时，用备份时的二级密码或恢复密钥还能解开里面的私密条目。格式 1 没有这些。
// 格式 3 起，最后几段是验证码器的条目（type 是 otp_item，原样的密文）。网页碰不到验证码器，读目录时跳过它们；
// 要恢复验证码器，由服务端原样写回（POST /backups/{id}/otp-restore）。
import type { KdfParams, Keyslot } from '@securenote/api-contract';

/** 这个版本读得懂的最新格式 */
export const BACKUP_FORMAT = 3;

/** 清单里私密笔记本的密钥材料：都是密文或公开的参数 */
export interface BackupVaultKeys {
    params: { vk_id: string; kdf_salt: string; kdf: KdfParams };
    keyslots: Keyslot[];
}

export interface BackupManifest {
    kind: string;
    format: number;
    backup_id: string;
    instance_id: string | null;
    started_at: number;
    completed_at: number;
    chunks: string[];
    /** otp_items 是格式 3 起才有的 */
    counts: { folders: number; notes: number; attachments: number; references: number; otp_items?: number };
    /** 格式 2 起才有；备份时还没有创建私密笔记本时为 null */
    vault?: BackupVaultKeys | null;
    /**
     * 格式 3 起才有；备份时没有启用验证码器时为 null。网页用它判断这份备份里有没有验证码器；
     * rekeyed_at 是备份时最近一次换恢复密钥的时间（没换过时为 null），写回的就是那时的密钥
     */
    otp?: { otp_id: string; items: number; rekeyed_at?: number | null } | null;
}

/** 私密条目的密文。普通条目的这几项都是 null */
export interface BackupSealed {
    meta_enc: string | null;
    wrapped_dek: string | null;
}

export interface BackupFolder {
    type: 'folder';
    id: string;
    scope: string;
    parent_id: string | null;
    name: string | null;
    sort_key: string;
    created_at: number;
    updated_at: number;
    deleted_at: number | null;
    vault?: BackupSealed;
}

/** 笔记的元数据。正文不在这里：浏览一份备份时不把所有正文都留在内存里 */
export interface BackupNoteMeta {
    type: 'note';
    id: string;
    scope: string;
    folder_id: string | null;
    title: string | null;
    excerpt: string | null;
    format: string;
    pinned: number;
    schema_version: number;
    content_version: number;
    created_at: number;
    updated_at: number;
    deleted_at: number | null;
    vault?: BackupSealed;
    /** 这篇笔记在哪个分段里，恢复时回去读正文 */
    chunk: string;
}

export interface BackupNote extends Omit<BackupNoteMeta, 'chunk'> {
    content: { doc: string | null; markdown: string | null; content_enc?: string | null };
}

export interface BackupAttachment {
    type: 'attachment';
    id: string;
    scope: string;
    kind: 'image' | 'video' | 'audio' | 'file';
    size: number;
    name: string | null;
    mime: string | null;
    width: number | null;
    height: number | null;
    duration_ms: number | null;
    sha256: string | null;
    created_at: number;
    vault?: BackupSealed & { nonce_prefix: string | null };
}

/** 一份备份的目录：除了正文之外的全部内容。 */
export interface BackupIndex {
    manifest: BackupManifest;
    folders: BackupFolder[];
    notes: BackupNoteMeta[];
    attachments: Map<string, BackupAttachment>;
    /** 笔记 id → 它引用的附件 id */
    references: Map<string, string[]>;
}

export type ReadFile = (name: string) => Promise<string>;

export type BackupScope = 'normal' | 'vault';

/** 条目在哪一边。不认识的作用域按私密的处理：宁可要求解锁，也不把密文当明文写进普通区 */
export const scopeOf = (item: { scope: string }): BackupScope => (item.scope === 'normal' ? 'normal' : 'vault');

/** 逐行解析一个分段。空行跳过；解析不了的行说明备份损坏，直接报错而不是悄悄丢掉。 */
export function parseChunk(text: string): Record<string, unknown>[] {
    const records: Record<string, unknown>[] = [];
    for (const line of text.split('\n')) {
        if (line.trim() === '') continue;
        records.push(JSON.parse(line) as Record<string, unknown>);
    }
    return records;
}

export function parseManifest(text: string): BackupManifest {
    const manifest = JSON.parse(text) as Partial<BackupManifest>;
    if (manifest.kind !== 'securenote-backup' || !Array.isArray(manifest.chunks)) {
        throw new Error('Not a SecureNote backup');
    }
    if ((manifest.format ?? 0) > BACKUP_FORMAT) throw new Error('This backup was made by a newer version');
    return manifest as BackupManifest;
}

/** 读出一份备份的目录。要把每个分段都读一遍，onProgress 报告读到第几个。 */
export async function loadBackupIndex(
    read: ReadFile,
    onProgress?: (done: number, total: number) => void,
): Promise<BackupIndex> {
    const manifest = parseManifest(await read('manifest.json'));
    const index: BackupIndex = { manifest, folders: [], notes: [], attachments: new Map(), references: new Map() };
    for (const [position, chunk] of manifest.chunks.entries()) {
        for (const record of parseChunk(await read(chunk))) {
            if (record.type === 'folder') index.folders.push(record as unknown as BackupFolder);
            else if (record.type === 'note') {
                // 正文不留在目录里
                const meta = { ...(record as unknown as BackupNote), chunk } as BackupNoteMeta & { content?: unknown };
                delete meta.content;
                index.notes.push(meta);
            } else if (record.type === 'attachment') {
                const attachment = record as unknown as BackupAttachment;
                index.attachments.set(attachment.id, attachment);
            } else if (record.type === 'reference') {
                const { note_id: noteId, attachment_id: attachmentId } = record as {
                    note_id: string;
                    attachment_id: string;
                };
                const list = index.references.get(noteId);
                if (list) list.push(attachmentId);
                else index.references.set(noteId, [attachmentId]);
            }
        }
        onProgress?.(position + 1, manifest.chunks.length);
    }
    return index;
}

/** 按分段把选中的笔记连同正文读出来，一个分段只读一次。 */
export async function* readNotes(
    read: ReadFile,
    index: BackupIndex,
    ids: ReadonlySet<string> | null,
): AsyncGenerator<BackupNote> {
    const chunks = [
        ...new Set(index.notes.filter((note) => ids === null || ids.has(note.id)).map((note) => note.chunk)),
    ];
    for (const chunk of chunks) {
        for (const record of parseChunk(await read(chunk))) {
            if (record.type === 'note' && (ids === null || ids.has(record.id as string))) {
                yield record as unknown as BackupNote;
            }
        }
    }
}

/** 备份里某一边（普通区或私密笔记本）「活着」的文件夹：自己和上级都不在回收站里。 */
export function aliveFolders(index: BackupIndex, scope: BackupScope = 'normal'): BackupFolder[] {
    const byId = new Map(
        index.folders.filter((folder) => scopeOf(folder) === scope).map((folder) => [folder.id, folder]),
    );
    const alive = (folder: BackupFolder, depth = 0): boolean => {
        if (folder.deleted_at !== null || depth > 32) return false;
        if (folder.parent_id === null) return true;
        const parent = byId.get(folder.parent_id);
        return parent !== undefined && alive(parent, depth + 1);
    };
    const depthOf = (folder: BackupFolder): number => {
        let depth = 0;
        for (let at = folder; at.parent_id !== null && depth < 32; depth++) at = byId.get(at.parent_id)!;
        return depth;
    };
    // 上级排在前面，恢复时先建上级
    return [...byId.values()].filter((folder) => alive(folder)).sort((a, b) => depthOf(a) - depthOf(b));
}
