// 备份里的私密条目（docs/16-deployment.md 第 8.5 节）：浏览时解开标题，恢复时解开正文，
// 私密附件的密钥换到现在的 Vault Key 下。
//
// 备份里的私密条目和私密流里的一样，是绑定着实例、vk_id、条目 id（正文还有修订号）的密文。
// 恢复时先在这里解开，再交给私密笔记本的数据源用现在的 Vault Key 重新加密写进去（restore.ts），
// 所以备份之后重建过私密笔记本也没关系，只要解得开：
//   - 备份时的 vk_id 和现在的一样：用内存里解锁着的那把 Vault Key
//   - 不一样（备份之后重建过）：格式 2 的清单里有当时的密钥槽，用当时的二级密码或恢复密钥解开
//   - 清单里没有密钥材料（格式 1）：先用现在的试，试不开就是解不开
//
// 这个文件引入了 libsodium，只能在解锁之后按需加载。
import type { AttachmentRestore } from '@securenote/api-contract';
import {
    DecryptError,
    ENVELOPE_KIND,
    envelopeFromText,
    envelopeToText,
    openJson,
    sealJson,
    unwrapDek,
    wrapDek,
} from '@securenote/crypto';
import type { VaultContext } from '../../attachments/core/vault-attachments';
import {
    type BackupAttachment,
    type BackupFolder,
    type BackupIndex,
    type BackupNote,
    type BackupSealed,
    scopeOf,
} from './backup-format';
import type { PlainNote } from './restore';
import { type DerivePasswordKek, unlockVaultKeys, VaultPackageError, type VaultSecret } from './vault-package';

/** 备份里的私密条目怎么解开。 */
export type BackupVaultAccess =
    /** 用现在这把 Vault Key 就能解开 */
    | { status: 'open'; context: VaultContext }
    /** 备份之后重建过私密笔记本：要备份时的二级密码或恢复密钥 */
    | { status: 'needs_secret' }
    /** 重建过，而清单里没有当时的密钥槽（格式 1 的备份）：解不开 */
    | { status: 'unavailable' };

/** 试几个条目：第一个恰好损坏时不至于误判成「解不开」 */
const PROBES = 3;

const aadOf = (context: VaultContext, itemId: string) => ({
    instanceId: context.instanceId,
    vkId: context.vkId,
    itemId,
});

const isRecord = (value: unknown): value is Record<string, unknown> =>
    typeof value === 'object' && value !== null && !Array.isArray(value);

async function unwrapItem(context: VaultContext, id: string, sealed: BackupSealed | undefined): Promise<Uint8Array> {
    if (!sealed?.wrapped_dek) throw new DecryptError();
    return unwrapDek(context.vaultKey, envelopeFromText(sealed.wrapped_dek), aadOf(context, id));
}

/**
 * 这份备份里的私密条目能不能用现在解锁着的 Vault Key 解开。
 * @param current 现在的私密笔记本（vault-library.ts 的 context）
 */
export async function backupVaultAccess(index: BackupIndex, current: VaultContext): Promise<BackupVaultAccess> {
    const context: VaultContext = { ...current, instanceId: index.manifest.instance_id ?? current.instanceId };
    const keys = index.manifest.vault;
    if (keys) {
        return keys.params.vk_id === current.vkId ? { status: 'open', context } : { status: 'needs_secret' };
    }
    // 清单里没有 vk_id：拿几个条目试一下
    const sealed = [...index.folders, ...index.notes].filter((item) => scopeOf(item) === 'vault').slice(0, PROBES);
    for (const item of sealed) {
        try {
            (await unwrapItem(context, item.id, item.vault)).fill(0);
            return { status: 'open', context };
        } catch (error) {
            if (!(error instanceof DecryptError)) throw error;
        }
    }
    return { status: 'unavailable' };
}

/**
 * 用备份时的二级密码或恢复密钥解开清单里的密钥槽。
 * 密码不对时抛出 WrongVaultSecretError；清单里没有密钥材料时抛出 VaultPackageError('no_vault')。
 */
export function unlockBackupVault(
    index: BackupIndex,
    secret: VaultSecret,
    derivePasswordKek: DerivePasswordKek,
): Promise<VaultContext> {
    const { manifest } = index;
    if (!manifest.vault || !manifest.instance_id) return Promise.reject(new VaultPackageError('no_vault'));
    return unlockVaultKeys(
        { instance_id: manifest.instance_id, params: manifest.vault.params, keyslots: manifest.vault.keyslots },
        secret,
        derivePasswordKek,
    );
}

/** 浏览用的私密条目：解开的笔记标题和文件夹名称，以及解不开的笔记。 */
export interface BackupVaultTitles {
    notes: Map<string, { title: string; excerpt: string }>;
    folders: Map<string, string>;
    /** 解不开的笔记的 id：密文损坏了 */
    broken: Set<string>;
}

/** 解开备份里全部私密笔记的标题和私密文件夹的名称。 */
export async function openBackupTitles(index: BackupIndex, context: VaultContext): Promise<BackupVaultTitles> {
    const titles: BackupVaultTitles = { notes: new Map(), folders: new Map(), broken: new Set() };
    for (const folder of index.folders) {
        if (scopeOf(folder) !== 'vault') continue;
        const name = await openFolderName(folder, context).catch(() => null);
        if (name !== null) titles.folders.set(folder.id, name);
    }
    for (const note of index.notes) {
        if (scopeOf(note) !== 'vault') continue;
        try {
            const dek = await unwrapItem(context, note.id, note.vault);
            try {
                titles.notes.set(note.id, await openNoteMeta(note.id, note.vault, dek, context));
            } finally {
                dek.fill(0);
            }
        } catch (error) {
            if (!(error instanceof DecryptError)) throw error;
            titles.broken.add(note.id);
        }
    }
    return titles;
}

async function openFolderName(folder: BackupFolder, context: VaultContext): Promise<string> {
    const dek = await unwrapItem(context, folder.id, folder.vault);
    try {
        const meta = await openJson<unknown>(
            ENVELOPE_KIND.folderMeta,
            dek,
            envelopeFromText(folder.vault?.meta_enc ?? ''),
            aadOf(context, folder.id),
        );
        if (!isRecord(meta) || typeof meta.name !== 'string') throw new DecryptError();
        return meta.name;
    } finally {
        dek.fill(0);
    }
}

async function openNoteMeta(
    id: string,
    sealed: BackupSealed | undefined,
    dek: Uint8Array,
    context: VaultContext,
): Promise<{ title: string; excerpt: string }> {
    if (!sealed?.meta_enc) throw new DecryptError();
    const meta = await openJson<unknown>(
        ENVELOPE_KIND.noteMeta,
        dek,
        envelopeFromText(sealed.meta_enc),
        aadOf(context, id),
    );
    if (!isRecord(meta) || typeof meta.title !== 'string') throw new DecryptError();
    return { title: meta.title, excerpt: typeof meta.excerpt === 'string' ? meta.excerpt : '' };
}

/** 解开备份里的一篇私密笔记：标题、摘要和正文。解不开时抛出 DecryptError。 */
export async function openBackupNote(note: BackupNote, context: VaultContext): Promise<PlainNote> {
    const dek = await unwrapItem(context, note.id, note.vault);
    try {
        const meta = await openNoteMeta(note.id, note.vault, dek, context);
        if (!note.content.content_enc) throw new DecryptError();
        // 修订号是正文保存成功之后的 content_version，备份里这一行的正文和版本号是同一时刻读出来的
        const plain = await openJson<unknown>(
            ENVELOPE_KIND.noteContent,
            dek,
            envelopeFromText(note.content.content_enc),
            { ...aadOf(context, note.id), revision: note.content_version },
        );
        if (!isRecord(plain) || typeof plain.markdown !== 'string') throw new DecryptError();
        // 类型以密文里的为准：那一列是明文，改得动
        if (plain.format === 'rich' && isRecord(plain.doc)) {
            return { ...meta, format: 'rich', doc: JSON.stringify(plain.doc), markdown: plain.markdown };
        }
        if (plain.format === 'markdown') return { ...meta, format: 'markdown', doc: null, markdown: plain.markdown };
        throw new DecryptError();
    } finally {
        dek.fill(0);
    }
}

/** 私密附件的文件名（在元数据的密文里）。解不开时抛出 DecryptError。 */
export async function openBackupAttachmentName(attachment: BackupAttachment, context: VaultContext): Promise<string> {
    const dek = await unwrapItem(context, attachment.id, attachment.vault);
    try {
        const meta = await openJson<unknown>(
            ENVELOPE_KIND.attachmentMeta,
            dek,
            envelopeFromText(attachment.vault?.meta_enc ?? ''),
            aadOf(context, attachment.id),
        );
        if (!isRecord(meta) || typeof meta.name !== 'string') throw new DecryptError();
        return meta.name;
    } finally {
        dek.fill(0);
    }
}

/** 恢复一个私密附件的记录时要交给服务端的密文。 */
export type SealedAttachmentRestore = Required<
    Pick<AttachmentRestore, 'meta_enc' | 'wrapped_dek' | 'nonce_prefix' | 'keep_thumb'>
>;

/**
 * 把备份里一个私密附件的密文换到现在的 Vault Key 下：同一把时原样；不同时（重建过）用备份那把解开它的密钥和元数据，
 * 再用现在的包起来、重新加密。文件的分块不绑定 Vault Key（docs/06-crypto-spec.md 第 6 节），不用动；
 * 缩略图绑定着当时的 vk_id，解不开了，不再要它。解不开时抛出 DecryptError。
 */
export async function resealBackupAttachment(
    attachment: BackupAttachment,
    from: VaultContext,
    to: VaultContext,
): Promise<SealedAttachmentRestore> {
    const sealed = attachment.vault;
    // 文件的分块绑定着实例 id：换了实例（不应该发生，备份只在自己的存储桶里）文件就解不开了
    if (!sealed?.meta_enc || !sealed.wrapped_dek || !sealed.nonce_prefix || from.instanceId !== to.instanceId) {
        throw new DecryptError();
    }
    if (from.vkId === to.vkId) {
        return {
            meta_enc: sealed.meta_enc,
            wrapped_dek: sealed.wrapped_dek,
            nonce_prefix: sealed.nonce_prefix,
            keep_thumb: true,
        };
    }
    const dek = await unwrapItem(from, attachment.id, sealed);
    try {
        const meta = await openJson<unknown>(
            ENVELOPE_KIND.attachmentMeta,
            dek,
            envelopeFromText(sealed.meta_enc),
            aadOf(from, attachment.id),
        );
        if (!isRecord(meta)) throw new DecryptError();
        // 缩略图不要了，元数据里也不再说有
        const next = { ...meta, thumb_mime: null };
        return {
            meta_enc: envelopeToText(await sealJson(ENVELOPE_KIND.attachmentMeta, dek, next, aadOf(to, attachment.id))),
            wrapped_dek: envelopeToText(await wrapDek(to.vaultKey, dek, aadOf(to, attachment.id))),
            nonce_prefix: sealed.nonce_prefix,
            keep_thumb: false,
        };
    } finally {
        dek.fill(0);
    }
}
