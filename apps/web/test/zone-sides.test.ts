// 普通区与私密笔记本之间的移动：把 zone-move.ts 接到两个具体的空间上
//（app/features/notes/core/zone-sides.ts、zone-crossing.ts、useZoneMove.ts 里的结果说明，
//   以及私密笔记本那一侧 app/features/vault/core/vault-zone-side.ts）。
// 私密笔记本那一侧用的是真的加密包和内存里的假服务端；普通区那一侧是一个记流水的假实现。
import type { Folder, FolderPutRequest, Note, NoteCreateRequest, NoteDetail } from '@securenote/api-contract';
import * as vaultCrypto from '@securenote/crypto';
import { afterEach, describe, expect, it } from 'vitest';
import { LIBRARY_TEXT } from '../app/features/notes/core/texts';
import { describePendingMove, summarizeMove } from '../app/features/notes/core/useZoneMove';
import {
    inwardCrossing,
    registerZonePort,
    ZoneNotReadyError,
    type ZonePort,
} from '../app/features/notes/core/zone-crossing';
import type { MoveJob } from '../app/features/notes/core/zone-move';
import { applyMutation } from '../app/features/notes/core/zone-normal-side';
import {
    moveFolderAcross,
    moveNoteAcross,
    planFolderMove,
    type ZoneMoveEnv,
    type ZoneSide,
} from '../app/features/notes/core/zone-sides';
import { ApiError } from '../app/features/shell/core/api';
import { VaultLibrary } from '../app/features/vault/core/vault-library';
import { createVaultSide } from '../app/features/vault/core/vault-zone-side';
import { FakeVaultStream } from './support/fake-vault';

const uuid = (n: number): string => `00000000-0000-7000-8000-${n.toString(16).padStart(12, '0')}`;
const ATTACHMENT = uuid(0xa1);
const TITLE = '体检报告';
const BODY = '血压一百二';

const folder = (id: string, name: string, fields: Partial<Folder> = {}): Folder => ({
    id,
    parent_id: null,
    name,
    sort_key: 'a1',
    created_at: 1000,
    updated_at: 2000,
    deleted_at: null,
    change_seq: 1,
    ...fields,
});

const note = (id: string, fields: Partial<Note> = {}): Note => ({
    id,
    folder_id: null,
    title: TITLE,
    excerpt: BODY,
    format: 'markdown',
    pinned: true,
    schema_version: 0,
    content_version: 4,
    content_size: 10,
    created_at: 3000,
    updated_at: 4000,
    deleted_at: null,
    change_seq: 2,
    ...fields,
});

/** 一个内存里的空间，把每一步都记下来。附件的「文件」就是它的 id。 */
function memorySide(
    name: string,
    initial: { folders?: Folder[]; notes?: NoteDetail[] } = {},
    /** 两侧共用一份流水时传进来，这样能看出先后 */
    log: string[] = [],
) {
    const folders = new Map((initial.folders ?? []).map((item) => [item.id, item]));
    const notes = new Map((initial.notes ?? []).map((item) => [item.note.id, item]));
    const files = new Map<string, string>([[ATTACHMENT, '图片的内容']]);
    let uploads = 0;
    const side: ZoneSide = {
        read: async (id) => (log.push(`${name}.read ${id}`), notes.get(id) ?? null),
        snapshot: async () => ({ folders: [...folders.values()], notes: [...notes.values()].map((n) => n.note) }),
        fetchAttachment: async (id) => {
            log.push(`${name}.fetch ${id}`);
            const content = files.get(id);
            return content === undefined ? null : new File([content], '图.png', { type: 'image/png' });
        },
        upload: async (file) => {
            const id = uuid(0xb0 + ++uploads);
            files.set(id, await file.text());
            log.push(`${name}.upload ${id}`);
            return { id };
        },
        async createNote(body: NoteCreateRequest & { created_at?: number }) {
            log.push(`${name}.create ${body.title}`);
            const created = note(body.id, {
                folder_id: body.folder_id ?? null,
                title: body.title ?? '',
                excerpt: body.excerpt ?? '',
                format: body.format,
                pinned: body.pinned ?? false,
                created_at: body.created_at ?? 0,
                updated_at: body.updated_at ?? 0,
            });
            notes.set(body.id, { note: created, doc: body.doc ?? null, markdown: body.markdown });
            return created;
        },
        async createFolder(id: string, body: FolderPutRequest & { created_at?: number; updated_at?: number }) {
            log.push(`${name}.folder ${body.name}`);
            const created = folder(id, body.name ?? '', {
                parent_id: body.parent_id ?? null,
                sort_key: body.sort_key ?? '',
                created_at: body.created_at ?? 0,
                updated_at: body.updated_at ?? 0,
            });
            folders.set(id, created);
            return created;
        },
        async trashNote(id) {
            log.push(`${name}.trash-note ${notes.get(id)?.note.title}`);
            const item = notes.get(id)!;
            notes.set(id, { ...item, note: { ...item.note, deleted_at: 9 } });
        },
        async trashFolder(id) {
            log.push(`${name}.trash-folder ${folders.get(id)?.name}`);
            folders.set(id, { ...folders.get(id)!, deleted_at: 9 });
        },
        async purgeNote(id) {
            log.push(`${name}.purge ${id}`);
            notes.delete(id);
        },
        async purgeFolder(id) {
            log.push(`${name}.purge-folder ${id}`);
            folders.delete(id);
        },
    };
    return { side, log, folders, notes, files };
}

let ids = 0x500;
const env: ZoneMoveEnv = {
    // 测试里的正文是 Markdown，附件写成 sn-attachment:<id>
    attachmentIds: (_format, _doc, markdown) =>
        [...markdown.matchAll(/sn-attachment:([0-9a-f-]{36})/g)].map((match) => match[1]!),
    newId: () => uuid(++ids),
    newMutationId: () => `m-${++ids}-000000`,
    now: () => 1000,
    // 这里不测中断（zone-move.test.ts 测了）：出错都按这一篇没移过去处理
    interrupted: () => false,
};

/** 放移动记录的内存存储 */
function memoryStore() {
    let job: MoveJob | null = null;
    return {
        save: (next: MoveJob) => ((job = structuredClone(next)), Promise.resolve()),
        clear: () => ((job = null), Promise.resolve()),
        current: () => job,
    };
}

const target = (direction: 'in' | 'out' = 'in') => ({ direction, store: memoryStore() });

const detail = (id: string, fields: Partial<Note> = {}, markdown = BODY): NoteDetail => ({
    note: note(id, fields),
    doc: null,
    markdown,
});

describe('移动一篇笔记', () => {
    it('用新的 id 在另一侧重建：标题、正文、置顶、创建和编辑时间原样；附件换成新的；然后才删除原来的', async () => {
        const log: string[] = [];
        const from = memorySide(
            '普通区',
            { notes: [detail(uuid(1), {}, `![图](sn-attachment:${ATTACHMENT})\n${BODY}`)] },
            log,
        );
        const to = memorySide('私密', {}, log);
        const result = await moveNoteAcross(from.side, to.side, env, target(), uuid(1));

        expect(result).toMatchObject({ lostAttachments: 0, sourceRemains: false });
        expect(result.id).not.toBe(uuid(1));
        const moved = to.notes.get(result.id)!;
        expect(moved.note).toMatchObject({
            title: TITLE,
            excerpt: BODY,
            pinned: true,
            created_at: 3000,
            updated_at: 4000,
            folder_id: null,
        });
        // 正文里引用的是另一侧的新附件
        const newAttachment = uuid(0xb1);
        expect(moved.markdown).toBe(`![图](sn-attachment:${newAttachment})\n${BODY}`);
        expect(to.files.get(newAttachment)).toBe('图片的内容');
        expect(from.notes.size).toBe(0);
        // 顺序：另一侧建好之后才动原来的
        expect(log).toEqual([
            `普通区.read ${uuid(1)}`,
            `普通区.fetch ${ATTACHMENT}`,
            `私密.upload ${newAttachment}`,
            `私密.create ${TITLE}`,
            // 删除之前再读一次，核对它没有在别处被改过
            `普通区.read ${uuid(1)}`,
            `普通区.purge ${uuid(1)}`,
        ]);
    });

    it('另一侧不能放附件（实例没有启用附件）：笔记照样移，附件算没带过去，不去取文件', async () => {
        const from = memorySide('私密', { notes: [detail(uuid(1), {}, `[化验单](sn-attachment:${ATTACHMENT})`)] });
        const to = memorySide('普通区');
        to.side.upload = null;
        const result = await moveNoteAcross(from.side, to.side, env, target(), uuid(1));
        expect(result).toMatchObject({ lostAttachments: 1, sourceRemains: false });
        expect(from.log.filter((line) => line.includes('fetch'))).toEqual([]);
        // 正文原样，那个附件不声明引用
        expect(to.notes.get(result.id)!.markdown).toBe(`[化验单](sn-attachment:${ATTACHMENT})`);
    });

    it('取附件出错（不是「已经不在了」）：这篇先不移，两边都没有变化', async () => {
        const from = memorySide('普通区', { notes: [detail(uuid(1), {}, `![](sn-attachment:${ATTACHMENT})`)] });
        const to = memorySide('私密');
        from.side.fetchAttachment = () => Promise.reject(new ApiError('network_error', 0, '断网'));
        await expect(moveNoteAcross(from.side, to.side, env, target(), uuid(1))).rejects.toMatchObject({
            code: 'network_error',
        });
        expect(from.notes.size).toBe(1);
        expect(to.notes.size).toBe(0);
    });

    it('原来的没删掉：结果里说明，两边各有一份', async () => {
        const from = memorySide('普通区', { notes: [detail(uuid(1))] });
        const to = memorySide('私密');
        from.side.purgeNote = () => Promise.reject(new ApiError('write_protected', 503, '写保护'));
        const result = await moveNoteAcross(from.side, to.side, env, target(), uuid(1));
        expect(result.sourceRemains).toBe(true);
        expect(from.notes.size).toBe(1);
        expect(to.notes.size).toBe(1);
    });
});

describe('移动整个文件夹', () => {
    const ROOT = uuid(0x10);
    const CHILD = uuid(0x11);
    const TRASHED_CHILD = uuid(0x12);
    const OUTSIDE = uuid(0x13);

    const source = () =>
        memorySide('普通区', {
            folders: [
                folder(OUTSIDE, '别的', { sort_key: 'a0' }),
                // 故意把下级排在上级前面：计划里要重新排
                folder(CHILD, '化验单', { parent_id: ROOT, sort_key: 'b7', created_at: 1100 }),
                folder(ROOT, '体检', { sort_key: 'a5' }),
                folder(TRASHED_CHILD, '旧的', { parent_id: ROOT, sort_key: 'b9', deleted_at: 50 }),
            ],
            notes: [
                detail(uuid(1), { folder_id: ROOT, title: '总结' }),
                detail(uuid(2), { folder_id: CHILD, title: '血常规' }),
                detail(uuid(3), { folder_id: ROOT, title: '删掉的', deleted_at: 60 }),
                detail(uuid(4), { folder_id: TRASHED_CHILD, title: '旧文件夹里的' }),
                detail(uuid(5), { folder_id: OUTSIDE, title: '不相干' }),
                detail(uuid(6), { folder_id: null, title: '最外层的' }),
            ],
        });

    it('计划：它自己和下面的全部文件夹（上级在前）、里面的笔记，回收站里的也算；别处的不动', async () => {
        const plan = planFolderMove(await source().side.snapshot(), ROOT);
        expect(plan.folders.map((item) => [item.name, item.trashed])).toEqual([
            ['体检', false],
            ['化验单', false],
            ['旧的', true],
        ]);
        expect(plan.notes.map((item) => [item.id, item.trashed]).sort()).toEqual(
            [
                [uuid(1), false],
                [uuid(2), false],
                [uuid(3), true],
                [uuid(4), false],
            ].sort(),
        );
        expect(planFolderMove(await source().side.snapshot(), uuid(0x99))).toEqual({ folders: [], notes: [] });
    });

    it('结构原样建到另一侧的最外层，排在最后；笔记逐篇移动；原来的文件夹最后才删', async () => {
        const from = source();
        const to = memorySide('私密', { folders: [folder(uuid(0x20), '已有的', { sort_key: 'a8' })] });
        const progress: string[] = [];
        const result = await moveFolderAcross(from.side, to.side, env, target(), ROOT, (done, total) =>
            progress.push(`${done}/${total}`),
        );

        expect(result).toEqual({ moved: 4, lostAttachments: 0, failed: [], changedElsewhere: 0, sourceRemains: false });
        expect(progress).toEqual(['0/4', '1/4', '2/4', '3/4', '4/4']);

        const created = [...to.folders.values()].filter((item) => item.name !== '已有的');
        const root = created.find((item) => item.name === '体检')!;
        const child = created.find((item) => item.name === '化验单')!;
        const old = created.find((item) => item.name === '旧的')!;
        expect(root.parent_id).toBeNull();
        // 排在另一侧最外层已有的文件夹后面；下面的保持原来的顺序和时间
        expect(root.sort_key > 'a8').toBe(true);
        expect(child).toMatchObject({ parent_id: root.id, sort_key: 'b7', created_at: 1100 });
        expect(old.parent_id).toBe(root.id);
        // 没有沿用原来的 id
        expect([root.id, child.id, old.id]).not.toContain(ROOT);

        const titles = (folderId: string) =>
            [...to.notes.values()]
                .filter((item) => item.note.folder_id === folderId)
                .map((item) => item.note.title)
                .sort();
        expect(titles(root.id)).toEqual(['删掉的', '总结'].sort());
        expect(titles(child.id)).toEqual(['血常规']);
        expect(titles(old.id)).toEqual(['旧文件夹里的']);

        // 来源一侧：这个文件夹和里面的笔记都没有了，别的原样
        expect([...from.folders.keys()]).toEqual([OUTSIDE, CHILD, TRASHED_CHILD]);
        expect([...from.notes.values()].map((item) => item.note.title).sort()).toEqual(['不相干', '最外层的'].sort());
        expect(from.log.at(-1)).toBe(`普通区.purge-folder ${ROOT}`);
    });

    it('原来在回收站里的，到了另一侧仍然在回收站里：笔记一建好就放进去，文件夹等里面的笔记都到了再放', async () => {
        const from = source();
        const to = memorySide('私密');
        await moveFolderAcross(from.side, to.side, env, target(), ROOT);
        const trashed = to.log.filter((line) => line.includes('trash'));
        expect(trashed).toEqual(['私密.trash-note 删掉的', '私密.trash-folder 旧的']);
        // 放进回收站的那个文件夹：在最后一篇笔记建好之后
        expect(to.log.indexOf('私密.trash-folder 旧的')).toBeGreaterThan(
            to.log.lastIndexOf('私密.create 旧文件夹里的'),
        );
        expect([...to.notes.values()].find((item) => item.note.title === '删掉的')!.note.deleted_at).not.toBeNull();
        expect([...to.notes.values()].find((item) => item.note.title === '总结')!.note.deleted_at).toBeNull();
    });

    it('有笔记没移过去：原来的文件夹留着，结果里列出是哪些', async () => {
        const from = source();
        const to = memorySide('私密');
        const create = to.side.createNote;
        to.side.createNote = (body) =>
            body.title === '血常规' ? Promise.reject(new ApiError('too_large', 413, '太大')) : create(body);
        const result = await moveFolderAcross(from.side, to.side, env, target(), ROOT);
        expect(result).toMatchObject({ moved: 3, failed: [uuid(2)], sourceRemains: true });
        expect(from.folders.has(ROOT)).toBe(true);
        expect(from.notes.has(uuid(2))).toBe(true);
        expect(from.log.some((line) => line.includes('purge-folder'))).toBe(false);
    });
});

describe('私密笔记本这一侧（真的加密，假的服务端）', () => {
    const INSTANCE_ID = '0192f3a4-0000-7000-8000-000000000001';
    const VK_ID = '0192f3a4-0000-7000-8000-000000000002';

    function vault() {
        const server = new FakeVaultStream();
        const library = new VaultLibrary({
            api: server,
            crypto: vaultCrypto,
            keys: { vaultKey: vaultCrypto.generateVaultKey(), vkId: VK_ID, instanceId: INSTANCE_ID },
        });
        const applied: Note[] = [];
        const upserted: Folder[] = [];
        const removed: string[] = [];
        const forgotten: string[] = [];
        const fetched: string[] = [];
        let current: VaultLibrary | null = library;
        const side = createVaultSide({
            library: () => current,
            files: () => ({
                file: async (id: string) => {
                    fetched.push(id);
                    if (id !== ATTACHMENT) throw new ApiError('not_found', 404, '不存在');
                    return new File(['解密后的图片'], '图.png', { type: 'image/png' });
                },
            }),
            upload: async () => ({ id: uuid(0xc1) }),
            notes: { apply: (item) => void applied.push(item), remove: (id) => void removed.push(id) },
            folders: { upsert: (item) => void upserted.push(item), remove: (id) => void removed.push(id) },
            forgetDraft: async (id) => void forgotten.push(id),
        });
        return {
            server,
            library,
            side,
            applied,
            upserted,
            removed,
            forgotten,
            fetched,
            lock: () => {
                current = null;
            },
        };
    }

    it('移入：私密流里只有密文，带着原来的时间；私密空间的状态跟着有了这篇', async () => {
        const from = memorySide('普通区', {
            folders: [folder(uuid(0x10), '体检')],
            notes: [detail(uuid(1), { folder_id: uuid(0x10) }, `![图](sn-attachment:${ATTACHMENT})\n${BODY}`)],
        });
        const v = vault();
        const result = await moveFolderAcross(from.side, v.side, env, target(), uuid(0x10));
        expect(result).toMatchObject({ moved: 1, failed: [], sourceRemains: false });

        // 发给服务端的内容里没有明文的名称、标题和正文
        for (const plain of ['体检', TITLE, BODY]) expect(v.server.wire).not.toContain(plain);
        const row = [...v.server.notes.values()][0]!;
        expect(row).toMatchObject({ created_at: 3000, updated_at: 4000, pinned: true });
        expect(row.meta_enc.startsWith('U04B')).toBe(true);
        // 正文里的附件换成了私密的那一个，并且声明了引用
        const create = v.server.requests.find(
            (request) => (request.body as { type?: string } | null)?.type === 'note.create',
        )!.body as { attachment_ids: string[] };
        expect(create.attachment_ids).toEqual([uuid(0xc1)]);
        const stored = await v.library.notes.get(row.id);
        expect(stored.markdown).toBe(`![图](sn-attachment:${uuid(0xc1)})\n${BODY}`);
        expect(stored.note.title).toBe(TITLE);

        expect(v.upserted.map((item) => item.name)).toEqual(['体检']);
        expect(v.applied.map((item) => item.title)).toEqual([TITLE]);
        expect(from.notes.size).toBe(0);
    });

    it('移出：读出来的是明文，附件是解密后的文件；清除密文用 note.purge 带「安全清除」，不要求先进回收站', async () => {
        const v = vault();
        const created = await v.library.importNote({
            mutation_id: 'm-000001',
            id: uuid(1),
            folder_id: null,
            title: TITLE,
            pinned: false,
            format: 'markdown',
            doc: null,
            markdown: `![图](sn-attachment:${ATTACHMENT})\n${BODY}`,
            excerpt: BODY,
            schema_version: 0,
            attachment_ids: [ATTACHMENT],
            created_at: 3000,
            updated_at: 4000,
        });
        const to = memorySide('普通区');
        const result = await moveNoteAcross(v.side, to.side, env, target(), created.id);

        expect(result).toMatchObject({ lostAttachments: 0, sourceRemains: false });
        expect(v.fetched).toEqual([ATTACHMENT]);
        const moved = to.notes.get(result.id)!;
        expect(moved.note).toMatchObject({ title: TITLE, created_at: 3000, updated_at: 4000 });
        expect(moved.markdown).toBe(`![图](sn-attachment:${uuid(0xb1)})\n${BODY}`);
        expect(to.files.get(uuid(0xb1))).toBe('解密后的图片');

        const purge = v.server.requests.map((request) => request.body as { type?: string; secure?: boolean });
        expect(purge.filter((body) => body?.type === 'note.purge')).toEqual([
            expect.objectContaining({ id: created.id, secure: true }),
        ]);
        expect(v.server.notes.size).toBe(0);
        expect(v.removed).toEqual([created.id]);
        expect(v.forgotten).toEqual([created.id]);
        // 内存里的那一份也没有了
        await expect(v.library.notes.get(created.id)).rejects.toMatchObject({ code: 'not_found' });
    });

    it('移出整个文件夹：文件夹用 folder.purge，里面太多一次删不完时接着发同一个变更', async () => {
        const v = vault();
        const root = await v.library.importFolder(uuid(0x10), {
            mutation_id: 'm-000002',
            name: '体检',
            sort_key: 'a1',
        });
        // 留一篇不在计划里的笔记在文件夹里，让服务端分两次才删完
        v.server.purgeBatch = 1;
        for (const n of [1, 2]) {
            await v.library.importNote({
                mutation_id: `m-00001${n}`,
                id: uuid(n),
                folder_id: root.id,
                title: `第 ${n} 篇`,
                pinned: false,
                format: 'markdown',
                markdown: BODY,
                excerpt: BODY,
                schema_version: 0,
            });
        }
        await v.side.purgeFolder(root.id);
        const purges = v.server.requests
            .map((request) => request.body as { type?: string; mutation_id?: string })
            .filter((body) => body?.type === 'folder.purge');
        expect(purges.length).toBeGreaterThanOrEqual(2);
        expect(new Set(purges.map((body) => body.mutation_id)).size).toBe(1);
        expect(v.server.folders.size).toBe(0);
        expect(v.removed).toEqual([root.id]);
        expect(v.library.snapshot()).toMatchObject({ folders: [], notes: [] });
    });

    it('附件的文件已经不在了算没带过去；已经不存在的笔记读出来是 null；上着锁时什么都做不了', async () => {
        const v = vault();
        expect(await v.side.fetchAttachment(uuid(0xdd))).toBeNull();
        expect(await v.side.read(uuid(0xee))).toBeNull();
        // 已经删掉了的，再清除一次不算失败
        await expect(v.side.purgeNote(uuid(0xee))).resolves.toBeUndefined();
        v.lock();
        await expect(v.side.read(uuid(1))).rejects.toMatchObject({ code: 'vault_locked' });
        await expect(v.side.snapshot()).rejects.toMatchObject({ code: 'vault_locked' });
    });
});

describe('普通区这一侧的推送', () => {
    const result = (status: string, extra: Record<string, unknown> = {}) =>
        ({ mutation_id: 'm', status, change_seq: null, content_version: null, has_more: false, ...extra }) as never;

    it('没有被接受时抛出原因；「已经不存在」只在清除原件时不算失败', async () => {
        const mutation = { mutation_id: 'm-000001', type: 'note.purge' as const, id: uuid(1), secure: true };
        await expect(applyMutation(async () => result('ok'), mutation)).resolves.toMatchObject({ status: 'ok' });
        await expect(applyMutation(async () => result('gone'), mutation, true)).resolves.toMatchObject({
            status: 'gone',
        });
        await expect(applyMutation(async () => result('gone'), mutation)).rejects.toMatchObject({ code: 'gone' });
        await expect(
            applyMutation(
                async () => result('rejected', { error: { code: 'database_full', message: '满了' } }),
                mutation,
            ),
        ).rejects.toMatchObject({ code: 'database_full' });
    });
});

describe('普通区的入口：移入要等私密笔记本在这个标签页里解锁', () => {
    afterEach(() => registerZonePort(null));

    it('私密笔记本没有登记过，或者登记了但上着锁：不能移；解锁之后转给它', async () => {
        const crossing = inwardCrossing(() => true);
        expect(crossing.direction).toBe('in');
        expect(crossing.ready()).toBe(false);
        await expect(crossing.moveNote(uuid(1))).rejects.toBeInstanceOf(ZoneNotReadyError);

        let unlocked = false;
        const calls: string[] = [];
        const port: ZonePort = {
            ready: () => unlocked,
            moveNote: async (id) => (
                calls.push(`note ${id}`),
                { id: 'new', lostAttachments: 0, sourceRemains: false, changedElsewhere: false }
            ),
            moveFolder: async (id) => (
                calls.push(`folder ${id}`),
                { moved: 0, lostAttachments: 0, failed: [], sourceRemains: false, changedElsewhere: 0 }
            ),
            pending: async () => null,
            resume: async () => null,
            discard: async () => undefined,
        };
        registerZonePort(port);
        expect(crossing.ready()).toBe(false);
        await expect(crossing.moveFolder(uuid(2))).rejects.toBeInstanceOf(ZoneNotReadyError);

        unlocked = true;
        expect(crossing.ready()).toBe(true);
        await crossing.moveNote(uuid(1));
        await crossing.moveFolder(uuid(2));
        expect(calls).toEqual([`note ${uuid(1)}`, `folder ${uuid(2)}`]);
    });

    it('实例没有私密笔记本这项能力时没有入口', () => {
        expect(inwardCrossing(() => false).available()).toBe(false);
    });
});

describe('把结果如实告诉用户', () => {
    const text = LIBRARY_TEXT.zone;

    it('一切顺利：只有一句', () => {
        expect(
            summarizeMove('in', {
                note: { id: 'x', lostAttachments: 0, sourceRemains: false, changedElsewhere: false },
            }),
        ).toEqual([{ type: 'success', text: '已移入私密笔记本' }]);
        expect(
            summarizeMove('out', {
                folder: { moved: 3, lostAttachments: 0, failed: [], sourceRemains: false, changedElsewhere: 0 },
            }),
        ).toEqual([{ type: 'success', text: '已把 3 篇笔记移出到普通区' }]);
    });

    it('原来的没删掉：移入时明确说明文还在', () => {
        const lines = summarizeMove('in', {
            note: { id: 'x', lostAttachments: 2, sourceRemains: true, changedElsewhere: false },
        });
        expect(lines.map((line) => line.type)).toEqual(['success', 'error', 'warning']);
        expect(lines[1]!.text).toContain('普通区里的明文没删掉');
        expect(lines[2]!.text).toBe(text.lostAttachments(2));
        // 移出时说的是私密笔记本里还有一份
        const out = summarizeMove('out', {
            note: { id: 'x', lostAttachments: 0, sourceRemains: true, changedElsewhere: false },
        });
        expect(out[1]!.text).toContain('原来的那份没删掉');
        expect(out[1]!.text).not.toContain('明文');
    });

    it('文件夹：有笔记没移过去时说有几篇；都移了但文件夹没删掉时说文件夹还在', () => {
        const failed = summarizeMove('in', {
            folder: { moved: 5, lostAttachments: 0, failed: ['a', 'b'], sourceRemains: true, changedElsewhere: 0 },
        });
        expect(failed.map((line) => line.text)).toEqual(['已把 5 篇笔记移入私密笔记本', text.failedNotes(2)]);
        const remains = summarizeMove('in', {
            folder: { moved: 5, lostAttachments: 0, failed: [], sourceRemains: true, changedElsewhere: 0 },
        });
        expect(remains[1]).toMatchObject({ type: 'error' });
        expect(remains[1]!.text).toContain(text.folderRemains);
    });

    it('中断之后接着做时，原来的那篇在别处改过：说两边各一份，移入时说明文还在普通区；文件夹因此留着时只是提醒', () => {
        const note = summarizeMove('in', {
            note: { id: 'x', lostAttachments: 0, sourceRemains: true, changedElsewhere: true },
        });
        expect(note.map((line) => line.type)).toEqual(['success', 'warning']);
        expect(note[1]!.text).toBe(text.in.changedElsewhere(1));
        expect(note[1]!.text).toContain('普通区里的明文没删');
        const folder = summarizeMove('out', {
            folder: { moved: 4, lostAttachments: 0, failed: [], sourceRemains: true, changedElsewhere: 2 },
        });
        expect(folder.map((line) => [line.type, line.text])).toEqual([
            ['success', '已把 4 篇笔记移出到普通区'],
            ['warning', text.out.changedElsewhere(2)],
            ['warning', text.folderRemains],
        ]);
    });

    it('问「接着做吗」：方向、笔记还是文件夹、有没有名称各是整句，再接还剩多少', () => {
        expect(describePendingMove({ direction: 'in', kind: 'folder', name: '税务', left: 2 })).toBe(
            '上次把文件夹「税务」移入私密笔记本时中断了。还剩 2 篇没处理。',
        );
        expect(describePendingMove({ direction: 'in', kind: 'note', name: '工资单', left: 1 })).toBe(
            '上次把笔记「工资单」移入私密笔记本时中断了。还剩 1 篇没处理。',
        );
        expect(describePendingMove({ direction: 'out', kind: 'folder', name: '', left: 0 })).toBe(
            '上次把文件夹移出到普通区时中断了。只差删除原来的文件夹。',
        );
        expect(describePendingMove({ direction: 'out', kind: 'note', name: '', left: 1 })).toBe(
            '上次把笔记移出到普通区时中断了。还剩 1 篇没处理。',
        );
    });

    it('顺带删除全部备份：删了说一声；没删成说明原因和去哪里手动删', () => {
        const ok = { note: { id: 'x', lostAttachments: 0, sourceRemains: false, changedElsewhere: false } };
        expect(summarizeMove('in', ok, 'purged').at(-1)).toEqual({ type: 'success', text: '现有的备份已全部删除' });
        const kept = summarizeMove('in', ok, { kept: '没有通过再次验证' }).at(-1)!;
        expect(kept.type).toBe('warning');
        expect(kept.text).toContain('备份没有删除：没有通过再次验证');
        expect(kept.text).toContain('设置 · 备份');
    });

    it('移入的确认框里有威胁模型要求的那句原话', () => {
        expect(text.in.residue).toBe(
            '之前的明文还会留在备份里：Cloudflare 的历史备份最长 7 天，定期备份到轮换为止，导出的文件里一直都在。',
        );
        expect(text.in.noteShares).toContain('分享会被撤销');
        expect(text.in.purgeBackups).toBe('同时删除现有的全部备份');
    });
});
