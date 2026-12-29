// 私密笔记本的数据源：写的时候先加密再推送，读的时候解密；变更的结果转成和普通区的接口相同的结果或错误。
// 用的是真的加密包和一个内存里的假服务端（test/support/fake-vault.ts）。
import type { Note } from '@securenote/api-contract';
import * as vaultCrypto from '@securenote/crypto';
import { createPinia, setActivePinia } from 'pinia';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { defineFoldersStore } from '../app/features/folders/core/folders.store';
import type { Draft } from '../app/features/notes/core/note-session';
import { ContentTooLargeError } from '../app/features/notes/core/notes.gateway';
import { defineNotesStore } from '../app/features/notes/core/notes.store';
import { ApiError, CLIENT_ERROR } from '../app/features/shell/core/api';
import { createVaultDrafts, type StoredVaultDraft } from '../app/features/vault/core/vault-drafts';
import { type BrokenItem, VaultLibrary } from '../app/features/vault/core/vault-library';
import { newMutationId, uuidv7 } from '../app/utils/helper/id';
import { FakeVaultStream } from './support/fake-vault';

const INSTANCE_ID = '0192f3a4-0000-7000-8000-000000000001';
const VK_ID = '0192f3a4-0000-7000-8000-000000000002';

const RICH_DOC = {
    type: 'doc',
    content: [{ type: 'paragraph', content: [{ type: 'text', text: '牛奶、鸡蛋、面包' }] }],
};

function unlock(server: FakeVaultStream, vaultKey: Uint8Array = vaultCrypto.generateVaultKey()) {
    const broken: BrokenItem[][] = [];
    const onServerLocked = vi.fn();
    const library = new VaultLibrary({
        api: server,
        crypto: vaultCrypto,
        keys: { vaultKey, vkId: VK_ID, instanceId: INSTANCE_ID },
        onServerLocked,
        onBrokenChange: (items) => broken.push(items),
    });
    return { library, vaultKey, onServerLocked, broken: () => broken.at(-1) ?? [] };
}

/** 从游标 0 拉到底，像解锁之后那样。 */
async function pullAll(library: VaultLibrary): Promise<{ notes: Note[]; folderNames: string[]; deleted: string[] }> {
    const notes: Note[] = [];
    const folderNames: string[] = [];
    const deleted: string[] = [];
    for (let cursor = 0, more = true; more;) {
        const page = await library.notes.syncChanges(cursor);
        // 解密后的条目放在普通流的数组里，私密的数组是空的
        expect(page.vault_notes).toEqual([]);
        expect(page.vault_folders).toEqual([]);
        notes.push(...page.notes);
        folderNames.push(...page.folders.map((folder) => folder.name));
        deleted.push(...page.deleted.map((item) => item.id));
        cursor = page.next_cursor;
        more = page.has_more;
    }
    return { notes, folderNames, deleted };
}

const createBody = (fields: Partial<Parameters<VaultLibrary['notes']['create']>[0]> = {}) => ({
    mutation_id: newMutationId(),
    id: uuidv7(),
    folder_id: null,
    title: '购物清单',
    pinned: false,
    format: 'rich',
    doc: JSON.stringify(RICH_DOC),
    markdown: '牛奶、鸡蛋、面包',
    excerpt: '牛奶、鸡蛋、面包',
    schema_version: 1,
    ...fields,
});

const saveBody = (base: number, fields: Record<string, unknown> = {}) => ({
    mutation_id: newMutationId(),
    base_content_version: base,
    format: 'markdown',
    doc: null,
    markdown: '# 绝密计划\n\n周五晚上行动',
    excerpt: '绝密计划 周五晚上行动',
    schema_version: 0,
    updated_at: 1_790_000_100_000,
    ...fields,
});

const codeOf = (error: unknown): string | null => (error instanceof ApiError ? error.code : null);

describe('写入：发出去的只有密文', () => {
    it('新建文件夹和笔记、改标题、保存正文：任何请求里都没有明文的名称、标题、摘要和正文', async () => {
        const server = new FakeVaultStream();
        const { library } = unlock(server);

        const { folder } = await library.folderTree.put(uuidv7(), {
            mutation_id: newMutationId(),
            name: '私人账目',
            parent_id: null,
            sort_key: 'a1',
        });
        expect(folder.name).toBe('私人账目');
        const { note } = await library.notes.create(createBody({ folder_id: folder.id }));
        expect(note).toMatchObject({ title: '购物清单', excerpt: '牛奶、鸡蛋、面包', content_version: 1 });
        await library.notes.patch(note.id, { mutation_id: newMutationId(), title: '银行卡密码' });
        await library.notes.saveContent(note.id, saveBody(1));

        expect(server.count('push')).toBe(4);
        for (const plain of ['私人账目', '购物清单', '银行卡密码', '牛奶', '绝密计划', '周五晚上行动', 'paragraph']) {
            expect(server.wire, plain).not.toContain(plain);
        }
        // 每个变更都没有带明文字段
        for (const { body } of server.requests) {
            for (const field of ['name', 'title', 'doc', 'markdown', 'excerpt']) {
                expect(body as Record<string, unknown>).not.toHaveProperty(field);
            }
        }

        // 服务端手里的是对应种类的密文信封：SN、版本 1、种类编号
        const kindOf = (text: string) => [...vaultCrypto.envelopeFromText(text).subarray(0, 4)];
        const storedFolder = server.folders.get(folder.id)!;
        const storedNote = server.notes.get(note.id)!;
        expect(kindOf(storedFolder.meta_enc)).toEqual([0x53, 0x4e, 1, 5]);
        expect(kindOf(storedFolder.wrapped_dek)).toEqual([0x53, 0x4e, 1, 2]);
        expect(kindOf(storedNote.meta_enc)).toEqual([0x53, 0x4e, 1, 3]);
        expect(kindOf(storedNote.wrapped_dek)).toEqual([0x53, 0x4e, 1, 2]);
        expect(kindOf(storedNote.content_enc)).toEqual([0x53, 0x4e, 1, 4]);
        // 被加密的密钥长度是固定的
        expect(storedNote.wrapped_dek).toHaveLength(102);
        // 类型、置顶、所在文件夹是明文（服务端要用它们）
        expect(storedNote).toMatchObject({ format: 'markdown', folder_id: folder.id, content_version: 2 });
    });

    it('每个条目有自己的密钥；同样的内容加密两次，密文不同', async () => {
        const server = new FakeVaultStream();
        const { library } = unlock(server);
        const a = (await library.notes.create(createBody())).note;
        const b = (await library.notes.create(createBody())).note;
        const [rowA, rowB] = [server.notes.get(a.id)!, server.notes.get(b.id)!];
        expect(rowA.wrapped_dek).not.toBe(rowB.wrapped_dek);
        expect(rowA.meta_enc).not.toBe(rowB.meta_enc);
        expect(rowA.content_enc).not.toBe(rowB.content_enc);
    });

    it('密文超过 768 KiB：保存前在本地拦下，不发请求', async () => {
        const server = new FakeVaultStream();
        const { library } = unlock(server);
        const { note } = await library.notes.create(createBody({ format: 'markdown', doc: null, schema_version: 0 }));
        const before = server.count('push');
        // 明文 768 KiB 整，加上信封和 JSON 的外壳就超了
        const huge = saveBody(1, { markdown: 'x'.repeat(768 * 1024) });
        await expect(library.notes.saveContent(note.id, huge)).rejects.toBeInstanceOf(ContentTooLargeError);
        await expect(library.notes.create(createBody({ markdown: 'x'.repeat(800 * 1024) }))).rejects.toBeInstanceOf(
            ContentTooLargeError,
        );
        expect(server.count('push')).toBe(before);
        // 略小一点的可以保存
        await expect(
            library.notes.saveContent(note.id, saveBody(1, { markdown: 'x'.repeat(700 * 1024) })),
        ).resolves.toMatchObject({ content_version: 2 });
    });

    it('标题和文件夹名称的长度服务端看不到，由客户端自己守住', async () => {
        const server = new FakeVaultStream();
        const { library } = unlock(server);
        const { note } = await library.notes.create(createBody());
        const before = server.count('push');
        const tooLong = library.notes.patch(note.id, { mutation_id: newMutationId(), title: '长'.repeat(501) });
        await expect(tooLong.catch(codeOf)).resolves.toBe('too_large');
        const longName = library.folderTree.put(uuidv7(), {
            mutation_id: newMutationId(),
            name: '长'.repeat(201),
            sort_key: 'a1',
        });
        await expect(longName.catch(codeOf)).resolves.toBe('too_large');
        const blank = library.folderTree.put(uuidv7(), { mutation_id: newMutationId(), name: '  ', sort_key: 'a1' });
        await expect(blank.catch(codeOf)).resolves.toBe('invalid_request');
        expect(server.count('push')).toBe(before);
        // 按 Unicode 字符计：500 个表情符号不超
        await expect(
            library.notes.patch(note.id, { mutation_id: newMutationId(), title: '😀'.repeat(500) }),
        ).resolves.toMatchObject({ note: { title: '😀'.repeat(500) } });
    });
});

describe('读取：重新解锁之后能读回来', () => {
    async function seed() {
        const server = new FakeVaultStream();
        const first = unlock(server);
        const { folder } = await first.library.folderTree.put(uuidv7(), {
            mutation_id: newMutationId(),
            name: '私人账目',
            sort_key: 'a1',
        });
        const rich = (await first.library.notes.create(createBody({ folder_id: folder.id }))).note;
        const markdown = (
            await first.library.notes.create(
                createBody({ title: '旧标题', format: 'markdown', doc: null, markdown: '草稿', schema_version: 0 }),
            )
        ).note;
        await first.library.notes.patch(markdown.id, { mutation_id: newMutationId(), title: '会议记录', pinned: true });
        await first.library.notes.saveContent(markdown.id, saveBody(1));
        first.library.close();
        return { server, vaultKey: new Uint8Array(first.vaultKey), folder, rich, markdown };
    }

    it('拉取全部元数据并在内存里解密：标题、摘要、文件夹名称都对', async () => {
        const { server, vaultKey, folder, rich, markdown } = await seed();
        server.pageSize = 2; // 翻页到底
        const { library } = unlock(server, vaultKey);
        const pulled = await pullAll(library);
        expect(server.count('changes')).toBeGreaterThan(1);
        expect(pulled.folderNames).toEqual(['私人账目']);
        const byId = new Map(pulled.notes.map((note) => [note.id, note]));
        expect(byId.get(rich.id)).toMatchObject({
            title: '购物清单',
            excerpt: '牛奶、鸡蛋、面包',
            folder_id: folder.id,
        });
        // 保存正文时摘要跟着换了，标题是后来改的那个
        expect(byId.get(markdown.id)).toMatchObject({
            title: '会议记录',
            excerpt: '绝密计划 周五晚上行动',
            pinned: true,
            format: 'markdown',
            content_version: 2,
        });
        expect((await library.folderTree.list()).map((item) => item.name)).toEqual(['私人账目']);
    });

    it('读正文：富文本和 Markdown 都原样读回，版本号对得上', async () => {
        const { server, vaultKey, rich, markdown } = await seed();
        const { library } = unlock(server, vaultKey);
        await pullAll(library);

        const richDetail = await library.notes.get(rich.id);
        expect(richDetail.note).toMatchObject({ id: rich.id, title: '购物清单', format: 'rich', content_version: 1 });
        expect(JSON.parse(richDetail.doc!)).toEqual(RICH_DOC);
        // 字符串形式也和保存时的逐字相同：草稿和服务端的内容是不是一样，是按字符串比较的
        expect(richDetail.doc).toBe(JSON.stringify(RICH_DOC));
        expect(richDetail.markdown).toBe('牛奶、鸡蛋、面包');

        const markdownDetail = await library.notes.get(markdown.id);
        expect(markdownDetail).toMatchObject({ doc: null, markdown: '# 绝密计划\n\n周五晚上行动' });
        expect(markdownDetail.note.content_version).toBe(2);
        expect(server.count('contents')).toBe(2);
    });

    it('用另一把 Vault Key：一个条目都解不开，但也不会崩', async () => {
        const { server, markdown } = await seed();
        const other = unlock(server);
        const pulled = await pullAll(other.library);
        expect(pulled.notes).toEqual([]);
        expect(pulled.folderNames).toEqual(['（无法解密的文件夹）']);
        expect(other.broken()).toHaveLength(3);
        await expect(other.library.notes.get(markdown.id).catch(codeOf)).resolves.toBe('not_found');
    });

    it('不存在的笔记：not_found', async () => {
        const { server, vaultKey } = await seed();
        const { library } = unlock(server, vaultKey);
        await pullAll(library);
        await expect(library.notes.get(uuidv7()).catch(codeOf)).resolves.toBe('not_found');
    });
});

describe('变更的结果转成普通区接口的结果或错误', () => {
    it('conflict：基准版本过期，错误详情里是服务端当前的元数据（解密后的）', async () => {
        const server = new FakeVaultStream();
        const mine = unlock(server);
        const { note } = await mine.library.notes.create(
            createBody({ format: 'markdown', doc: null, schema_version: 0 }),
        );

        // 另一台设备（同一把 Vault Key）先保存了一次，并改了标题
        const other = unlock(server, new Uint8Array(mine.vaultKey));
        await pullAll(other.library);
        await other.library.notes.patch(note.id, { mutation_id: newMutationId(), title: '别处改的标题' });
        await other.library.notes.saveContent(note.id, saveBody(1, { markdown: '别处的内容', excerpt: '别处的内容' }));

        const error = await mine.library.notes.saveContent(note.id, saveBody(1)).catch((reason: unknown) => reason);
        expect(error).toBeInstanceOf(ApiError);
        expect(error).toMatchObject({ code: 'conflict', status: 409 });
        const current = (error as ApiError).details.note as Note;
        expect(current).toMatchObject({
            id: note.id,
            title: '别处改的标题',
            excerpt: '别处的内容',
            content_version: 2,
        });

        // 「用我的版本覆盖」：以服务端的最新版本为基准重新提交，修订号跟着变
        await expect(mine.library.notes.saveContent(note.id, saveBody(2))).resolves.toMatchObject({
            content_version: 3,
        });
        const detail = await other.library.notes.get(note.id);
        expect(detail.markdown).toBe('# 绝密计划\n\n周五晚上行动');
        // 覆盖的是正文，别处改的标题还在
        expect(server.notes.get(note.id)!.content_version).toBe(3);
        expect((await pullAll(unlock(server, new Uint8Array(mine.vaultKey)).library)).notes[0]!.title).toBe(
            '别处改的标题',
        );
    });

    it('同一个保存再来一次（响应丢了）：按成功处理，不是冲突', async () => {
        const server = new FakeVaultStream();
        const { library } = unlock(server);
        const { note } = await library.notes.create(createBody({ format: 'markdown', doc: null, schema_version: 0 }));
        const body = saveBody(1);
        await expect(library.notes.saveContent(note.id, body)).resolves.toMatchObject({ content_version: 2 });
        // 重试：同一个变更 id、同一份内容
        await expect(library.notes.saveContent(note.id, body)).resolves.toMatchObject({ content_version: 2 });
        expect((await library.notes.get(note.id)).markdown).toBe(body.markdown);
    });

    it('响应丢了之后重发同一个保存：原样再发上一次的正文密文，服务端才能比较出正文没变（D44）', async () => {
        const server = new FakeVaultStream();
        const { library } = unlock(server);
        const { note } = await library.notes.create(createBody({ format: 'markdown', doc: null, schema_version: 0 }));
        const body = saveBody(1);
        server.loseNextPushResponse = true;
        const lost = await library.notes.saveContent(note.id, body).catch((reason: unknown) => reason);
        expect(codeOf(lost)).toBe(CLIENT_ERROR.network);
        await expect(library.notes.saveContent(note.id, body)).resolves.toMatchObject({ content_version: 2 });
        // 下一次保存是新的变更：重新加密
        await library.notes.saveContent(note.id, saveBody(2, { markdown: '下一版' }));
        const sent = server.requests
            .filter((request) => request.op === 'push')
            .map((request) => request.body as { type: string; content_enc?: string })
            .filter((mutation) => mutation.type === 'note.put_content')
            .map((mutation) => mutation.content_enc);
        expect(sent).toHaveLength(3);
        expect(sent[1]).toBe(sent[0]);
        expect(sent[2]).not.toBe(sent[0]);
    });

    it('gone：笔记已经被物理删除，保存、改标题、删除都是 gone', async () => {
        const server = new FakeVaultStream();
        const mine = unlock(server);
        const { note } = await mine.library.notes.create(createBody());
        const other = unlock(server, new Uint8Array(mine.vaultKey));
        await pullAll(other.library);
        await other.library.notes.trash(note.id);
        await other.library.notes.purge('note', note.id);

        const error = await mine.library.notes.saveContent(note.id, saveBody(1)).catch((reason: unknown) => reason);
        expect(error).toMatchObject({ code: 'gone', status: 410 });
        await expect(
            mine.library.notes.patch(note.id, { mutation_id: newMutationId(), title: 'x' }).catch(codeOf),
        ).resolves.toBe('gone');
        // 另存为新笔记：新的 id、新的密钥
        const copy = (await mine.library.notes.create(createBody({ title: '购物清单（另存）' }))).note;
        expect(copy.id).not.toBe(note.id);
        expect(server.notes.get(copy.id)).toBeDefined();
    });

    it('rejected：带着服务端的错误码抛出', async () => {
        const server = new FakeVaultStream();
        const { library } = unlock(server);
        // 没有名称的新文件夹在本地就拦下了；这里让服务端拒绝一个缺排序键的
        const error = await library.folderTree
            .put(uuidv7(), { mutation_id: newMutationId(), name: '没有排序键' })
            .catch((reason: unknown) => reason);
        expect(error).toMatchObject({ code: 'invalid_request', status: 400 });
    });

    it('adjusted：目标文件夹已经没有了，改放到最外层', async () => {
        const server = new FakeVaultStream();
        const { library } = unlock(server);
        const result = await library.notes.create(createBody({ folder_id: uuidv7() }));
        expect(result).toMatchObject({ adjusted: true, note: { folder_id: null } });
    });

    it('冲突副本：新的 id，重新加密，用的是新的密钥', async () => {
        const server = new FakeVaultStream();
        const { library } = unlock(server);
        const original = (await library.notes.create(createBody())).note;
        const copy = (await library.notes.create(createBody({ title: '购物清单（冲突副本 11-27 16:00）' }))).note;
        expect(copy.title).toBe('购物清单（冲突副本 11-27 16:00）');
        const [a, b] = [server.notes.get(original.id)!, server.notes.get(copy.id)!];
        expect(b.wrapped_dek).not.toBe(a.wrapped_dek);
        // 把原笔记的密文搬到副本上：解不开（密文绑定在它所属的条目上）
        server.notes.set(copy.id, {
            ...b,
            content_enc: a.content_enc,
            meta_enc: a.meta_enc,
            wrapped_dek: a.wrapped_dek,
        });
        await expect(library.notes.get(copy.id).catch(codeOf)).resolves.toBe(CLIENT_ERROR.undecryptable);
        expect(server.wire).not.toContain('冲突副本');
    });
});

describe('解不开的条目', () => {
    async function seed() {
        const server = new FakeVaultStream();
        const first = unlock(server);
        const { folder } = await first.library.folderTree.put(uuidv7(), {
            mutation_id: newMutationId(),
            name: '账目',
            sort_key: 'a1',
        });
        const inside = (await first.library.notes.create(createBody({ folder_id: folder.id, title: '文件夹里的' })))
            .note;
        const good = (await first.library.notes.create(createBody({ title: '完好的' }))).note;
        const bad = (await first.library.notes.create(createBody({ title: '会被弄坏的' }))).note;
        return { server, vaultKey: new Uint8Array(first.vaultKey), folder, inside, good, bad };
    }

    it('密文损坏、被换成别的条目的密文：标成「无法解密」单独列出，其余照常', async () => {
        const { server, vaultKey, good, bad, inside } = await seed();
        // 把一篇笔记的元数据换成另一篇的（密文本身是合法的，只是不属于这里）
        server.notes.set(bad.id, { ...server.notes.get(bad.id)!, meta_enc: server.notes.get(good.id)!.meta_enc });

        const second = unlock(server, vaultKey);
        const pulled = await pullAll(second.library);
        expect(pulled.notes.map((note) => note.title).sort()).toEqual(['完好的', '文件夹里的']);
        expect(second.broken()).toEqual([expect.objectContaining({ id: bad.id, type: 'note' })]);
        // 对界面来说这一篇没有了
        expect(pulled.deleted).toContain(bad.id);
        await expect(second.library.notes.get(bad.id).catch(codeOf)).resolves.toBe('not_found');
        // 其余的照常能读
        expect((await second.library.notes.get(inside.id)).markdown).toBe('牛奶、鸡蛋、面包');

        // 只能删掉它
        await second.library.purgeBroken(bad.id);
        expect(server.notes.has(bad.id)).toBe(false);
        expect(second.broken()).toEqual([]);
    });

    it('正文的密文被截断、被换成旧版本：打开时报「无法解密」，列表不受影响', async () => {
        const { server, vaultKey, good } = await seed();
        const second = unlock(server, vaultKey);
        await pullAll(second.library);
        const original = server.notes.get(good.id)!;
        await second.library.notes.saveContent(good.id, saveBody(1));

        // 旧版本的正文配上新的版本号：修订号在附加认证数据里，对不上
        server.notes.set(good.id, { ...server.notes.get(good.id)!, content_enc: original.content_enc });
        await expect(second.library.notes.get(good.id).catch(codeOf)).resolves.toBe(CLIENT_ERROR.undecryptable);
        // 截断
        server.notes.set(good.id, { ...server.notes.get(good.id)!, content_enc: original.content_enc.slice(0, 80) });
        await expect(second.library.notes.get(good.id).catch(codeOf)).resolves.toBe(CLIENT_ERROR.undecryptable);
        // 不是 Base64URL
        server.notes.set(good.id, { ...server.notes.get(good.id)!, content_enc: '不是密文' });
        await expect(second.library.notes.get(good.id).catch(codeOf)).resolves.toBe(CLIENT_ERROR.undecryptable);
    });

    it('解不开的文件夹留在树上（里面的内容还能找到），改名之后修好', async () => {
        const { server, vaultKey, folder, inside } = await seed();
        server.folders.set(folder.id, {
            ...server.folders.get(folder.id)!,
            wrapped_dek: server.notes.get(inside.id)!.wrapped_dek,
        });

        const second = unlock(server, vaultKey);
        const pulled = await pullAll(second.library);
        expect(pulled.folderNames).toEqual(['（无法解密的文件夹）']);
        expect(second.broken()).toEqual([expect.objectContaining({ id: folder.id, type: 'folder' })]);
        expect(pulled.notes.find((note) => note.id === inside.id)?.folder_id).toBe(folder.id);

        // 文件夹的密钥只保护名称：改名时换一把新的
        const renamed = await second.library.folderTree.put(folder.id, {
            mutation_id: newMutationId(),
            name: '账目（修复）',
        });
        expect(renamed.folder.name).toBe('账目（修复）');
        expect(second.broken()).toEqual([]);
        const third = unlock(server, vaultKey);
        expect((await pullAll(third.library)).folderNames).toEqual(['账目（修复）']);
        expect(third.broken()).toEqual([]);
    });
});

describe('回收站和搜索都在内存里算', () => {
    async function seed() {
        const server = new FakeVaultStream();
        const { library, vaultKey } = unlock(server);
        const folder = (
            await library.folderTree.put(uuidv7(), { mutation_id: newMutationId(), name: '旅行', sort_key: 'a1' })
        ).folder;
        const child = (
            await library.folderTree.put(uuidv7(), {
                mutation_id: newMutationId(),
                name: '日本',
                parent_id: folder.id,
                sort_key: 'a1',
            })
        ).folder;
        const loose = (await library.notes.create(createBody({ title: '散装笔记' }))).note;
        const inFolder = (await library.notes.create(createBody({ title: '行程', folder_id: folder.id }))).note;
        const inChild = (await library.notes.create(createBody({ title: '签证', folder_id: child.id }))).note;
        return { server, library, vaultKey, folder, child, loose, inFolder, inChild };
    }

    it('回收站：只列直接被删除的；不调用服务端', async () => {
        const { server, library, folder, child, loose, inFolder } = await seed();
        expect(await library.notes.listTrash(null, 50)).toEqual({ folders: [], notes: [], next_cursor: null });

        await library.notes.trash(loose.id);
        await library.notes.trash(inFolder.id);
        await library.folderTree.trash(folder.id);
        const before = server.requests.length;
        const trash = await library.notes.listTrash(null, 50);
        expect(server.requests.length).toBe(before);
        // 文件夹里面的内容（子文件夹、里面单独删过的笔记）不单独列出，恢复文件夹时一起回来
        expect(trash.folders.map((item) => item.name)).toEqual(['旅行']);
        expect(trash.notes.map((item) => item.title)).toEqual(['散装笔记']);
        expect(trash.next_cursor).toBeNull();
        // 文件夹进了回收站，树上就没有它和它下面的了
        expect(await library.folderTree.list()).toEqual([]);

        // 恢复文件夹：它下面的回到树上，里面单独删过的那篇重新出现在回收站里
        const restored = await library.notes.restore('folder', folder.id);
        expect(restored).toMatchObject({ adjusted: false, folder: { id: folder.id, deleted_at: null } });
        expect((await library.folderTree.list()).map((item) => item.id).sort()).toEqual([folder.id, child.id].sort());
        expect((await library.notes.listTrash(null, 50)).notes.map((item) => item.title).sort()).toEqual([
            '散装笔记',
            '行程',
        ]);
        const back = await library.notes.restore('note', loose.id);
        expect(back.note).toMatchObject({ title: '散装笔记', deleted_at: null });
    });

    it('物理删除：不在回收站里的不许删；文件夹没删完时用同一个变更接着发', async () => {
        const { server, library, folder, loose, inFolder, inChild } = await seed();
        await expect(library.notes.purge('note', loose.id).catch(codeOf)).resolves.toBe('conflict');
        expect(server.notes.has(loose.id)).toBe(true);

        await library.folderTree.trash(folder.id);
        server.purgeBatch = 1; // 一次请求只删得掉一篇
        const before = server.requests.length;
        expect(await library.notes.purge('folder', folder.id)).toEqual({ has_more: true });
        expect(await library.notes.purge('folder', folder.id)).toEqual({ has_more: false });
        const sent = server.requests
            .slice(before)
            .map((request) => request.body as { mutation_id: string; type: string });
        expect(sent.map((item) => item.type)).toEqual(['folder.purge', 'folder.purge']);
        expect(sent[0]!.mutation_id).toBe(sent[1]!.mutation_id);

        expect(server.folders.size).toBe(0);
        expect([...server.notes.keys()]).toEqual([loose.id]);
        // 内存里的那一份也跟着没了
        expect(await library.notes.listTrash(null, 50)).toMatchObject({ folders: [], notes: [] });
        await expect(library.notes.get(inFolder.id).catch(codeOf)).resolves.toBe('not_found');
        await expect(library.notes.get(inChild.id).catch(codeOf)).resolves.toBe('not_found');
    });

    it('搜索：标题和摘要在内存里搜（和普通区同一段逻辑），正文取密文回来在本机搜，关键词不发出去', async () => {
        const { server, library } = await seed();
        setActivePinia(createPinia());
        const useFolders = defineFoldersStore('test-vault-folders', library.folderTree);
        const useNotes = defineNotesStore('test-vault-notes', {
            gateway: library.notes,
            useFolders: () => useFolders(),
        });
        await useFolders().load();
        const notes = useNotes();
        notes.replaceAll((await pullAll(library)).notes);
        notes.setReady(true);

        await notes.open({ kind: 'search', keyword: '签证' });
        expect(notes.items.map((note) => note.title)).toEqual(['签证']);
        // 摘要也搜得到；英文不区分大小写
        await notes.open({ kind: 'search', keyword: '鸡蛋' });
        expect(notes.items).toHaveLength(3);
        await notes.open({ kind: 'search', keyword: '没有这个词' });
        expect(notes.items).toEqual([]);
        expect(notes.hasMore).toBe(false);
        // 正文只在第一次搜时取
        expect(server.count('contents')).toBe(1);
        expect(server.wire).not.toContain('签证');
    });
});

describe('同步与上锁', () => {
    it('增量拉取：别处的改动和物理删除都合并进来', async () => {
        const server = new FakeVaultStream();
        const mine = unlock(server);
        const { note } = await mine.library.notes.create(createBody());
        const second = (await mine.library.notes.create(createBody({ title: '第二篇' }))).note;
        const first = await mine.library.notes.syncChanges(0);
        expect(first.notes).toHaveLength(2);

        const other = unlock(server, new Uint8Array(mine.vaultKey));
        await pullAll(other.library);
        await other.library.notes.patch(note.id, { mutation_id: newMutationId(), title: '在别处改过' });
        await other.library.notes.trash(second.id);
        await other.library.notes.purge('note', second.id);

        const next = await mine.library.notes.syncChanges(first.next_cursor);
        expect(next.notes.map((item) => item.title)).toEqual(['在别处改过']);
        expect(next.deleted).toEqual([{ type: 'note', id: second.id }]);
        await expect(mine.library.notes.get(second.id).catch(codeOf)).resolves.toBe('not_found');
    });

    it('探测：序号来自私密流；服务端的解锁态没有了就报告', async () => {
        const server = new FakeVaultStream();
        const { library, onServerLocked } = unlock(server);
        await library.notes.create(createBody());
        expect(await library.notes.syncHead()).toMatchObject({ vault: 1 });
        expect(onServerLocked).not.toHaveBeenCalled();
        server.locked = true;
        expect(await library.notes.syncHead()).toMatchObject({ vault: null });
        expect(onServerLocked).toHaveBeenCalledOnce();
    });

    it('上锁之后：密钥清零，任何读写都按「未解锁」失败，不再发请求', async () => {
        const server = new FakeVaultStream();
        const { library } = unlock(server);
        const { note } = await library.notes.create(createBody());
        library.close();
        const before = server.requests.length;
        await expect(library.notes.get(note.id).catch(codeOf)).resolves.toBe('vault_locked');
        await expect(library.notes.saveContent(note.id, saveBody(1)).catch(codeOf)).resolves.toBe('vault_locked');
        await expect(library.notes.syncChanges(0).catch(codeOf)).resolves.toBe('vault_locked');
        await expect(library.folderTree.list().catch(codeOf)).resolves.toBe('vault_locked');
        expect(server.requests.length).toBe(before);
    });
});

describe('草稿：加密之后才写进本机', () => {
    function memoryTable() {
        const rows = new Map<string, StoredVaultDraft>();
        return {
            rows,
            get: async (id: string) => rows.get(id) ?? null,
            set: async (id: string, value: StoredVaultDraft) => void rows.set(id, value),
            remove: async (id: string) => void rows.delete(id),
            count: async () => rows.size,
            keys: async () => [...rows.keys()],
            entries: async () => [...rows.entries()],
            clear: async () => rows.clear(),
        };
    }

    const draft: Draft = {
        baseVersion: 1,
        savedAt: 1_790_000_000_000,
        document: {
            format: 'markdown',
            doc: null,
            markdown: '还没保存的秘密',
            excerpt: '还没保存的秘密',
            schemaVersion: 0,
        },
    };

    it('写进去的是密文；解锁着能读回，上锁之后读不出来也写不进去', async () => {
        const server = new FakeVaultStream();
        const { library, vaultKey } = unlock(server);
        const { note } = await library.notes.create(createBody());
        const table = memoryTable();
        let current: VaultLibrary | null = library;
        const drafts = createVaultDrafts(table, () => current);

        await drafts.set(note.id, draft);
        const stored = table.rows.get(note.id)!;
        expect(stored.v).toBe(1);
        expect(JSON.stringify(stored)).not.toContain('秘密');
        // 用这篇笔记的密钥、种类 4、修订号 0 封装
        expect([...vaultCrypto.envelopeFromText(stored.enc).subarray(0, 4)]).toEqual([0x53, 0x4e, 1, 4]);
        expect(await drafts.get(note.id)).toEqual(draft);
        // 草稿不经过服务端
        expect(server.wire).not.toContain(stored.enc);

        // 上锁
        const savedKey = new Uint8Array(vaultKey);
        library.close();
        current = null;
        expect(await drafts.get(note.id)).toBeNull();
        await expect(drafts.set(note.id, draft)).rejects.toThrow();
        // 数一数、清掉不需要密钥（登出时用）
        expect(await drafts.count()).toBe(1);

        // 下次解锁：读得出来
        const again = unlock(server, savedKey);
        await pullAll(again.library);
        current = again.library;
        expect(await drafts.get(note.id)).toEqual(draft);
        await drafts.clear();
        expect(await drafts.get(note.id)).toBeNull();
    });

    it('草稿绑定在它那篇笔记上：挪到另一篇底下解不开；密文坏了当作没有草稿', async () => {
        const server = new FakeVaultStream();
        const { library } = unlock(server);
        const a = (await library.notes.create(createBody())).note;
        const b = (await library.notes.create(createBody())).note;
        const table = memoryTable();
        const drafts = createVaultDrafts(table, () => library);
        await drafts.set(a.id, draft);
        table.rows.set(b.id, table.rows.get(a.id)!);
        expect(await drafts.get(b.id)).toBeNull();
        table.rows.set(a.id, { v: 1, enc: 'AAAA' });
        expect(await drafts.get(a.id)).toBeNull();
        // 草稿的修订号是 0，不能冒充正文
        await drafts.set(a.id, draft);
        server.notes.set(a.id, { ...server.notes.get(a.id)!, content_enc: table.rows.get(a.id)!.enc });
        await expect(library.notes.get(a.id).catch(codeOf)).resolves.toBe(CLIENT_ERROR.undecryptable);
    });
});

describe('私密附件的密文元数据', () => {
    const ATTACHMENT = '00000000-0000-7000-8000-000000000a01';
    const sealed = { id: ATTACHMENT, meta_enc: 'U04BBmV0YQ', wrapped_dek: 'U04BAndyYXA', nonce_prefix: 'AAAA' };

    it('随私密流同步下来，原样留着（密文）；被回收之后拿掉；上锁之后读不到', async () => {
        const server = new FakeVaultStream();
        const { library } = unlock(server);
        expect(library.sealedAttachment(ATTACHMENT)).toBeNull();

        server.putAttachment({ ...sealed, size: 1234, has_thumb: true });
        const page = await pullAll(library);
        // 附件不混进笔记和文件夹里
        expect(page.notes).toEqual([]);
        expect(library.sealedAttachment(ATTACHMENT)).toMatchObject({ ...sealed, size: 1234, has_thumb: true });
        expect(library.snapshot().attachments.map((item) => item.id)).toEqual([ATTACHMENT]);

        server.dropAttachment(ATTACHMENT);
        await library.notes.syncChanges(1);
        expect(library.sealedAttachment(ATTACHMENT)).toBeNull();

        server.putAttachment(sealed);
        await library.notes.syncChanges(2);
        expect(library.sealedAttachment(ATTACHMENT)).not.toBeNull();
        // 同步纪元变了、从头再来时一并丢掉
        library.clear();
        expect(library.snapshot().attachments).toEqual([]);

        library.close();
        expect(() => library.sealedAttachment(ATTACHMENT)).toThrow();
        expect(() => library.snapshot()).toThrow();
        expect(() => library.context).toThrow();
    });

    it('带着原来的时间写入（导入、从普通区移入）：服务端收到的仍然只有密文', async () => {
        const server = new FakeVaultStream();
        const { library } = unlock(server);
        const folder = await library.importFolder(uuidv7(), {
            mutation_id: newMutationId(),
            name: '旧的文件夹',
            parent_id: null,
            sort_key: 'a1',
            created_at: 1111,
            updated_at: 2222,
        });
        const note = await library.importNote({
            ...createBody({ folder_id: folder.id }),
            created_at: 3333,
            updated_at: 4444,
        });
        expect(folder).toMatchObject({ name: '旧的文件夹', created_at: 1111, updated_at: 2222 });
        expect(note).toMatchObject({ title: '购物清单', created_at: 3333, updated_at: 4444, folder_id: folder.id });
        for (const plain of ['旧的文件夹', '购物清单', '牛奶']) expect(server.wire).not.toContain(plain);
    });
});

beforeEach(() => {
    vi.restoreAllMocks();
});

describe('搜索正文', () => {
    const ids = (page: { items: Note[] }) => page.items.map((note) => note.id);

    it('搜得到只在正文里的词，不分大小写；回收站里的不算；关键词和正文都不发出去', async () => {
        const server = new FakeVaultStream();
        const { library } = unlock(server);
        const { note: hit } = await library.notes.create(createBody({ markdown: '开头很长……藏在后面的 Passphrase' }));
        const { note: gone } = await library.notes.create(createBody({ markdown: 'passphrase 也在这里' }));
        await library.notes.create(createBody());
        await library.notes.trash(gone.id);

        const page = await library.notes.searchBody('  passPHRASE ', null, 50);
        expect(ids(page)).toEqual([hit.id]);
        expect(page.next_cursor).toBeNull();
        expect(server.wire.toLowerCase()).not.toContain('passphrase');
        await expect(library.notes.searchBody('   ', null, 50)).resolves.toMatchObject({ items: [] });
    });

    it('第二次搜不再取正文；改过的那篇重新取', async () => {
        const server = new FakeVaultStream();
        const { library } = unlock(server);
        const { note } = await library.notes.create(createBody());
        await library.notes.create(createBody());
        await library.notes.searchBody('鸡蛋', null, 50);
        await library.notes.searchBody('面包', null, 50);
        expect(server.count('contents')).toBe(1);

        await library.notes.saveContent(note.id, saveBody(1));
        expect(ids(await library.notes.searchBody('绝密计划', null, 50))).toEqual([note.id]);
        expect(server.count('contents')).toBe(2);
        expect(server.requests.at(-1)!.body).toEqual({ ids: [note.id] });
    });

    it('一次最多取 50 篇，服务端没给完的接着取', async () => {
        const server = new FakeVaultStream();
        const { library } = unlock(server);
        for (let index = 0; index < 60; index += 1) await library.notes.create(createBody());
        const original = server.contents.bind(server);
        const sizes: number[] = [];
        server.contents = async (batch) => {
            sizes.push(batch.length);
            const page = await original(batch.slice(0, 40));
            return { ...page, remaining_ids: batch.slice(40) };
        };
        expect((await library.notes.searchBody('鸡蛋', null, 50)).items).toHaveLength(60);
        expect(sizes).toEqual([50, 20]);
    });

    it('解不开的那篇跳过，别的照样搜得到', async () => {
        const server = new FakeVaultStream();
        const { library } = unlock(server);
        const { note: bad } = await library.notes.create(createBody());
        const { note: good } = await library.notes.create(createBody());
        const row = server.notes.get(bad.id)!;
        server.notes.set(bad.id, { ...row, content_enc: server.notes.get(good.id)!.content_enc });
        expect(ids(await library.notes.searchBody('鸡蛋', null, 50))).toEqual([good.id]);
    });

    it('搜到一半上锁：按未解锁失败', async () => {
        const server = new FakeVaultStream();
        const { library } = unlock(server);
        await library.notes.create(createBody());
        const pending = library.notes.searchBody('鸡蛋', null, 50);
        library.close();
        await expect(pending.catch(codeOf)).resolves.toBe('vault_locked');
    });
});
