// 导出与导入里私密笔记本的那一部分（docs/16-deployment.md 第 8.1 节）：把 vault-package.ts 的读写
// 接到此刻解锁着的私密笔记本上。
//
//   加密导出：私密流的密文原样拉下来，连同盐、参数和密钥槽写进包里
//   明文导出：用内存里解密后的那一份，按和普通区相同的布局写在 vault/ 下
//   导入：    包里的私密部分读成明文（加密的要先用导出时的二级密码或恢复密钥解开），
//             再用现在这个实例的 Vault Key 重新加密写进去：写入、上传都换成会加密的那一套
//
// vault-package.ts 带着 libsodium，这里用到时才加载它。
import type {
    Attachment,
    Mutation,
    MutationResult,
    NoteContent,
    VaultAttachment,
    VaultFolder,
    VaultKeyExport,
    VaultNote,
    VaultNoteContent,
} from '@securenote/api-contract';
import { downloadFile } from '../../attachments/core/attachments.gateway';
import { kindOf } from '../../attachments/core/upload';
import type { VaultFiles } from '../../vault/core/vault-files';
import type { VaultLibrary } from '../../vault/core/vault-library';
import type { VaultStreamApi } from '../../vault/core/vault.api';
import type { ZipWriter } from '../../../utils/helper/zip';
import type { ExportOptions, ExportProgress, ExportSource, LibraryOptions } from './export';
import { writeLibrary } from './export';
import type { ImportDeps } from './import';
import type { DerivePasswordKek, VaultCipherSource } from './vault-package';

/** 一次拉取最多翻多少页（每页约 500 行）。防止意外的死循环 */
const MAX_PAGES = 2000;

// ---------------------------------------------------------------- 导出

/** 密文的数据源：私密流从头拉到底，正文和附件按需取。keys 是已经取到的盐、参数和密钥槽。 */
export function vaultCipherSource(
    stream: Pick<VaultStreamApi, 'changes' | 'contents'>,
    download: (id: string, variant: 'body' | 'thumb') => Promise<Blob>,
    keys: VaultKeyExport,
): VaultCipherSource {
    return {
        async pull() {
            const folders = new Map<string, VaultFolder>();
            const notes = new Map<string, VaultNote>();
            const attachments = new Map<string, VaultAttachment>();
            let cursor = 0;
            for (let page = 0; page < MAX_PAGES; page++) {
                const changes = await stream.changes(cursor);
                for (const item of changes.vault_folders) folders.set(item.id, item);
                for (const item of changes.vault_notes) notes.set(item.id, item);
                for (const item of changes.vault_attachments) attachments.set(item.id, item);
                // 翻页的过程中被彻底删除的
                for (const gone of changes.deleted) {
                    if (gone.type === 'folder') folders.delete(gone.id);
                    else if (gone.type === 'note') notes.delete(gone.id);
                    else attachments.delete(gone.id);
                }
                cursor = changes.next_cursor;
                if (!changes.has_more) break;
            }
            return {
                folders: [...folders.values()],
                notes: [...notes.values()],
                attachments: [...attachments.values()],
            };
        },
        async contents(ids) {
            const out: VaultNoteContent[] = [];
            let remaining = ids;
            while (remaining.length > 0) {
                const page = await stream.contents(remaining);
                out.push(...page.vault_contents);
                // 一篇都没给还说有剩下的：不应该发生，避免死循环
                if (page.vault_contents.length === 0) break;
                remaining = page.remaining_ids;
            }
            return out;
        },
        file: (id) => download(id, 'body').catch(() => null),
        thumb: (id) => download(id, 'thumb').catch(() => null),
        keys: async () => keys,
    };
}

/** 明文的数据源：内存里解密后的那一份。解不开的条目不在里面。 */
export function vaultPlainSource(
    library: Pick<VaultLibrary, 'snapshot' | 'notes'>,
    files: Pick<VaultFiles, 'info' | 'blob'>,
): ExportSource {
    return {
        async pull() {
            const { folders, notes, attachments: sealed } = library.snapshot();
            const attachments: Attachment[] = [];
            for (const item of sealed) {
                // 元数据解不开的附件导不出来：它的文件名和类型都不知道
                const meta = await files.info(item.id).catch(() => null);
                if (!meta) continue;
                attachments.push({
                    id: item.id,
                    kind: kindOf(meta.mime),
                    status: 'committed',
                    size: meta.size,
                    name: meta.name,
                    mime: meta.mime,
                    width: meta.width,
                    height: meta.height,
                    duration_ms: meta.duration,
                    sha256: null,
                    has_thumb: item.has_thumb,
                    created_at: item.created_at,
                    change_seq: item.change_seq,
                });
            }
            return { folders, notes, attachments };
        },
        async contents(ids) {
            const out: NoteContent[] = [];
            for (const id of ids) {
                // 正文解不开、或者刚被彻底删除的：不导出
                const detail = await library.notes.get(id).catch(() => null);
                if (!detail) continue;
                out.push({
                    id,
                    format: detail.note.format,
                    schema_version: detail.note.schema_version,
                    content_version: detail.note.content_version,
                    doc: detail.doc,
                    markdown: detail.markdown,
                });
            }
            return out;
        },
        file: (id) => files.blob(id),
    };
}

/** 导出时私密部分写了多少。 */
export interface VaultExportSummary {
    notes: number;
    /** 文件取不到的附件个数 */
    missingAttachments: number;
}

export interface VaultExportContext {
    library: Pick<VaultLibrary, 'snapshot' | 'notes'>;
    files: Pick<VaultFiles, 'info' | 'blob'>;
    stream: Pick<VaultStreamApi, 'changes' | 'contents'>;
    instanceId: string;
    includeAttachments: boolean;
    /** 加密导出要带走的密钥材料（GET /vault/keyslots，要求再次验证）。明文导出不需要 */
    keys: VaultKeyExport | null;
    libraryOptions: Pick<LibraryOptions, 'untitled' | 'trashName' | 'attachmentIds'>;
    onProgress?(progress: ExportProgress): void;
}

/**
 * buildExport 的 vault 选项。summary() 在导出完成之后给出私密部分的数量。
 */
export function vaultExportOption(
    mode: 'encrypted' | 'plain',
    context: VaultExportContext,
): { option: NonNullable<ExportOptions['vault']>; summary(): VaultExportSummary | null } {
    let summary: VaultExportSummary | null = null;
    const write = async (zip: ZipWriter): Promise<void> => {
        if (mode === 'plain') {
            const report = await writeLibrary(
                zip,
                'vault/',
                'vault',
                vaultPlainSource(context.library, context.files),
                {
                    ...context.libraryOptions,
                    includeAttachments: context.includeAttachments,
                    onProgress: context.onProgress,
                },
            );
            summary = { notes: report.notes, missingAttachments: report.missingAttachments.length };
            return;
        }
        if (!context.keys) throw new Error('An encrypted export needs key slots');
        const { writeEncryptedVault } = await import('./vault-package');
        const report = await writeEncryptedVault(
            zip,
            vaultCipherSource(context.stream, (id, variant) => downloadFile(id, variant), context.keys),
            {
                instanceId: context.instanceId,
                includeAttachments: context.includeAttachments,
                onProgress: context.onProgress,
            },
        );
        summary = { notes: report.notes, missingAttachments: report.missingAttachments.length };
    };
    return { option: { mode, write }, summary: () => summary };
}

// ---------------------------------------------------------------- 导入

/** 由二级密码派生包里的密钥槽要用的 KEK。Argon2id 在 Web Worker 里算 */
export type DeriveVaultKeys = (...args: Parameters<DerivePasswordKek>) => Promise<{ kek: Uint8Array; auth: string }>;

export const passwordKekWith =
    (derive: DeriveVaultKeys): DerivePasswordKek =>
    async (password, salt, kdf) =>
        (await derive(password, salt, kdf)).kek;

const OK: Omit<MutationResult, 'mutation_id'> = {
    status: 'ok',
    change_seq: null,
    content_version: null,
    has_more: false,
};

/**
 * 把导入的变更写进私密笔记本：importPackage 给出的是明文的 folder.put 和 note.create，
 * 这里交给私密笔记本的数据源加密之后推送。被拒绝时数据源抛出对应的错误，由 importPackage 记进报告。
 */
export function vaultImportPush(
    library: Pick<VaultLibrary, 'importFolder' | 'importNote'>,
): (mutation: Mutation) => Promise<MutationResult> {
    return async (mutation) => {
        if (mutation.type === 'folder.put') {
            await library.importFolder(mutation.id, {
                mutation_id: mutation.mutation_id,
                name: mutation.name,
                parent_id: mutation.parent_id,
                sort_key: mutation.sort_key,
                created_at: mutation.created_at,
                updated_at: mutation.updated_at,
            });
        } else if (mutation.type === 'note.create') {
            await library.importNote({
                mutation_id: mutation.mutation_id,
                id: mutation.id,
                folder_id: mutation.folder_id ?? null,
                title: mutation.title ?? '',
                pinned: mutation.pinned ?? false,
                format: mutation.format ?? 'markdown',
                doc: mutation.doc ?? null,
                markdown: mutation.markdown ?? '',
                excerpt: mutation.excerpt ?? '',
                schema_version: mutation.schema_version ?? 0,
                attachment_ids: mutation.attachment_ids,
                created_at: mutation.created_at,
                updated_at: mutation.updated_at,
            });
        } else {
            throw new Error(`Import never produces this mutation: ${mutation.type}`);
        }
        return { ...OK, mutation_id: mutation.mutation_id };
    };
}

/** 写进私密笔记本用的那一套依赖：推送和上传都换成会加密的。其余的和普通区的导入相同。 */
export function vaultImportDeps(
    base: Omit<ImportDeps, 'push' | 'upload'>,
    library: Pick<VaultLibrary, 'importFolder' | 'importNote'>,
    upload: ImportDeps['upload'],
): ImportDeps {
    return { ...base, push: vaultImportPush(library), upload };
}
