// 导出包里的私密笔记本：加密导出原样带走密文和密钥槽；导入时用二级密码或恢复密钥解开，读成明文
//（app/features/backups/core/vault-package.ts）。
import type {
    Mutation,
    MutationResult,
    VaultAttachment,
    VaultFolder,
    VaultNote,
    VaultNoteContent,
} from '@securenote/api-contract';
import {
    deriveRecoveryKeys,
    deriveVaultPasswordKeys,
    ENVELOPE_KIND,
    envelopeToText,
    generateDek,
    generateRecoveryKey,
    generateSalt,
    generateVaultKey,
    type KdfParams,
    sealJson,
    wrapDek,
    wrapVaultKey,
} from '@securenote/crypto';
import { beforeAll, describe, expect, it } from 'vitest';
import { createSealer, type VaultContext } from '../app/features/attachments/core/vault-attachments';
import { type ExportSource, writeLibrary } from '../app/features/backups/core/export';
import { type ImportDeps, importPackage } from '../app/features/backups/core/import';
import {
    decryptVaultPackage,
    plainVaultReader,
    unlockVaultPackage,
    type VaultCipherSource,
    vaultPartOf,
    VaultPackageError,
    writeEncryptedVault,
    WrongVaultSecretError,
} from '../app/features/backups/core/vault-package';
import { ZipReader, ZipWriter } from '../app/utils/helper/zip';

const uuid = (n: number): string => `00000000-0000-7000-8000-${n.toString(16).padStart(12, '0')}`;

/** 测试用下限参数，快一些 */
const KDF: KdfParams = { alg: 'argon2id', memory_kib: 32 * 1024, iterations: 2, parallelism: 1 };
const PASSWORD = '二级密码 correct horse';
const SALT = generateSalt();
const RECOVERY_KEY = generateRecoveryKey();

const old: VaultContext = { vaultKey: generateVaultKey(), instanceId: 'old-instance', vkId: uuid(0xa1) };
const PASSWORD_SLOT = uuid(0xb1);
const RECOVERY_SLOT = uuid(0xb2);
const FOLDER = uuid(1);
const RICH = uuid(10);
const MARKDOWN = uuid(11);
const ATTACHMENT = uuid(0x101);

const IMAGE_BYTES = Uint8Array.from({ length: 5000 }, (_, i) => (i * 7) % 256);
const richDoc = {
    type: 'doc',
    content: [
        { type: 'paragraph', content: [{ type: 'text', text: '体检报告的内容' }] },
        { type: 'image', attrs: { attachmentId: ATTACHMENT } },
    ],
};

let source: VaultCipherSource;

const aad = (id: string) => ({ instanceId: old.instanceId, vkId: old.vkId, itemId: id });

async function sealedFolder(id: string, name: string, fields: Partial<VaultFolder> = {}): Promise<VaultFolder> {
    const dek = generateDek();
    return {
        id,
        parent_id: null,
        meta_enc: envelopeToText(await sealJson(ENVELOPE_KIND.folderMeta, dek, { name }, aad(id))),
        wrapped_dek: envelopeToText(await wrapDek(old.vaultKey, dek, aad(id))),
        sort_key: 'a1',
        created_at: 1001,
        updated_at: 2001,
        deleted_at: null,
        change_seq: 1,
        ...fields,
    };
}

async function sealedNote(
    id: string,
    title: string,
    content: Record<string, unknown>,
    fields: Partial<VaultNote> = {},
): Promise<{ note: VaultNote; content: VaultNoteContent }> {
    const dek = generateDek();
    const version = fields.content_version ?? 3;
    const format = content.format as string;
    const note: VaultNote = {
        id,
        folder_id: null,
        meta_enc: envelopeToText(
            await sealJson(ENVELOPE_KIND.noteMeta, dek, { title, excerpt: `${title}的摘要` }, aad(id)),
        ),
        wrapped_dek: envelopeToText(await wrapDek(old.vaultKey, dek, aad(id))),
        format,
        pinned: false,
        schema_version: format === 'rich' ? 1 : 0,
        content_version: version,
        content_size: 100,
        created_at: 3000,
        updated_at: 4000,
        deleted_at: null,
        change_seq: 2,
        ...fields,
    };
    return {
        note,
        content: {
            id,
            format,
            schema_version: note.schema_version,
            content_version: version,
            content_enc: envelopeToText(
                await sealJson(ENVELOPE_KIND.noteContent, dek, content, { ...aad(id), revision: version }),
            ),
        },
    };
}

beforeAll(async () => {
    const password = await deriveVaultPasswordKeys(PASSWORD, SALT, KDF);
    const recovery = await deriveRecoveryKeys(RECOVERY_KEY);
    const slotAad = (slotId: string) => ({ instanceId: old.instanceId, vkId: old.vkId, slotId });

    const sealed = await createSealer(old)(new File([IMAGE_BYTES], '化验单.png', { type: 'image/png' }), ATTACHMENT, {
        thumb: null,
        width: 30,
        height: 20,
        durationMs: null,
    });
    const attachment: VaultAttachment = {
        id: ATTACHMENT,
        status: 'committed',
        size: sealed.body.size,
        meta_enc: sealed.metaEnc,
        wrapped_dek: sealed.wrappedDek,
        nonce_prefix: sealed.noncePrefix,
        sha256: null,
        has_thumb: false,
        created_at: 5000,
        change_seq: 3,
    };
    const folder = await sealedFolder(FOLDER, '体检');
    const rich = await sealedNote(
        RICH,
        '体检报告',
        {
            format: 'rich',
            doc: richDoc,
            markdown: `体检报告的内容\n\n![](sn-attachment:${ATTACHMENT})`,
        },
        { folder_id: FOLDER, pinned: true },
    );
    const markdown = await sealedNote(MARKDOWN, '银行卡密码', { format: 'markdown', markdown: '# 卡号\n\n6222 0000' });
    const contents = new Map([
        [RICH, rich.content],
        [MARKDOWN, markdown.content],
    ]);

    source = {
        pull: () =>
            Promise.resolve({ folders: [folder], notes: [rich.note, markdown.note], attachments: [attachment] }),
        contents: (ids) => Promise.resolve(ids.flatMap((id) => contents.get(id) ?? [])),
        file: (id) => Promise.resolve(id === ATTACHMENT ? sealed.body : null),
        thumb: () => Promise.resolve(null),
        keys: async () => ({
            params: { vk_id: old.vkId, kdf_salt: SALT, kdf: KDF, created_at: 1, password_changed_at: 1 },
            keyslots: [
                {
                    id: PASSWORD_SLOT,
                    kind: 'password',
                    wrapped_vk: envelopeToText(await wrapVaultKey(password.kek, old.vaultKey, slotAad(PASSWORD_SLOT))),
                },
                {
                    id: RECOVERY_SLOT,
                    kind: 'recovery',
                    wrapped_vk: envelopeToText(await wrapVaultKey(recovery.kek, old.vaultKey, slotAad(RECOVERY_SLOT))),
                },
            ],
        }),
    };
});

const deriveKek = async (password: string, salt: string, kdf: KdfParams) =>
    (await deriveVaultPasswordKeys(password, salt, kdf)).kek;

const ID_IN_TEXT = /sn-attachment:([0-9a-f-]{36})/g;
const attachmentIds = (_format: string, doc: unknown, markdown: string): string[] => [
    ...new Set([
        ...[...JSON.stringify(doc ?? '').matchAll(/"attachmentId":"([^"]+)"/g)].map((m) => m[1]!),
        ...[...markdown.matchAll(ID_IN_TEXT)].map((m) => m[1]!),
    ]),
];

async function encryptedPackage(includeAttachments = true): Promise<{ reader: ZipReader; bytes: Uint8Array }> {
    const zip = new ZipWriter();
    zip.add('manifest.json', '{"kind":"securenote-export","format":1,"vault":"encrypted"}');
    await writeEncryptedVault(zip, source, { instanceId: old.instanceId, includeAttachments });
    const blob = zip.finish();
    return { reader: await ZipReader.open(blob), bytes: new Uint8Array(await blob.arrayBuffer()) };
}

/** 一个记录推送和上传的假目标。 */
function target() {
    const pushed: Mutation[] = [];
    const uploaded: { name: string; type: string; bytes: Uint8Array }[] = [];
    let counter = 0x9000;
    const deps: ImportDeps = {
        push: (mutation) => {
            pushed.push(mutation);
            return Promise.resolve<MutationResult>({
                mutation_id: mutation.mutation_id,
                status: 'ok',
                change_seq: 1,
                content_version: 1,
                has_more: false,
            });
        },
        upload: async (file) => {
            uploaded.push({ name: file.name, type: file.type, bytes: new Uint8Array(await file.arrayBuffer()) });
            return { id: uuid(0x7000 + uploaded.length) };
        },
        newId: () => uuid(counter++),
        newMutationId: () => `mutation-${counter++}`,
        describeError: (error) => (error instanceof Error ? error.message : '?'),
        schemaVersion: 1,
        text: { untitledFolder: '未命名', newerSchema: '版本太新' },
    };
    return { deps, pushed, uploaded };
}

describe('加密导出', () => {
    it('包里是密文和密钥槽：没有任何明文的标题、名称、正文、文件名', async () => {
        const { reader, bytes } = await encryptedPackage();
        expect(vaultPartOf(reader)).toBe('encrypted');
        expect(reader.entries.map((entry) => entry.path).sort()).toEqual(
            [
                'manifest.json',
                'vault/vault.json',
                'vault/folders.json',
                'vault/attachments.json',
                `vault/notes/${RICH}.json`,
                `vault/notes/${MARKDOWN}.json`,
                `vault/attachments/${ATTACHMENT}.bin`,
            ].sort(),
        );
        const whole = Buffer.from(bytes);
        for (const secret of ['体检', '银行卡密码', '6222 0000', '化验单', PASSWORD]) {
            expect(whole.includes(Buffer.from(secret, 'utf8')), secret).toBe(false);
        }
        expect(whole.includes(Buffer.from(IMAGE_BYTES.subarray(0, 64)))).toBe(false);

        const keys = JSON.parse(await reader.text(reader.find('vault/vault.json')!)) as Record<string, unknown>;
        expect(keys).toMatchObject({
            kind: 'securenote-vault',
            format: 1,
            instance_id: 'old-instance',
            params: { vk_id: old.vkId, kdf_salt: SALT, kdf: KDF },
        });
        expect((keys.keyslots as { kind: string }[]).map((slot) => slot.kind)).toEqual(['password', 'recovery']);
    });

    it('用二级密码或恢复密钥都能解开包里的 Vault Key；不对的被拒绝', async () => {
        const { reader } = await encryptedPackage();
        const byPassword = await unlockVaultPackage(reader, { password: PASSWORD }, deriveKek);
        expect(byPassword).toEqual({ vaultKey: old.vaultKey, instanceId: 'old-instance', vkId: old.vkId });
        const byRecovery = await unlockVaultPackage(reader, { recoveryKey: RECOVERY_KEY }, deriveKek);
        expect(byRecovery.vaultKey).toEqual(old.vaultKey);

        await expect(unlockVaultPackage(reader, { password: '不对的密码' }, deriveKek)).rejects.toBeInstanceOf(
            WrongVaultSecretError,
        );
        await expect(
            unlockVaultPackage(reader, { recoveryKey: generateRecoveryKey() }, deriveKek),
        ).rejects.toBeInstanceOf(WrongVaultSecretError);
    });

    it('没有私密部分的包：明确地说没有', async () => {
        const zip = new ZipWriter();
        zip.add('manifest.json', '{}');
        const reader = await ZipReader.open(zip.finish());
        expect(vaultPartOf(reader)).toBe('none');
        await expect(unlockVaultPackage(reader, { password: PASSWORD }, deriveKek)).rejects.toBeInstanceOf(
            VaultPackageError,
        );
    });

    it('解开之后读成明文，可以直接导入：文件夹名、标题、正文、附件都对', async () => {
        const { reader } = await encryptedPackage();
        const context = await unlockVaultPackage(reader, { password: PASSWORD }, deriveKek);
        const { reader: plain, undecryptable } = await decryptVaultPackage(reader, context, attachmentIds);
        expect(undecryptable).toBe(0);

        const { deps, pushed, uploaded } = target();
        const report = await importPackage(plain, deps);
        expect(report).toMatchObject({ folders: 1, notes: 2, attachments: 1, failed: [], skippedAttachments: [] });

        const folder = pushed.find((m) => m.type === 'folder.put')!;
        expect(folder).toMatchObject({ name: '体检', sort_key: 'a1', created_at: 1001 });

        expect(uploaded.length).toBe(1);
        expect(uploaded[0]).toMatchObject({ name: '化验单.png', type: 'image/png' });
        expect(uploaded[0]!.bytes).toEqual(IMAGE_BYTES);
        const newAttachment = uuid(0x7001);

        const rich = pushed.find((m) => m.title === '体检报告')!;
        expect(rich).toMatchObject({
            type: 'note.create',
            folder_id: folder.id,
            format: 'rich',
            schema_version: 1,
            pinned: true,
            excerpt: '体检报告的摘要',
            created_at: 3000,
            updated_at: 4000,
            attachment_ids: [newAttachment],
            markdown: `体检报告的内容\n\n![](sn-attachment:${newAttachment})`,
        });
        expect(JSON.parse(rich.doc!)).toEqual({
            ...richDoc,
            content: [richDoc.content[0], { type: 'image', attrs: { attachmentId: newAttachment } }],
        });
        expect(pushed.find((m) => m.title === '银行卡密码')).toMatchObject({
            format: 'markdown',
            doc: null,
            markdown: '# 卡号\n\n6222 0000',
            folder_id: null,
        });
    });

    it('导出时没带附件：笔记照常导入，附件被跳过并列出名字', async () => {
        const { reader } = await encryptedPackage(false);
        expect(reader.find(`vault/attachments/${ATTACHMENT}.bin`)).toBeUndefined();
        const context = await unlockVaultPackage(reader, { password: PASSWORD }, deriveKek);
        const { reader: plain } = await decryptVaultPackage(reader, context, attachmentIds);
        const report = await importPackage(plain, target().deps);
        expect(report.notes).toBe(2);
        expect(report.skippedAttachments).toEqual(['化验单.png']);
    });

    it('密文被改坏的条目：记进失败的清单，其余照常', async () => {
        const zip = new ZipWriter();
        const { reader } = await encryptedPackage();
        for (const entry of reader.entries) {
            let text = entry.path.endsWith('.bin') ? null : await reader.text(entry);
            if (entry.path === `vault/notes/${MARKDOWN}.json`) {
                const packed = JSON.parse(text!) as { content_enc: string };
                // 改掉密文中间的一个字符
                const at = Math.floor(packed.content_enc.length / 2);
                packed.content_enc =
                    packed.content_enc.slice(0, at) +
                    (packed.content_enc[at] === 'A' ? 'B' : 'A') +
                    packed.content_enc.slice(at + 1);
                text = JSON.stringify(packed);
            }
            if (text === null) await zip.addBlob(entry.path, await reader.blob(entry));
            else zip.add(entry.path, text);
        }
        const damaged = await ZipReader.open(zip.finish());
        const context = await unlockVaultPackage(damaged, { password: PASSWORD }, deriveKek);
        const { reader: plain } = await decryptVaultPackage(damaged, context, attachmentIds);
        const { deps, pushed } = target();
        const report = await importPackage(plain, deps);
        expect(report.notes).toBe(1);
        expect(report.failed.map((item) => item.title)).toEqual([`notes/${MARKDOWN}.json`]);
        expect(pushed.some((m) => m.title === '体检报告')).toBe(true);
    });

    it('把这个包当成另一个实例的密文去解：解不开', async () => {
        const { reader } = await encryptedPackage();
        const context = await unlockVaultPackage(reader, { password: PASSWORD }, deriveKek);
        const { reader: plain, undecryptable } = await decryptVaultPackage(
            reader,
            { ...context, instanceId: 'another-instance' },
            attachmentIds,
        );
        // 文件夹和附件的元数据都解不开；笔记要到读的时候才知道
        expect(undecryptable).toBe(2);
        const report = await importPackage(plain, target().deps);
        expect(report.notes).toBe(0);
        expect(report.failed.length).toBe(2);
    });
});

describe('明文导出', () => {
    it('私密部分按和普通区相同的布局写在 vault/ 下，可以单独读出来导入', async () => {
        const plainSource: ExportSource = {
            pull: () =>
                Promise.resolve({
                    folders: [
                        {
                            id: FOLDER,
                            parent_id: null,
                            name: '体检',
                            sort_key: 'a1',
                            created_at: 1,
                            updated_at: 2,
                            deleted_at: null,
                            change_seq: 1,
                        },
                    ],
                    notes: [
                        {
                            id: MARKDOWN,
                            folder_id: FOLDER,
                            title: '银行卡密码',
                            excerpt: '卡号',
                            format: 'markdown',
                            pinned: false,
                            schema_version: 0,
                            content_version: 1,
                            content_size: 1,
                            created_at: 3,
                            updated_at: 4,
                            deleted_at: null,
                            change_seq: 2,
                        },
                    ],
                    attachments: [],
                }),
            contents: () =>
                Promise.resolve([
                    {
                        id: MARKDOWN,
                        format: 'markdown',
                        schema_version: 0,
                        content_version: 1,
                        doc: null,
                        markdown: '# 卡号\n\n6222 0000',
                    },
                ]),
            file: () => Promise.resolve(null),
        };
        const zip = new ZipWriter();
        zip.add('manifest.json', '{"kind":"securenote-export","format":1,"vault":"plain"}');
        zip.add('folders.json', '[]');
        await writeLibrary(zip, 'vault/', 'vault', plainSource, {
            untitled: '无标题',
            trashName: '回收站',
            includeAttachments: false,
            attachmentIds,
        });
        const reader = await ZipReader.open(zip.finish());
        expect(vaultPartOf(reader)).toBe('plain');
        expect(reader.find('vault/markdown/体检/银行卡密码.md')).toBeDefined();
        expect(JSON.parse(await reader.text(reader.find(`vault/notes/${MARKDOWN}.json`)!))).toMatchObject({
            scope: 'vault',
        });

        const sub = plainVaultReader(reader);
        expect(sub.find('folders.json')).toBeDefined();
        expect(sub.find('vault/folders.json')).toBeUndefined();
        const { deps, pushed } = target();
        const report = await importPackage(sub, deps);
        expect(report).toMatchObject({ folders: 1, notes: 1, failed: [] });
        expect(pushed.map((m) => (m.type === 'folder.put' ? m.name : m.title))).toEqual(['体检', '银行卡密码']);
    });
});
