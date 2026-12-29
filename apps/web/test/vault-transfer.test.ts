// 导出与导入里私密笔记本那一部分的接线（app/features/backups/core/vault-transfer.ts，
// 以及 useTransferSection.ts 里给结果写说明的那个函数）。
// 两个「实例」各有一个真的私密数据源和一个内存里的假服务端：从甲导出，导入到乙，乙要用自己的密钥重新加密。
import type { Attachment, VaultKeyExport } from '@securenote/api-contract';
import * as vaultCrypto from '@securenote/crypto';
import { deriveVaultPasswordKeys, generateSalt, generateVaultKey, type KdfParams } from '@securenote/crypto';
import { beforeAll, describe, expect, it } from 'vitest';
import { createSealer, openAttachment, openFile } from '../app/features/attachments/core/vault-attachments';
import { buildExport, type ExportSource } from '../app/features/backups/core/export';
import { type ImportDeps, importPackage, type ImportReport } from '../app/features/backups/core/import';
import { TRANSFER_TEXT } from '../app/features/backups/core/texts';
import { describeImportReport } from '../app/features/backups/core/useTransferSection';
import {
    decryptVaultPackage,
    plainVaultReader,
    unlockVaultPackage,
    vaultPartOf,
    WrongVaultSecretError,
    writeEncryptedVault,
} from '../app/features/backups/core/vault-package';
import {
    passwordKekWith,
    vaultCipherSource,
    vaultExportOption,
    vaultImportDeps,
    vaultImportPush,
    vaultPlainSource,
} from '../app/features/backups/core/vault-transfer';
import { VaultLibrary } from '../app/features/vault/core/vault-library';
import { ZipReader, ZipWriter } from '../app/utils/helper/zip';
import { FakeVaultStream } from './support/fake-vault';

const uuid = (n: number): string => `00000000-0000-7000-8000-${n.toString(16).padStart(12, '0')}`;

/** 测试用下限参数，快一些 */
const KDF: KdfParams = { alg: 'argon2id', memory_kib: 32 * 1024, iterations: 2, parallelism: 1 };
const PASSWORD = '导出时的二级密码 correct horse';
const SALT = generateSalt();
const FOLDER_NAME = '体检';
const TITLE = '体检报告';
const BODY = '血压一百二，一切正常';
const FILE_NAME = '化验单.png';
const IMAGE = Uint8Array.from({ length: 3000 }, (_, i) => (i * 13) % 256);
const ATTACHMENT = uuid(0xa1);

const EMPTY_NORMAL: ExportSource = {
    pull: async () => ({ folders: [], notes: [], attachments: [] }),
    contents: async () => [],
    file: async () => null,
};

const attachmentIds = (_format: string, _doc: unknown, markdown: string): string[] =>
    [...markdown.matchAll(/sn-attachment:([0-9a-f-]{36})/g)].map((match) => match[1]!);

/** 一个「实例」：自己的 Vault Key、自己的服务端。 */
function instance(instanceId: string, vkId: string) {
    const server = new FakeVaultStream();
    const keys = { vaultKey: generateVaultKey(), vkId, instanceId };
    const library = new VaultLibrary({ api: server, crypto: vaultCrypto, keys });
    return { server, keys, library };
}

/** 从游标 0 拉到底，像解锁之后那样，让数据源知道私密流里有什么。 */
async function pullAll(library: VaultLibrary): Promise<void> {
    for (let cursor = 0, more = true; more;) {
        const page = await library.notes.syncChanges(cursor);
        cursor = page.next_cursor;
        more = page.has_more;
    }
}

let counter = 0x9000;
const importBase = (): Omit<ImportDeps, 'push' | 'upload'> => ({
    newId: () => uuid(counter++),
    newMutationId: () => `mutation-${counter++}`,
    describeError: (error) => (error instanceof Error ? error.message : '?'),
    schemaVersion: 1,
    text: { untitledFolder: '未命名', newerSchema: '版本太新' },
});

let a: ReturnType<typeof instance>;
let keyExport: VaultKeyExport;
let cipherBody: Blob;
let noteId: string;
let trashedId: string;

beforeAll(async () => {
    a = instance('instance-a', uuid(0xf1));
    // 甲里有：一个文件夹、里面一篇带附件的笔记、最外层一篇已经在回收站里的笔记、一个附件
    const { folder } = await a.library.folderTree.put(uuid(1), {
        mutation_id: 'm-000001',
        name: FOLDER_NAME,
        parent_id: null,
        sort_key: 'a1',
    });
    const note = await a.library.importNote({
        mutation_id: 'm-000002',
        id: uuid(10),
        folder_id: folder.id,
        title: TITLE,
        pinned: true,
        format: 'markdown',
        doc: null,
        markdown: `${BODY}\n\n![](sn-attachment:${ATTACHMENT})`,
        excerpt: BODY,
        schema_version: 0,
        attachment_ids: [ATTACHMENT],
        created_at: 3000,
        updated_at: 4000,
    });
    noteId = note.id;
    const trashed = await a.library.importNote({
        mutation_id: 'm-000003',
        id: uuid(11),
        folder_id: null,
        title: '不要了的',
        pinned: false,
        format: 'markdown',
        markdown: '删掉的内容',
        excerpt: '删掉的内容',
        schema_version: 0,
    });
    trashedId = trashed.id;
    await a.library.notes.trash(trashed.id);

    const sealed = await createSealer(a.keys)(new File([IMAGE], FILE_NAME, { type: 'image/png' }), ATTACHMENT, {
        thumb: null,
        width: 30,
        height: 20,
        durationMs: null,
    });
    cipherBody = sealed.body;
    a.server.putAttachment({
        id: ATTACHMENT,
        size: sealed.body.size,
        meta_enc: sealed.metaEnc,
        wrapped_dek: sealed.wrappedDek,
        nonce_prefix: sealed.noncePrefix,
    });
    await pullAll(a.library);

    // 服务端存着的密码密钥槽
    const password = await deriveVaultPasswordKeys(PASSWORD, SALT, KDF);
    const slotId = uuid(0xb1);
    keyExport = {
        params: { vk_id: a.keys.vkId, kdf_salt: SALT, kdf: KDF, created_at: 1, password_changed_at: 1 },
        keyslots: [
            {
                id: slotId,
                kind: 'password',
                wrapped_vk: vaultCrypto.envelopeToText(
                    await vaultCrypto.wrapVaultKey(password.kek, a.keys.vaultKey, {
                        instanceId: a.keys.instanceId,
                        vkId: a.keys.vkId,
                        slotId,
                    }),
                ),
            },
        ],
    };
});

/** 甲的附件：解密用的假「附件副本」，行为和 VaultFiles 一样。 */
const filesOfA = () => ({
    info: async (id: string) => (await openAttachment(a.keys, a.library.sealedAttachment(id)!)).meta,
    blob: async (id: string) =>
        openFile(a.keys, await openAttachment(a.keys, a.library.sealedAttachment(id)!), cipherBody),
});

async function exported(mode: 'encrypted' | 'plain', includeAttachments = false) {
    const stages: string[] = [];
    const part = vaultExportOption(mode, {
        library: a.library,
        files: filesOfA(),
        stream: a.server,
        instanceId: a.keys.instanceId,
        includeAttachments,
        keys: mode === 'encrypted' ? keyExport : null,
        libraryOptions: { untitled: '无标题', trashName: '回收站', attachmentIds },
        onProgress: (progress) => stages.push(progress.stage),
    });
    const { blob, report } = await buildExport(EMPTY_NORMAL, {
        instanceId: a.keys.instanceId,
        now: new Date(1_790_000_000_000),
        untitled: '无标题',
        trashName: '回收站',
        includeAttachments,
        attachmentIds,
        vault: part.option,
    });
    return {
        reader: await ZipReader.open(blob),
        bytes: Buffer.from(await blob.arrayBuffer()),
        report,
        summary: part.summary(),
        stages,
    };
}

describe('加密导出', () => {
    it('私密流的密文原样进包，带着盐、参数和密钥槽；包里找不到任何明文', async () => {
        const { reader, bytes, report, summary, stages } = await exported('encrypted');
        const manifest = JSON.parse(await reader.text(reader.find('manifest.json')!)) as { vault: string };
        expect(manifest.vault).toBe('encrypted');
        expect(vaultPartOf(reader)).toBe('encrypted');
        // 普通区是空的；私密部分有两篇笔记（含回收站里的那一篇）
        expect(report.notes).toBe(0);
        expect(summary).toEqual({ notes: 2, missingAttachments: 0 });
        expect(stages).toContain('notes');
        expect(
            reader.entries.map((entry) => entry.path).filter((path) => path.startsWith('vault/notes/')),
        ).toHaveLength(2);

        for (const secret of [FOLDER_NAME, TITLE, BODY, FILE_NAME, '不要了的', PASSWORD]) {
            expect(bytes.includes(Buffer.from(secret, 'utf8')), secret).toBe(false);
        }
        const header = JSON.parse(await reader.text(reader.find('vault/vault.json')!)) as Record<string, unknown>;
        expect(header).toMatchObject({ instance_id: 'instance-a', params: { vk_id: a.keys.vkId, kdf_salt: SALT } });
    });

    it('密文的数据源：翻页拉到底，翻页途中被彻底删除的不算；正文没给全的接着要；附件取不到算缺', async () => {
        const server = new FakeVaultStream();
        const other = new VaultLibrary({
            api: server,
            crypto: vaultCrypto,
            keys: { vaultKey: generateVaultKey(), vkId: uuid(0xf9), instanceId: 'x' },
        });
        for (const n of [1, 2, 3]) {
            await other.importNote({
                mutation_id: `m-00010${n}`,
                id: uuid(n),
                folder_id: null,
                title: `第 ${n} 篇`,
                pinned: false,
                format: 'markdown',
                markdown: '内容',
                excerpt: '内容',
                schema_version: 0,
            });
        }
        await other.notes.trash(uuid(2));
        await other.notes.purge('note', uuid(2));
        server.pageSize = 2;
        const downloads: string[] = [];
        const source = vaultCipherSource(
            server,
            async (id, variant) => {
                downloads.push(`${variant}:${id}`);
                throw new Error('不在了');
            },
            keyExport,
        );
        const pulled = await source.pull();
        expect(pulled.notes.map((note) => note.id).sort()).toEqual([uuid(1), uuid(3)]);
        expect(server.count('changes')).toBeGreaterThanOrEqual(2);
        expect((await source.contents([uuid(1), uuid(3), uuid(2)])).map((content) => content.id).sort()).toEqual([
            uuid(1),
            uuid(3),
        ]);
        expect(await source.file(uuid(0xa9))).toBeNull();
        expect(await source.thumb(uuid(0xa9))).toBeNull();
        expect(downloads).toEqual([`body:${uuid(0xa9)}`, `thumb:${uuid(0xa9)}`]);
        expect(await source.keys()).toBe(keyExport);
    });
});

describe('明文导出', () => {
    it('解密后的内容按和普通区相同的布局写在 vault/ 下，附件是解密后的原文件', async () => {
        const { reader, summary } = await exported('plain', true);
        const manifest = JSON.parse(await reader.text(reader.find('manifest.json')!)) as { vault: string };
        expect(manifest.vault).toBe('plain');
        expect(vaultPartOf(reader)).toBe('plain');
        expect(summary).toEqual({ notes: 2, missingAttachments: 0 });

        const note = JSON.parse(await reader.text(reader.find(`vault/notes/${noteId}.json`)!)) as Record<
            string,
            unknown
        >;
        expect(note).toMatchObject({
            scope: 'vault',
            title: TITLE,
            excerpt: BODY,
            pinned: true,
            created_at: 3000,
            updated_at: 4000,
            attachment_ids: [ATTACHMENT],
        });
        expect(note.markdown).toBe(`${BODY}\n\n![](sn-attachment:${ATTACHMENT})`);
        // 按文件夹组织的 Markdown，附件地址改写成包内的相对路径
        const markdown = await reader.text(reader.find(`vault/markdown/${FOLDER_NAME}/${TITLE}.md`)!);
        expect(markdown).toContain(`attachments/${ATTACHMENT}/`);
        expect(reader.find('vault/markdown/回收站/不要了的.md')).toBeDefined();

        const attachments = JSON.parse(await reader.text(reader.find('vault/attachments.json')!)) as Attachment[];
        expect(attachments).toMatchObject([
            { id: ATTACHMENT, name: FILE_NAME, mime: 'image/png', kind: 'image', size: 3000 },
        ]);
        const file = await reader.blob(reader.find(`vault/attachments/${ATTACHMENT}/${FILE_NAME}`)!);
        expect(new Uint8Array(await file.arrayBuffer())).toEqual(IMAGE);
    });

    it('元数据解不开的附件、正文解不开的笔记不导出，别的照常', async () => {
        const source = vaultPlainSource(
            {
                snapshot: () => a.library.snapshot(),
                notes: {
                    ...a.library.notes,
                    get: (id) => (id === trashedId ? Promise.reject(new Error('解不开')) : a.library.notes.get(id)),
                },
            },
            { info: () => Promise.reject(new Error('解不开')), blob: () => Promise.reject(new Error('解不开')) },
        );
        const pulled = await source.pull();
        expect(pulled.attachments).toEqual([]);
        expect(pulled.notes).toHaveLength(2);
        expect((await source.contents([noteId, trashedId])).map((content) => content.id)).toEqual([noteId]);
    });
});

describe('导入到另一个实例的私密笔记本', () => {
    const derive = passwordKekWith((password, salt, kdf) => deriveVaultPasswordKeys(password, salt, kdf));

    /** 把一个读出来就是明文的包写进乙的私密笔记本。 */
    async function importInto(plain: Parameters<typeof importPackage>[0]) {
        const b = instance('instance-b', uuid(0xf2));
        const uploaded: { name: string; type: string; bytes: Uint8Array }[] = [];
        const report = await importPackage(
            plain,
            vaultImportDeps(importBase(), b.library, async (file) => {
                uploaded.push({ name: file.name, type: file.type, bytes: new Uint8Array(await file.arrayBuffer()) });
                return { id: uuid(0x7000 + uploaded.length) };
            }),
        );
        return { b, report, uploaded };
    }

    it('加密的包：二级密码不对解不开；对了之后读成明文，用乙的密钥重新加密写进去', async () => {
        const zip = new ZipWriter();
        zip.add('manifest.json', '{"kind":"securenote-export","format":1,"vault":"encrypted"}');
        await writeEncryptedVault(
            zip,
            vaultCipherSource(a.server, async () => cipherBody, keyExport),
            { instanceId: a.keys.instanceId, includeAttachments: true },
        );
        const reader = await ZipReader.open(zip.finish());

        await expect(unlockVaultPackage(reader, { password: '不对的密码' }, derive)).rejects.toBeInstanceOf(
            WrongVaultSecretError,
        );
        const context = await unlockVaultPackage(reader, { password: PASSWORD }, derive);
        expect(context).toEqual({ vaultKey: a.keys.vaultKey, instanceId: 'instance-a', vkId: a.keys.vkId });
        const decrypted = await decryptVaultPackage(reader, context, attachmentIds);
        expect(decrypted.undecryptable).toBe(0);

        const { b, report, uploaded } = await importInto(decrypted.reader);
        // 回收站里的那一篇不导入
        expect(report).toMatchObject({ folders: 1, notes: 1, attachments: 1, skippedTrashed: 1, failed: [] });
        expect(uploaded).toEqual([{ name: FILE_NAME, type: 'image/png', bytes: IMAGE }]);

        // 乙的服务端手里只有密文
        for (const plain of [FOLDER_NAME, TITLE, BODY, FILE_NAME]) expect(b.server.wire).not.toContain(plain);
        const row = [...b.server.notes.values()][0]!;
        // 新的 id，原来的时间
        expect(row.id).not.toBe(noteId);
        expect(row).toMatchObject({ created_at: 3000, updated_at: 4000, pinned: true });
        // 密文绑定的是乙：甲的密钥解不开，乙的数据源读得出来
        const snapshot = b.library.snapshot();
        expect(snapshot.folders.map((folder) => folder.name)).toEqual([FOLDER_NAME]);
        expect(snapshot.notes.map((note) => note.title)).toEqual([TITLE]);
        expect(snapshot.notes[0]!.folder_id).toBe(snapshot.folders[0]!.id);
        const detail = await b.library.notes.get(row.id);
        expect(detail.markdown).toBe(`${BODY}\n\n![](sn-attachment:${uuid(0x7001)})`);
        const foreign = new VaultLibrary({ api: b.server, crypto: vaultCrypto, keys: a.keys });
        await pullAll(foreign);
        expect(foreign.snapshot().notes).toEqual([]);
    });

    it('明文的包：直接读 vault/ 下的那一份', async () => {
        const { reader } = await exported('plain', true);
        const { b, report, uploaded } = await importInto(plainVaultReader(reader));
        expect(report).toMatchObject({ folders: 1, notes: 1, attachments: 1, skippedTrashed: 1, failed: [] });
        expect(uploaded[0]!.bytes).toEqual(IMAGE);
        expect(b.library.snapshot().notes.map((note) => note.title)).toEqual([TITLE]);
        expect(b.server.wire).not.toContain(TITLE);
    });

    it('实例没有启用附件时附件被跳过，笔记照常导入', async () => {
        const { reader } = await exported('plain', true);
        const b = instance('instance-b', uuid(0xf2));
        const report = await importPackage(plainVaultReader(reader), vaultImportDeps(importBase(), b.library, null));
        expect(report).toMatchObject({ notes: 1, attachments: 0, skippedAttachments: [FILE_NAME] });
        // 没带过来的附件不声明引用
        const create = b.server.requests.find(
            (request) => (request.body as { type?: string } | null)?.type === 'note.create',
        )!.body as { attachment_ids: string[] };
        expect(create.attachment_ids).toEqual([]);
    });

    it('被拒绝的条目记进报告，别的照常；导入不会产生的变更直接报错', async () => {
        const b = instance('instance-b', uuid(0xf2));
        const push = vaultImportPush(b.library);
        await expect(
            push({ mutation_id: 'm-000009', type: 'folder.put', id: uuid(0x30), name: '', sort_key: 'a1' }),
        ).rejects.toMatchObject({ code: 'invalid_request' });
        await expect(push({ mutation_id: 'm-000010', type: 'note.purge', id: uuid(0x31) })).rejects.toThrow(
            'Import never produces this mutation',
        );
        await expect(
            push({ mutation_id: 'm-000011', type: 'folder.put', id: uuid(0x32), name: '好的', sort_key: 'a1' }),
        ).resolves.toMatchObject({ status: 'ok', mutation_id: 'm-000011' });
    });
});

describe('导入结果的说明', () => {
    const text = TRANSFER_TEXT;
    const report = (fields: Partial<ImportReport> = {}): ImportReport => ({
        folders: 1,
        notes: 2,
        attachments: 0,
        skippedTrashed: 0,
        skippedAttachments: [],
        failed: [],
        vault: 'none',
        ...fields,
    });

    it('包里没有私密部分：只说普通区的', () => {
        expect(describeImportReport(report(), true)).toEqual([text.imported(1, 2, 0)]);
    });

    it('私密部分的数量单独列出来，连同跳过的、失败的、解不开的', () => {
        const lines = describeImportReport(report({ vault: 'encrypted' }), true, {
            status: 'imported',
            undecryptable: 1,
            report: report({
                folders: 3,
                notes: 4,
                attachments: 5,
                skippedTrashed: 2,
                skippedAttachments: ['a.png'],
                failed: [{ title: 'x', reason: 'y' }],
            }),
        });
        expect(lines).toEqual([
            text.imported(1, 2, 0),
            '私密笔记本：已导入 4 篇笔记、3 个文件夹、5 个附件',
            text.vault.skippedTrashed(2),
            text.vault.skippedAttachments(1),
            text.vault.failedItems(1),
            text.vault.undecryptable(1),
        ]);
    });

    it('没有导入的原因各有说法', () => {
        const base = report({ vault: 'plain' });
        expect(describeImportReport(base, true, { status: 'skipped', reason: 'locked' }).at(-1)).toBe(
            text.vault.skippedLocked,
        );
        expect(describeImportReport(base, true, { status: 'skipped', reason: 'cancelled' }).at(-1)).toBe(
            text.vault.skippedCancelled,
        );
        expect(describeImportReport(base, true, { status: 'failed', reason: '网络断了' }).at(-1)).toBe(
            '包里的私密笔记本没有导入：网络断了',
        );
        // 没有处理过私密部分（例如由别处调用）：只说明包里有
        expect(describeImportReport(base, true).at(-1)).toBe(text.vaultSkipped);
        expect(describeImportReport(report({ vault: 'backup' }), true).at(-1)).toBe(text.vaultInBackup);
    });
});
