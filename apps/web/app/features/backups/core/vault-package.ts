// 导出包里的私密笔记本（docs/16-deployment.md 第 8.1 节）。两种方式：
//
// - 加密导出：密文和密钥槽原样写进 vault/ 下。包本身是安全的，打开它需要二级密码或恢复密钥。
// - 明文导出：解密后的内容按和普通区相同的布局写在 vault/ 下（用 export.ts 的 writeLibrary）。
//
// 导入时，两种方式都先变成一个「读出来就是明文」的包，再交给 import.ts 的 importPackage 写进目标实例的
// 私密笔记本（由调用方提供会加密的写入函数）。加密导出的密文绑定着原来的实例 id，所以必须解开再重新加密，
// 不能原样搬过去。
//
// 这个文件引入了 libsodium，只能由私密笔记本的代码按需加载。
import type {
    Keyslot,
    KdfParams,
    VaultAttachment,
    VaultFolder,
    VaultKeyExport,
    VaultNote,
    VaultNoteContent,
} from '@securenote/api-contract';
import {
    DecryptError,
    deriveRecoveryKeys,
    ENVELOPE_KIND,
    envelopeFromText,
    openJson,
    unwrapDek,
    unwrapVaultKey,
} from '@securenote/crypto';
import {
    openAttachment,
    openFile,
    type VaultAttachmentMeta,
    type VaultContext,
} from '../../attachments/core/vault-attachments';
import type { ZipWriter } from '../../../utils/helper/zip';
import { EXPORT_KIND, type ExportedNote, type ExportManifest, type ExportProgress } from './export';
import { EXPORT_FORMAT_VERSION, safeName } from './export-zip';
import type { PackageReader } from './import';

export const VAULT_PACKAGE_KIND = 'securenote-vault';

/** vault/vault.json：解开这份密文需要的东西。都是密文或公开的参数。 */
export interface VaultPackageKeys {
    kind: string;
    format: number;
    /** 密文绑定的实例 id */
    instance_id: string;
    params: { vk_id: string; kdf_salt: string; kdf: KdfParams };
    keyslots: Keyslot[];
}

/** 加密导出时读密文的地方。正式的实现走同步接口的私密流。 */
export interface VaultCipherSource {
    pull(): Promise<{ folders: VaultFolder[]; notes: VaultNote[]; attachments: VaultAttachment[] }>;
    contents(ids: string[]): Promise<VaultNoteContent[]>;
    /** 附件的密文。取不到时返回 null */
    file(id: string): Promise<Blob | null>;
    thumb(id: string): Promise<Blob | null>;
    /** 盐、参数和两个必备的密钥槽 */
    keys(): Promise<VaultKeyExport>;
}

export interface VaultExportReport {
    folders: number;
    notes: number;
    attachments: number;
    /** 文件取不到的附件的 id */
    missingAttachments: string[];
}

const CONTENT_BATCH = 50;
const json = (value: unknown): string => JSON.stringify(value, null, 2);

/** 加密导出：把密文和密钥槽原样写进包里。 */
export async function writeEncryptedVault(
    zip: ZipWriter,
    source: VaultCipherSource,
    options: { instanceId: string; includeAttachments: boolean; onProgress?(progress: ExportProgress): void },
): Promise<VaultExportReport> {
    const [{ folders, notes, attachments }, keys] = await Promise.all([source.pull(), source.keys()]);
    const report: VaultExportReport = {
        folders: folders.length,
        notes: notes.length,
        attachments: attachments.length,
        missingAttachments: [],
    };
    const header: VaultPackageKeys = {
        kind: VAULT_PACKAGE_KIND,
        format: EXPORT_FORMAT_VERSION,
        instance_id: options.instanceId,
        params: { vk_id: keys.params.vk_id, kdf_salt: keys.params.kdf_salt, kdf: keys.params.kdf },
        keyslots: keys.keyslots,
    };
    zip.add('vault/vault.json', json(header));
    zip.add('vault/folders.json', json(folders.map((folder) => ({ ...folder, change_seq: undefined }))));
    zip.add(
        'vault/attachments.json',
        json(attachments.map((item) => ({ ...item, change_seq: undefined, status: undefined }))),
    );

    let done = 0;
    for (let at = 0; at < notes.length; at += CONTENT_BATCH) {
        const batch = notes.slice(at, at + CONTENT_BATCH);
        const contents = new Map((await source.contents(batch.map((note) => note.id))).map((c) => [c.id, c]));
        for (const note of batch) {
            const content = contents.get(note.id);
            if (content) {
                zip.add(
                    `vault/notes/${note.id}.json`,
                    json({
                        ...note,
                        change_seq: undefined,
                        // 修订号是密文的附加认证数据的一部分，以正文那一刻的为准
                        format: content.format,
                        schema_version: content.schema_version,
                        content_version: content.content_version,
                        content_enc: content.content_enc,
                    }),
                );
            } else {
                report.notes--;
            }
            options.onProgress?.({ stage: 'notes', done: ++done, total: notes.length });
        }
    }

    if (options.includeAttachments) {
        let fetched = 0;
        for (const attachment of attachments) {
            const body = await source.file(attachment.id).catch(() => null);
            if (body) {
                await zip.addBlob(`vault/attachments/${attachment.id}.bin`, body);
                if (attachment.has_thumb) {
                    const thumb = await source.thumb(attachment.id).catch(() => null);
                    if (thumb) await zip.addBlob(`vault/attachments/${attachment.id}.thumb`, thumb);
                }
            } else {
                report.missingAttachments.push(attachment.id);
            }
            options.onProgress?.({ stage: 'attachments', done: ++fetched, total: attachments.length });
        }
    }
    return report;
}

// ---------------------------------------------------------------- 导入：把包里的私密部分读成明文

/** 导出包里的私密笔记本是什么形态。 */
export function vaultPartOf(reader: PackageReader): 'none' | 'encrypted' | 'plain' {
    if (reader.find('vault/vault.json')) return 'encrypted';
    return reader.find('vault/folders.json') ? 'plain' : 'none';
}

const manifestOf = (counts: ExportManifest['counts'], attachmentsIncluded: boolean): string =>
    json({
        kind: EXPORT_KIND,
        format: EXPORT_FORMAT_VERSION,
        source: 'app',
        instance_id: null,
        exported_at: 0,
        counts,
        attachments_included: attachmentsIncluded,
        vault: 'none',
    } satisfies ExportManifest);

/**
 * 明文导出的私密部分：就是 vault/ 下的一份和普通区布局相同的内容。
 * 返回一个只看得到这一部分的读取器，路径去掉了 vault/ 前缀。
 */
export function plainVaultReader(reader: PackageReader): PackageReader {
    const prefix = 'vault/';
    const entries = reader.entries
        .filter((entry) => entry.path.startsWith(prefix))
        .map((entry) => ({ path: entry.path.slice(prefix.length), size: entry.size }));
    const manifest = manifestOf(
        { folders: 0, notes: 0, attachments: 0 },
        entries.some((entry) => entry.path.startsWith('attachments/')),
    );
    entries.push({ path: 'manifest.json', size: manifest.length });
    const original = (path: string) => reader.find(prefix + path)!;
    return {
        entries,
        find: (path) => entries.find((entry) => entry.path === path),
        text: (entry) =>
            entry.path === 'manifest.json' ? Promise.resolve(manifest) : reader.text(original(entry.path)),
        blob: (entry) => reader.blob(original(entry.path)),
    };
}

/** 二级密码或恢复密钥不对：包里的密钥槽解不开。 */
export class WrongVaultSecretError extends Error {
    constructor() {
        super('Incorrect vault password or recovery key');
        this.name = 'WrongVaultSecretError';
    }
}

/**
 * 包里的私密部分有问题：没有、是更新的版本导出的、没有这种方式的密钥槽、缺文件。
 * 界面按 problem 显示对应语言的说明（TRANSFER_TEXT.vault.packageErrors），message 只是调试信息
 */
export type VaultPackageProblem = 'no_vault' | 'newer' | 'no_slot' | 'missing_file';

export class VaultPackageError extends Error {
    constructor(
        readonly problem: VaultPackageProblem,
        detail = '',
    ) {
        super(`vault package: ${problem}${detail ? ` (${detail})` : ''}`);
        this.name = 'VaultPackageError';
    }
}

export type VaultSecret = { password: string } | { recoveryKey: Uint8Array };

/** 由二级密码派生密钥。耗时，正式的实现放在 Web Worker 里。 */
export type DerivePasswordKek = (password: string, salt: string, kdf: KdfParams) => Promise<Uint8Array>;

/**
 * 用导出时的二级密码（或恢复密钥）解开包里的 Vault Key。
 * 得到的是「原来那个实例」的上下文：包里的每一条密文都绑定着它。
 */
export async function unlockVaultPackage(
    reader: PackageReader,
    secret: VaultSecret,
    derivePasswordKek: DerivePasswordKek,
): Promise<VaultContext> {
    const entry = reader.find('vault/vault.json');
    if (!entry) throw new VaultPackageError('no_vault');
    const keys = JSON.parse(await reader.text(entry)) as VaultPackageKeys;
    if (keys.kind !== VAULT_PACKAGE_KIND || keys.format > EXPORT_FORMAT_VERSION) {
        throw new VaultPackageError('newer');
    }
    return unlockVaultKeys(keys, secret, derivePasswordKek);
}

/**
 * 用当时的二级密码（或恢复密钥）解开一组密钥槽里的 Vault Key：加密导出的包、备份的清单都用它。
 * 没有这种方式的密钥槽时抛出 VaultPackageError('no_slot')，解不开时抛出 WrongVaultSecretError。
 */
export async function unlockVaultKeys(
    keys: Pick<VaultPackageKeys, 'instance_id' | 'params' | 'keyslots'>,
    secret: VaultSecret,
    derivePasswordKek: DerivePasswordKek,
): Promise<VaultContext> {
    const kind = 'password' in secret ? 'password' : 'recovery';
    const slot = keys.keyslots.find((item) => item.kind === kind);
    if (!slot) throw new VaultPackageError('no_slot');

    const kek =
        'password' in secret
            ? await derivePasswordKek(secret.password, keys.params.kdf_salt, keys.params.kdf)
            : (await deriveRecoveryKeys(secret.recoveryKey)).kek;
    try {
        const vaultKey = await unwrapVaultKey(kek, envelopeFromText(slot.wrapped_vk), {
            instanceId: keys.instance_id,
            vkId: keys.params.vk_id,
            slotId: slot.id,
        });
        return { vaultKey, instanceId: keys.instance_id, vkId: keys.params.vk_id };
    } catch (error) {
        if (error instanceof DecryptError) throw new WrongVaultSecretError();
        throw error;
    } finally {
        kek.fill(0);
    }
}

type PackedNote = VaultNote & { content_enc: string };

export interface DecryptedVault {
    reader: PackageReader;
    /** 解不开的条目（密文损坏）。它们不会出现在 reader 里 */
    undecryptable: number;
}

/**
 * 把加密导出的私密部分读成明文：返回一个读取器，读出来的内容和普通区的导出包布局相同，
 * 文件夹名、附件的元数据在这里就解开，笔记和附件的内容读到的时候才解。
 */
export async function decryptVaultPackage(
    reader: PackageReader,
    context: VaultContext,
    attachmentIds: (format: string, doc: unknown, markdown: string) => string[],
): Promise<DecryptedVault> {
    const readJson = async <T>(path: string, fallback: T): Promise<T> => {
        const entry = reader.find(path);
        return entry ? (JSON.parse(await reader.text(entry)) as T) : fallback;
    };
    const aadOf = (id: string) => ({ instanceId: context.instanceId, vkId: context.vkId, itemId: id });
    let undecryptable = 0;

    // ---- 文件夹
    const folders: Record<string, unknown>[] = [];
    for (const folder of await readJson<VaultFolder[]>('vault/folders.json', [])) {
        try {
            const dek = await unwrapDek(context.vaultKey, envelopeFromText(folder.wrapped_dek), aadOf(folder.id));
            const meta = await openJson<{ name?: string }>(
                ENVELOPE_KIND.folderMeta,
                dek,
                envelopeFromText(folder.meta_enc),
                aadOf(folder.id),
            );
            folders.push({
                type: 'folder',
                scope: 'vault',
                id: folder.id,
                parent_id: folder.parent_id,
                name: meta.name ?? '',
                sort_key: folder.sort_key,
                created_at: folder.created_at,
                updated_at: folder.updated_at,
                deleted_at: folder.deleted_at,
            });
        } catch {
            undecryptable++;
        }
    }

    // ---- 附件：元数据现在解开，文件内容用到时才解
    const opened = new Map<string, Awaited<ReturnType<typeof openAttachment>>>();
    const attachments: (VaultAttachmentMeta & { type: 'attachment'; id: string })[] = [];
    for (const item of await readJson<VaultAttachment[]>('vault/attachments.json', [])) {
        try {
            const attachment = await openAttachment(context, item);
            opened.set(item.id, attachment);
            attachments.push({ type: 'attachment', id: item.id, ...attachment.meta });
        } catch {
            undecryptable++;
        }
    }

    // ---- 这个读取器里有哪些文件
    const texts = new Map<string, string>([
        ['folders.json', json(folders)],
        ['attachments.json', json(attachments)],
    ]);
    const entries: { path: string; size: number }[] = [];
    const notes = new Map<string, string>();
    for (const entry of reader.entries) {
        const match = /^vault\/notes\/([^/]+)\.json$/.exec(entry.path);
        if (match) {
            notes.set(`notes/${match[1]}.json`, entry.path);
            entries.push({ path: `notes/${match[1]}.json`, size: entry.size });
        }
    }
    const files = new Map<string, string>();
    for (const [id, attachment] of opened) {
        if (!reader.find(`vault/attachments/${id}.bin`)) continue;
        const path = `attachments/${id}/${safeName(attachment.meta.name, 'file')}`;
        files.set(path, id);
        entries.push({ path, size: attachment.meta.size });
    }
    texts.set(
        'manifest.json',
        manifestOf({ folders: folders.length, notes: notes.size, attachments: attachments.length }, files.size > 0),
    );
    for (const [path, text] of texts) entries.push({ path, size: text.length });

    const openNote = async (path: string): Promise<string> => {
        const packed = JSON.parse(await reader.text(reader.find(path)!)) as PackedNote;
        const aad = aadOf(packed.id);
        const dek = await unwrapDek(context.vaultKey, envelopeFromText(packed.wrapped_dek), aad);
        const meta = await openJson<{ title?: string; excerpt?: string }>(
            ENVELOPE_KIND.noteMeta,
            dek,
            envelopeFromText(packed.meta_enc),
            aad,
        );
        const content = await openJson<{ format: string; doc?: unknown; markdown?: string }>(
            ENVELOPE_KIND.noteContent,
            dek,
            envelopeFromText(packed.content_enc),
            { ...aad, revision: packed.content_version },
        );
        const doc = content.format === 'rich' ? (content.doc ?? null) : null;
        const markdown = content.markdown ?? '';
        const note: ExportedNote = {
            type: 'note',
            id: packed.id,
            scope: 'vault',
            folder_id: packed.folder_id,
            title: meta.title ?? '',
            excerpt: meta.excerpt ?? '',
            format: content.format,
            pinned: packed.pinned,
            schema_version: packed.schema_version,
            created_at: packed.created_at,
            updated_at: packed.updated_at,
            deleted_at: packed.deleted_at,
            attachment_ids: attachmentIds(content.format, doc, markdown),
            doc,
            markdown,
        };
        return json(note);
    };

    return {
        undecryptable,
        reader: {
            entries,
            find: (path) => entries.find((entry) => entry.path === path),
            text: (entry) => {
                const ready = texts.get(entry.path);
                if (ready !== undefined) return Promise.resolve(ready);
                const source = notes.get(entry.path);
                if (!source) return Promise.reject(new VaultPackageError('missing_file', entry.path));
                return openNote(source);
            },
            blob: async (entry) => {
                const id = files.get(entry.path);
                const attachment = id === undefined ? undefined : opened.get(id);
                if (!attachment) throw new VaultPackageError('missing_file', entry.path);
                const cipher = await reader.blob(reader.find(`vault/attachments/${attachment.id}.bin`)!);
                return openFile(context, attachment, cipher);
            },
        },
    };
}
