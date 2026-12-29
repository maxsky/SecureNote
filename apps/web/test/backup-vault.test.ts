// 备份里的私密笔记本：解开标题、解开正文写回私密笔记本、私密附件的密钥换到现在的 Vault Key 下
//（app/features/backups/core/vault-backup.ts，restore.ts 的私密那一边）。用的是真的加解密。
import type { Note } from '@securenote/api-contract';
import {
    deriveRecoveryKeys,
    deriveVaultPasswordKeys,
    ENVELOPE_KIND,
    envelopeFromText,
    envelopeToText,
    generateDek,
    generateRecoveryKey,
    generateSalt,
    generateVaultKey,
    type KdfParams,
    sealJson,
    unwrapDek,
    wrapDek,
    wrapVaultKey,
} from '@securenote/crypto';
import { DecryptError } from '@securenote/crypto/lite';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import {
    createSealer,
    openAttachment,
    openFile,
    type VaultContext,
} from '../app/features/attachments/core/vault-attachments';
import { type BackupIndex, loadBackupIndex } from '../app/features/backups/core/backup-format';
import { type RestoreDeps, restoreFromBackup, type VaultRestoreTarget } from '../app/features/backups/core/restore';
import {
    backupVaultAccess,
    openBackupAttachmentName,
    openBackupNote,
    openBackupTitles,
    resealBackupAttachment,
    unlockBackupVault,
} from '../app/features/backups/core/vault-backup';
import { VaultPackageError, WrongVaultSecretError } from '../app/features/backups/core/vault-package';
import { ApiError } from '../app/features/shell/core/api';

const uuid = (n: number): string => `00000000-0000-7000-8000-${n.toString(16).padStart(12, '0')}`;

/** 测试用下限参数，快一些 */
const KDF: KdfParams = { alg: 'argon2id', memory_kib: 32 * 1024, iterations: 2, parallelism: 1 };
const PASSWORD = '备份时的二级密码';
const SALT = generateSalt();
const RECOVERY_KEY = generateRecoveryKey();
const INSTANCE = 'instance-1';

/** 备份时的私密笔记本 */
const old: VaultContext = { vaultKey: generateVaultKey(), instanceId: INSTANCE, vkId: uuid(0xa1) };
/** 备份之后重建过的、现在的私密笔记本 */
const rebuilt: VaultContext = { vaultKey: generateVaultKey(), instanceId: INSTANCE, vkId: uuid(0xa2) };

const FOLDER = uuid(1);
const TRASHED_FOLDER = uuid(2);
const RICH = uuid(10);
const MARKDOWN = uuid(11);
const TRASHED = uuid(12);
const BROKEN = uuid(13);
const NORMAL = uuid(20);
const ATTACHMENT = uuid(0x101);

const IMAGE_BYTES = Uint8Array.from({ length: 5000 }, (_, i) => (i * 7) % 256);
const richDoc = {
    type: 'doc',
    content: [{ type: 'paragraph', content: [{ type: 'text', text: '体检报告' }] }],
};

const aad = (id: string) => ({ instanceId: old.instanceId, vkId: old.vkId, itemId: id });

let files: Record<string, string>;
let encryptedImage: Blob;

const lines = (...records: unknown[]): string => records.map((record) => JSON.stringify(record)).join('\n') + '\n';

async function folderRecord(id: string, name: string, deleted: number | null = null) {
    const dek = generateDek();
    return {
        type: 'folder',
        id,
        scope: 'vault',
        parent_id: null,
        name: null,
        sort_key: 'a1',
        created_at: 1,
        updated_at: 2,
        deleted_at: deleted,
        vault: {
            meta_enc: envelopeToText(await sealJson(ENVELOPE_KIND.folderMeta, dek, { name }, aad(id))),
            wrapped_dek: envelopeToText(await wrapDek(old.vaultKey, dek, aad(id))),
        },
    };
}

async function noteRecord(id: string, title: string, content: Record<string, unknown>, fields = {}) {
    const dek = generateDek();
    const version = 3;
    return {
        type: 'note',
        id,
        scope: 'vault',
        folder_id: FOLDER,
        title: null,
        excerpt: null,
        format: content.format,
        pinned: 0,
        schema_version: content.format === 'rich' ? 1 : 0,
        content_version: version,
        created_at: 3,
        updated_at: 4,
        deleted_at: null,
        vault: {
            meta_enc: envelopeToText(
                await sealJson(ENVELOPE_KIND.noteMeta, dek, { title, excerpt: `${title}的摘要` }, aad(id)),
            ),
            wrapped_dek: envelopeToText(await wrapDek(old.vaultKey, dek, aad(id))),
        },
        content: {
            doc: null,
            markdown: null,
            content_enc: envelopeToText(
                await sealJson(ENVELOPE_KIND.noteContent, dek, content, { ...aad(id), revision: version }),
            ),
        },
        ...fields,
    };
}

beforeAll(async () => {
    const password = await deriveVaultPasswordKeys(PASSWORD, SALT, KDF);
    const recovery = await deriveRecoveryKeys(RECOVERY_KEY);
    const slotAad = (slotId: string) => ({ instanceId: INSTANCE, vkId: old.vkId, slotId });
    const keyslots = [
        {
            id: uuid(0xb1),
            kind: 'password' as const,
            wrapped_vk: envelopeToText(await wrapVaultKey(password.kek, old.vaultKey, slotAad(uuid(0xb1)))),
        },
        {
            id: uuid(0xb2),
            kind: 'recovery' as const,
            wrapped_vk: envelopeToText(await wrapVaultKey(recovery.kek, old.vaultKey, slotAad(uuid(0xb2)))),
        },
    ];

    const sealed = await createSealer(old)(new File([IMAGE_BYTES], '化验单.png', { type: 'image/png' }), ATTACHMENT, {
        thumb: new Blob([new Uint8Array(10)], { type: 'image/jpeg' }),
        width: 30,
        height: 20,
        durationMs: null,
    });
    encryptedImage = sealed.body;

    const broken = await noteRecord(BROKEN, '坏的', { format: 'markdown', markdown: 'x' });
    // 密文被换过：元数据配的是别人的密钥
    broken.vault.wrapped_dek = (
        await noteRecord(MARKDOWN, '别人', { format: 'markdown', markdown: '' })
    ).vault.wrapped_dek;

    files = {
        'manifest.json': JSON.stringify({
            kind: 'securenote-backup',
            format: 2,
            backup_id: 'b1',
            instance_id: INSTANCE,
            started_at: 1,
            completed_at: 2,
            chunks: ['00000.ndjson'],
            counts: { folders: 2, notes: 5, attachments: 1, references: 1 },
            vault: { params: { vk_id: old.vkId, kdf_salt: SALT, kdf: KDF }, keyslots },
        }),
        '00000.ndjson': lines(
            await folderRecord(FOLDER, '医疗'),
            await folderRecord(TRASHED_FOLDER, '删掉的', 50),
            await noteRecord(RICH, '体检', { format: 'rich', doc: richDoc, markdown: '体检报告' }),
            await noteRecord(MARKDOWN, '密码本', { format: 'markdown', markdown: '# 密码本' }),
            await noteRecord(TRASHED, '回收站里的', { format: 'markdown', markdown: '旧' }, { deleted_at: 60 }),
            broken,
            {
                type: 'note',
                id: NORMAL,
                scope: 'normal',
                folder_id: null,
                title: '普通笔记',
                excerpt: '',
                format: 'markdown',
                pinned: 0,
                schema_version: 0,
                content_version: 1,
                created_at: 1,
                updated_at: 1,
                deleted_at: null,
                vault: { meta_enc: null, wrapped_dek: null },
                content: { doc: null, markdown: '普通', content_enc: null },
            },
            {
                type: 'attachment',
                id: ATTACHMENT,
                scope: 'vault',
                kind: 'file',
                size: encryptedImage.size,
                has_thumb: 1,
                thumb_size: 100,
                name: null,
                mime: null,
                width: null,
                height: null,
                duration_ms: null,
                sha256: null,
                created_at: 5,
                vault: { meta_enc: sealed.metaEnc, wrapped_dek: sealed.wrappedDek, nonce_prefix: sealed.noncePrefix },
            },
            { type: 'reference', note_id: RICH, attachment_id: ATTACHMENT },
        ),
    };
});

const read = async (name: string): Promise<string> => files[name]!;
const loadIndex = (): Promise<BackupIndex> => loadBackupIndex(read);
/** 同一份备份，但清单是格式 1 的：没有私密笔记本的密钥材料 */
const loadFormat1 = (): Promise<BackupIndex> =>
    loadBackupIndex(async (name) => {
        if (name !== 'manifest.json') return files[name]!;
        const manifest = JSON.parse(files[name]!) as Record<string, unknown>;
        delete manifest.vault;
        return JSON.stringify({ ...manifest, format: 1 });
    });
const derive = async (password: string, salt: string, kdf: KdfParams) =>
    (await deriveVaultPasswordKeys(password, salt, kdf)).kek;

describe('能不能解开', () => {
    it('vk_id 和现在的一样：用现在这把；不一样：要备份时的密码', async () => {
        const index = await loadIndex();
        const same = await backupVaultAccess(index, old);
        expect(same).toMatchObject({ status: 'open', context: { vkId: old.vkId, instanceId: INSTANCE } });
        expect(await backupVaultAccess(index, rebuilt)).toEqual({ status: 'needs_secret' });
    });

    it('格式 1 的清单没有 vk_id：用现在的试，试得开就行，试不开就是解不开', async () => {
        const index = await loadFormat1();
        expect((await backupVaultAccess(index, old)).status).toBe('open');
        expect(await backupVaultAccess(index, rebuilt)).toEqual({ status: 'unavailable' });
    });

    it('备份时的二级密码或恢复密钥都能解开；不对的不行；格式 1 没有密钥槽', async () => {
        const index = await loadIndex();
        const byPassword = await unlockBackupVault(index, { password: PASSWORD }, derive);
        expect(byPassword.vaultKey).toEqual(old.vaultKey);
        expect(byPassword.vkId).toBe(old.vkId);
        const byRecovery = await unlockBackupVault(index, { recoveryKey: RECOVERY_KEY }, derive);
        expect(byRecovery.vaultKey).toEqual(old.vaultKey);
        await expect(unlockBackupVault(index, { password: '不对' }, derive)).rejects.toBeInstanceOf(
            WrongVaultSecretError,
        );
        await expect(unlockBackupVault(await loadFormat1(), { password: PASSWORD }, derive)).rejects.toBeInstanceOf(
            VaultPackageError,
        );
    });
});

describe('解开', () => {
    it('标题和文件夹名称都解开；密文被换过的那篇列为解不开', async () => {
        const titles = await openBackupTitles(await loadIndex(), old);
        expect(titles.notes.get(RICH)).toEqual({ title: '体检', excerpt: '体检的摘要' });
        expect(titles.notes.get(MARKDOWN)?.title).toBe('密码本');
        expect(titles.folders.get(FOLDER)).toBe('医疗');
        expect([...titles.broken]).toEqual([BROKEN]);
        // 普通笔记不在里面
        expect(titles.notes.has(NORMAL)).toBe(false);
    });

    it('正文：富文本给出文档的 JSON 文本；解不开时抛出 DecryptError', async () => {
        const index = await loadIndex();
        const notes = await (async () => {
            const { readNotes } = await import('../app/features/backups/core/backup-format');
            const out = new Map<string, Parameters<typeof openBackupNote>[0]>();
            for await (const note of readNotes(read, index, null)) out.set(note.id, note);
            return out;
        })();
        expect(await openBackupNote(notes.get(RICH)!, old)).toEqual({
            title: '体检',
            excerpt: '体检的摘要',
            format: 'rich',
            doc: JSON.stringify(richDoc),
            markdown: '体检报告',
        });
        await expect(openBackupNote(notes.get(BROKEN)!, old)).rejects.toBeInstanceOf(DecryptError);
        // 修订号对不上也解不开
        await expect(openBackupNote({ ...notes.get(MARKDOWN)!, content_version: 4 }, old)).rejects.toBeInstanceOf(
            DecryptError,
        );
    });

    it('私密附件：同一把 Vault Key 原样；重建过时换成现在的密钥和元数据，缩略图不要了，文件照样解得开', async () => {
        const index = await loadIndex();
        const attachment = index.attachments.get(ATTACHMENT)!;
        expect(await openBackupAttachmentName(attachment, old)).toBe('化验单.png');

        expect(await resealBackupAttachment(attachment, old, old)).toEqual({
            meta_enc: attachment.vault!.meta_enc,
            wrapped_dek: attachment.vault!.wrapped_dek,
            nonce_prefix: attachment.vault!.nonce_prefix,
            keep_thumb: true,
        });

        const moved = await resealBackupAttachment(attachment, old, rebuilt);
        expect(moved.keep_thumb).toBe(false);
        expect(moved.nonce_prefix).toBe(attachment.vault!.nonce_prefix);
        const opened = await openAttachment(rebuilt, { id: ATTACHMENT, ...moved });
        expect(opened.meta).toMatchObject({ name: '化验单.png', mime: 'image/png', thumb_mime: null });
        const plain = await openFile(rebuilt, opened, encryptedImage);
        expect(new Uint8Array(await plain.arrayBuffer())).toEqual(IMAGE_BYTES);
        // 旧的那把解不开新的密文
        await expect(
            unwrapDek(old.vaultKey, envelopeFromText(moved.wrapped_dek), {
                instanceId: INSTANCE,
                vkId: old.vkId,
                itemId: ATTACHMENT,
            }),
        ).rejects.toBeInstanceOf(DecryptError);
        // 换了实例：文件的分块绑定着实例 id，解不开
        await expect(
            resealBackupAttachment(attachment, old, { ...rebuilt, instanceId: 'other' }),
        ).rejects.toBeInstanceOf(DecryptError);
    });
});

// ---------------------------------------------------------------- 恢复

function setup(context: VaultContext, current: Record<string, Pick<Note, 'content_version' | 'deleted_at'>> = {}) {
    const calls: string[] = [];
    let counter = 0;
    const titles = { folders: new Map([[FOLDER, '医疗']]) };
    const vault: VaultRestoreTarget = {
        notes: {
            create: vi.fn(async (body) => {
                calls.push(`vault create ${body.id} "${body.title}" → ${body.folder_id} ${body.format}`);
                return { note: {} as Note, adjusted: false };
            }),
            saveContent: vi.fn(async (id, body) => {
                calls.push(`vault save ${id} @${body.base_content_version}`);
                return { content_version: body.base_content_version + 1, change_seq: 1 };
            }),
            patch: vi.fn(async (id, body) => {
                calls.push(`vault patch ${id} "${body.title}"`);
                return { note: {} as Note, adjusted: false };
            }),
            restore: vi.fn(async (type, id) => {
                calls.push(`vault untrash ${id}`);
                return { adjusted: false };
            }),
        },
        folders: {
            put: vi.fn(async (id, body) => {
                calls.push(`vault folder ${id} "${body.name}"`);
                return { folder: {} as never, adjusted: false };
            }),
        },
        currentNote: (id) => current[id],
        folderAlive: (id) => id === FOLDER,
        openNote: (note) => openBackupNote(note, context),
        folderName: (folder) => titles.folders.get(folder.id) ?? '无法解密的文件夹',
        sealAttachment: (attachment) => resealBackupAttachment(attachment, context, rebuilt),
        attachmentName: (attachment) => openBackupAttachmentName(attachment, context),
    };
    const deps: RestoreDeps = {
        normal: {
            notes: {
                create: vi.fn(async (body) => {
                    calls.push(`normal create ${body.id}`);
                    return { note: {} as Note, adjusted: false };
                }),
                saveContent: vi.fn(),
                patch: vi.fn(),
                restore: vi.fn(),
            },
            folders: { put: vi.fn() },
            currentNote: () => undefined,
            folderAlive: () => false,
        },
        vault,
        attachments: {
            restore: vi.fn(async (id: string, body) => {
                calls.push(`attachment ${id} ${body.scope} thumb=${body.keep_thumb}`);
                return {} as never;
            }),
        },
        newId: () => `new-${++counter}`,
        newMutationId: () => 'm',
        copySuffix: '（从备份恢复）',
        describeError: (error) => (error instanceof DecryptError ? '解不开' : String(error)),
    };
    return { deps, vault, calls };
}

describe('恢复私密笔记', () => {
    it('不在了：解开之后按原来的 id 写回私密笔记本，正文是明文交给私密笔记本去加密；附件的密钥换过', async () => {
        const t = setup(old);
        const report = await restoreFromBackup(
            { index: await loadIndex(), read, noteIds: [RICH], mode: 'overwrite' },
            t.deps,
        );
        expect(t.calls).toEqual([
            `attachment ${ATTACHMENT} vault thumb=false`,
            `vault create ${RICH} "体检" → ${FOLDER} rich`,
        ]);
        expect(t.vault.notes.create).toHaveBeenCalledWith(
            expect.objectContaining({
                doc: JSON.stringify(richDoc),
                markdown: '体检报告',
                excerpt: '体检的摘要',
                attachment_ids: [ATTACHMENT],
            }),
        );
        const body = vi.mocked(t.deps.attachments.restore).mock.calls[0]![1];
        expect(body).toMatchObject({ scope: 'vault', kind: 'file', name: '', size: encryptedImage.size });
        expect(report).toMatchObject({ restored: 0, vault: { restored: 1, copies: 0 }, skippedVault: 0 });
    });

    it('覆盖：还在的以现在的版本为基准写回；副本：新 id、标题带后缀；彻底删除过的换新 id', async () => {
        const overwrite = setup(old, { [MARKDOWN]: { content_version: 7, deleted_at: 9 } });
        await restoreFromBackup(
            { index: await loadIndex(), read, noteIds: [MARKDOWN], mode: 'overwrite' },
            overwrite.deps,
        );
        expect(overwrite.calls).toEqual([
            `vault save ${MARKDOWN} @7`,
            `vault untrash ${MARKDOWN}`,
            `vault patch ${MARKDOWN} "密码本"`,
        ]);

        const copy = setup(old);
        const copied = await restoreFromBackup(
            { index: await loadIndex(), read, noteIds: [MARKDOWN], mode: 'copy' },
            copy.deps,
        );
        expect(copy.calls).toEqual([`vault create new-1 "密码本（从备份恢复）" → ${FOLDER} markdown`]);
        expect(copied.vault.copies).toBe(1);

        const gone = setup(old);
        gone.vault.notes.create = vi.fn(async (body) => {
            gone.calls.push(`vault create ${body.id}`);
            if (body.id === MARKDOWN) throw new ApiError('gone', 410, '');
            return { note: {} as Note, adjusted: false };
        });
        const report = await restoreFromBackup(
            { index: await loadIndex(), read, noteIds: [MARKDOWN], mode: 'overwrite' },
            gone.deps,
        );
        expect(gone.calls).toEqual([`vault create ${MARKDOWN}`, 'vault create new-1']);
        expect(report.vault).toMatchObject({ restored: 0, copies: 1 });
    });

    it('备份之后重建过：用备份时的密码解开的那把解，照样写回', async () => {
        const context = await unlockBackupVault(await loadIndex(), { password: PASSWORD }, derive);
        const t = setup(context);
        const report = await restoreFromBackup(
            { index: await loadIndex(), read, noteIds: [MARKDOWN], mode: 'overwrite' },
            t.deps,
        );
        expect(report.vault.restored).toBe(1);
        expect(t.calls).toEqual([`vault create ${MARKDOWN} "密码本" → ${FOLDER} markdown`]);
    });

    it('整体恢复：两边都写；私密文件夹在前，不含备份时就在回收站里的；解不开的那篇列为失败', async () => {
        const t = setup(old);
        const report = await restoreFromBackup(
            { index: await loadIndex(), read, noteIds: 'all', mode: 'overwrite' },
            t.deps,
        );
        expect(t.calls[0]).toBe(`normal create ${NORMAL}`);
        expect(t.calls[1]).toBe(`vault folder ${FOLDER} "医疗"`);
        expect(t.calls.some((call) => call.includes(TRASHED_FOLDER) || call.includes(TRASHED))).toBe(false);
        expect(report).toMatchObject({
            restored: 1,
            vault: { restored: 2, folders: 1 },
            skippedTrashed: 1,
            skippedVault: 0,
            failed: [{ title: '', reason: '解不开' }],
        });
    });

    it('私密笔记本没有解开：私密的跳过并计数，普通的照常', async () => {
        const t = setup(old);
        const report = await restoreFromBackup(
            { index: await loadIndex(), read, noteIds: [RICH, NORMAL], mode: 'overwrite' },
            { ...t.deps, vault: null },
        );
        expect(t.calls).toEqual([`normal create ${NORMAL}`]);
        expect(report).toMatchObject({ restored: 1, skippedVault: 1, vault: { restored: 0 } });
    });

    it('附件文件已经不在：列出解开后的文件名，笔记不再引用它', async () => {
        const t = setup(old);
        t.deps.attachments.restore = vi.fn(async () => {
            throw new ApiError('not_found', 404, '');
        });
        const report = await restoreFromBackup(
            { index: await loadIndex(), read, noteIds: [RICH], mode: 'copy' },
            t.deps,
        );
        expect(report.missingAttachments).toEqual(['化验单.png']);
        expect(t.vault.notes.create).toHaveBeenCalledWith(expect.objectContaining({ attachment_ids: [] }));
    });
});
