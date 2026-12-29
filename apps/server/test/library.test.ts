// 普通区的接口：文件夹、笔记、回收站、搜索、偏好（docs/10-api.md 第 2.4 节）。
// 写入的细节（每种结果状态、冲突矩阵）在 mutations.test.ts 里，这里看的是接口这一层：
// 状态码、分页、可见性。
import { beforeEach, describe, expect, it } from 'vitest';
import { SESSION, SYNC } from '../src/config';
import type { ErrorBody } from '../src/errors';
import { createClaimedApp, PASSWORD, resetDatabase } from './helpers';
import {
    apply,
    type Claimed,
    count,
    db,
    type FolderJson,
    folderPut,
    get,
    id,
    mid,
    noteCreate,
    type NoteJson,
    push,
    richCreate,
    row,
    seqOf,
} from './notes-helpers';

let t: Claimed;

beforeEach(async () => {
    await resetDatabase();
    t = await createClaimedApp();
});

const send = (method: string, path: string, body?: unknown) =>
    body === undefined
        ? t.request(path, { method, headers: { cookie: t.cookie, origin: 'http://localhost' } })
        : t.send(method, path, body, { cookie: t.cookie });

const errorOf = async (res: Response) => ((await res.json()) as ErrorBody).error;

interface NoteList {
    items: NoteJson[];
    next_cursor: string | null;
}

const listNotes = async (query = ''): Promise<NoteList> =>
    (await (await get(t, `/api/v1/notes${query}`)).json()) as NoteList;

describe('文件夹接口', () => {
    it('创建：返回文件夹当前的状态', async () => {
        const res = await send('PUT', `/api/v1/folders/${id(1)}`, { mutation_id: mid(), name: '工作', sort_key: 'a0' });
        expect(res.status).toBe(200);
        expect(await res.json()).toMatchObject({
            adjusted: false,
            folder: { id: id(1), name: '工作', parent_id: null, sort_key: 'a0', deleted_at: null, change_seq: 1 },
        });
    });

    it('更新时只改出现的字段', async () => {
        await push(t, folderPut(1), folderPut(2));
        const res = await send('PUT', `/api/v1/folders/${id(2)}`, { mutation_id: mid(), parent_id: id(1) });
        expect(await res.json()).toMatchObject({ folder: { name: '文件夹 2', parent_id: id(1) } });
    });

    it('上级不可用时改放到根下，并在响应里说明', async () => {
        const res = await send('PUT', `/api/v1/folders/${id(1)}`, {
            mutation_id: mid(),
            name: 'x',
            sort_key: 'a',
            parent_id: id(99),
        });
        expect(res.status).toBe(200);
        expect(await res.json()).toMatchObject({ adjusted: true, folder: { parent_id: null } });
    });

    it.each([
        ['名称为空', { name: '  ', sort_key: 'a' }, 400, 'invalid_request'],
        ['新建时没有排序键', { name: 'x' }, 400, 'invalid_request'],
        ['名称超过 200 个字符', { name: '长'.repeat(201), sort_key: 'a' }, 413, 'too_large'],
    ])('%s时返回对应的错误', async (_label, fields, status, code) => {
        const res = await send('PUT', `/api/v1/folders/${id(1)}`, { mutation_id: mid(), ...fields });
        expect(res.status).toBe(status);
        expect((await errorOf(res)).code).toBe(code);
    });

    it('移动会成环时返回 400，并说明原因', async () => {
        await push(t, folderPut(1), folderPut(2, { parent_id: id(1) }));
        const res = await send('PUT', `/api/v1/folders/${id(1)}`, { mutation_id: mid(), parent_id: id(2) });
        expect(res.status).toBe(400);
        expect((await errorOf(res)).details).toEqual({ reason: 'cycle' });
    });

    it('整棵树：不含回收站里的文件夹，也不含它们下面的', async () => {
        await push(
            t,
            folderPut(1, { sort_key: 'b' }),
            folderPut(2, { parent_id: id(1) }),
            folderPut(3, { parent_id: id(2) }),
            folderPut(4, { sort_key: 'a' }),
        );
        const list = async () =>
            ((await (await get(t, '/api/v1/folders')).json()) as { items: FolderJson[] }).items.map((f) => f.id);
        // 按排序键排列
        expect(await list()).toEqual([id(4), id(2), id(3), id(1)]);

        await send('DELETE', `/api/v1/folders/${id(2)}`);
        expect((await list()).sort()).toEqual([id(1), id(4)]);
    });

    it('删除：进回收站', async () => {
        await apply(t, folderPut(1));
        const res = await send('DELETE', `/api/v1/folders/${id(1)}`);
        expect(res.status).toBe(200);
        expect(((await res.json()) as { folder: FolderJson }).folder.deleted_at).toBe(t.clock.now());
    });

    it('不存在的文件夹返回 410', async () => {
        const res = await send('DELETE', `/api/v1/folders/${id(1)}`);
        expect(res.status).toBe(410);
        expect((await errorOf(res)).code).toBe('gone');
    });

    it('id 不是 UUID 时返回 400', async () => {
        expect((await send('DELETE', '/api/v1/folders/abc')).status).toBe(400);
    });

    it('未登录不能访问', async () => {
        expect((await t.request('/api/v1/folders')).status).toBe(401);
        expect(
            (await t.send('PUT', `/api/v1/folders/${id(1)}`, { mutation_id: mid(), name: 'x', sort_key: 'a' })).status,
        ).toBe(401);
    });
});

describe('笔记接口', () => {
    const createBody = (n: number, fields: Record<string, unknown> = {}) => ({
        mutation_id: mid(),
        id: id(n),
        title: `笔记 ${n}`,
        format: 'markdown',
        markdown: `正文 ${n}`,
        excerpt: `正文 ${n}`,
        schema_version: 0,
        ...fields,
    });

    describe('创建与读取', () => {
        it('创建后可以取到元数据和正文', async () => {
            const res = await send('POST', '/api/v1/notes', createBody(1, { markdown: '# 标题\n\n正文' }));
            expect(res.status).toBe(200);
            expect(await res.json()).toMatchObject({
                adjusted: false,
                note: {
                    id: id(1),
                    title: '笔记 1',
                    format: 'markdown',
                    content_version: 1,
                    folder_id: null,
                    pinned: false,
                },
            });

            const detail = await get(t, `/api/v1/notes/${id(1)}`);
            expect(detail.status).toBe(200);
            expect(await detail.json()).toMatchObject({
                note: { id: id(1), content_version: 1 },
                doc: null,
                markdown: '# 标题\n\n正文',
            });
        });

        it('富文本笔记返回 JSON 和派生的 Markdown', async () => {
            const mutation = richCreate(1);
            await apply(t, mutation);
            expect(await (await get(t, `/api/v1/notes/${id(1)}`)).json()).toMatchObject({
                note: { format: 'rich', schema_version: 1 },
                doc: mutation.doc,
                markdown: '正文',
            });
        });

        it('同一个 id 再次创建视为重试，返回已有的笔记', async () => {
            await send('POST', '/api/v1/notes', createBody(1));
            const again = await send('POST', '/api/v1/notes', createBody(1, { title: '别的标题' }));
            expect(again.status).toBe(200);
            expect(((await again.json()) as { note: NoteJson }).note.title).toBe('笔记 1');
            expect(await count('notes')).toBe(1);
        });

        it.each([
            ['类型与字段不符', { doc: '{}' }, 400, 'invalid_request'],
            ['正文超出上限', { markdown: 'a'.repeat(800_000) }, 413, 'too_large'],
            ['标题太长', { title: '题'.repeat(501) }, 413, 'too_large'],
        ])('%s时返回对应的错误', async (_label, fields, status, code) => {
            const res = await send('POST', '/api/v1/notes', createBody(1, fields));
            expect(res.status).toBe(status);
            expect((await errorOf(res)).code).toBe(code);
        });

        it('数据库到达容量上限时返回 507', async () => {
            t.runtime.usage.databaseBytes = 490_000_000;
            const res = await send('POST', '/api/v1/notes', createBody(1));
            expect(res.status).toBe(507);
            expect((await errorOf(res)).code).toBe('database_full');
        });

        it('回收站里的笔记也能打开；不存在的返回 404', async () => {
            await apply(t, noteCreate(1));
            await send('DELETE', `/api/v1/notes/${id(1)}`);
            expect((await get(t, `/api/v1/notes/${id(1)}`)).status).toBe(200);
            expect((await get(t, `/api/v1/notes/${id(2)}`)).status).toBe(404);
        });
    });

    describe('改元数据与保存正文', () => {
        beforeEach(async () => {
            await push(t, folderPut(1), noteCreate(10));
        });

        it('改标题、移动、置顶', async () => {
            const res = await send('PATCH', `/api/v1/notes/${id(10)}`, {
                mutation_id: mid(),
                title: '新标题',
                folder_id: id(1),
                pinned: true,
            });
            expect(res.status).toBe(200);
            expect(await res.json()).toMatchObject({
                adjusted: false,
                note: { title: '新标题', folder_id: id(1), pinned: true },
            });
        });

        const saveBody = (base: number, markdown: string, fields: Record<string, unknown> = {}) => ({
            mutation_id: mid(),
            base_content_version: base,
            format: 'markdown',
            markdown,
            excerpt: markdown.slice(0, 10),
            schema_version: 0,
            ...fields,
        });

        it('保存正文：返回新的版本号', async () => {
            const res = await send('PUT', `/api/v1/notes/${id(10)}/content`, saveBody(1, '第二版'));
            expect(res.status).toBe(200);
            expect(await res.json()).toEqual({ content_version: 2, change_seq: 3 });
            expect(await (await get(t, `/api/v1/notes/${id(10)}`)).json()).toMatchObject({ markdown: '第二版' });
        });

        it('基准版本过期：返回 409，错误详情里带着当前的元数据', async () => {
            await send('PUT', `/api/v1/notes/${id(10)}/content`, saveBody(1, '先到的'));
            const res = await send('PUT', `/api/v1/notes/${id(10)}/content`, saveBody(1, '后到的'));
            expect(res.status).toBe(409);
            const error = await errorOf(res);
            expect(error.code).toBe('conflict');
            expect(error.details).toMatchObject({ note: { id: id(10), content_version: 2 } });
            expect(await (await get(t, `/api/v1/notes/${id(10)}`)).json()).toMatchObject({ markdown: '先到的' });
        });

        it('响应丢失后带着同一个变更 id 重试，不算冲突', async () => {
            const body = saveBody(1, '新的内容');
            await send('PUT', `/api/v1/notes/${id(10)}/content`, body);
            const retry = await send('PUT', `/api/v1/notes/${id(10)}/content`, body);
            expect(retry.status).toBe(200);
            expect(await retry.json()).toMatchObject({ content_version: 2 });
        });

        it('笔记已被物理删除：返回 410', async () => {
            await apply(t, { type: 'note.purge', id: id(10) });
            const res = await send('PUT', `/api/v1/notes/${id(10)}/content`, saveBody(1, '晚到的'));
            expect(res.status).toBe(410);
            expect((await errorOf(res)).code).toBe('gone');
        });

        it('正文太长返回 413；缺少基准版本返回 400', async () => {
            expect(
                (await send('PUT', `/api/v1/notes/${id(10)}/content`, saveBody(1, 'a'.repeat(800_000)))).status,
            ).toBe(413);
            const body = saveBody(1, 'x') as Record<string, unknown>;
            delete body.base_content_version;
            expect((await send('PUT', `/api/v1/notes/${id(10)}/content`, body)).status).toBe(400);
        });

        it('删除：进回收站，从列表里消失', async () => {
            const res = await send('DELETE', `/api/v1/notes/${id(10)}`);
            expect(res.status).toBe(200);
            expect(((await res.json()) as { note: NoteJson }).note.deleted_at).toBe(t.clock.now());
            expect((await listNotes()).items).toEqual([]);
        });
    });

    describe('列表', () => {
        it('置顶的在前，再按编辑时间倒序', async () => {
            await apply(t, noteCreate(1, { updated_at: 1000 }));
            await apply(t, noteCreate(2, { updated_at: 3000 }));
            await apply(t, noteCreate(3, { updated_at: 2000 }));
            await apply(t, noteCreate(4, { updated_at: 500, pinned: true }));
            expect((await listNotes()).items.map((n) => n.id)).toEqual([id(4), id(2), id(3), id(1)]);
        });

        it('按文件夹、根下、全部三种范围', async () => {
            await push(
                t,
                folderPut(1),
                folderPut(2),
                noteCreate(10, { folder_id: id(1) }),
                noteCreate(11, { folder_id: id(2) }),
                noteCreate(12),
            );
            const ids = async (query: string) => (await listNotes(query)).items.map((n) => n.id).sort();
            expect(await ids(`?folder_id=${id(1)}`)).toEqual([id(10)]);
            expect(await ids('?folder_id=root')).toEqual([id(12)]);
            expect(await ids('')).toEqual([id(10), id(11), id(12)]);
        });

        it('只有元数据，不含正文', async () => {
            await apply(t, noteCreate(1));
            const [note] = (await listNotes()).items;
            expect(note).not.toHaveProperty('markdown');
            expect(note).not.toHaveProperty('doc');
            expect(note).toMatchObject({ excerpt: '正文' });
        });

        it('回收站里的不出现；所在的文件夹（或它的上级）在回收站里的也不出现', async () => {
            await push(
                t,
                folderPut(1),
                folderPut(2, { parent_id: id(1) }),
                noteCreate(10, { folder_id: id(2) }),
                noteCreate(11),
                noteCreate(12),
            );
            await send('DELETE', `/api/v1/notes/${id(12)}`);
            await send('DELETE', `/api/v1/folders/${id(1)}`);
            expect((await listNotes()).items.map((n) => n.id)).toEqual([id(11)]);
        });

        it('folder_id 既不是 root 也不是小写的 UUID 时返回 400', async () => {
            for (const bad of ['ROOT', 'roots', 'ABCDEF00-0000-7000-8000-000000000001', `${id(1)}x`, '']) {
                expect((await get(t, `/api/v1/notes?folder_id=${bad}`)).status, bad).toBe(400);
            }
        });

        it('文件夹不存在或在回收站里时返回 404', async () => {
            await apply(t, folderPut(1));
            expect((await get(t, `/api/v1/notes?folder_id=${id(9)}`)).status).toBe(404);
            await send('DELETE', `/api/v1/folders/${id(1)}`);
            expect((await get(t, `/api/v1/notes?folder_id=${id(1)}`)).status).toBe(404);
        });

        describe('分页', () => {
            beforeEach(async () => {
                // 25 篇：其中 3 篇置顶，另有几篇编辑时间相同
                for (let i = 0; i < 3; i++) {
                    const batch = Array.from({ length: i === 2 ? 5 : 10 }, (_, j) => i * 10 + j + 1);
                    await push(
                        t,
                        ...batch.map((n) =>
                            noteCreate(n, { updated_at: 1000 + Math.floor(n / 3), pinned: n % 9 === 0 }),
                        ),
                    );
                }
            });

            it('一页一页翻到底，每一篇正好出现一次，顺序与一次取完相同', async () => {
                const all = (await listNotes('?limit=200')).items.map((n) => n.id);
                expect(all).toHaveLength(25);

                const paged: string[] = [];
                let cursor: string | null = null;
                let pages = 0;
                do {
                    const page: NoteList = await listNotes(`?limit=7${cursor ? `&cursor=${cursor}` : ''}`);
                    paged.push(...page.items.map((n) => n.id));
                    cursor = page.next_cursor;
                    pages++;
                } while (cursor && pages < 10);
                expect(pages).toBe(4);
                expect(paged).toEqual(all);
            });

            it('正好取完时没有下一页的游标', async () => {
                expect((await listNotes('?limit=25')).next_cursor).toBeNull();
                expect((await listNotes('?limit=24')).next_cursor).not.toBeNull();
            });

            it('每页默认 50，最大 200', async () => {
                expect((await get(t, '/api/v1/notes?limit=201')).status).toBe(400);
                expect((await get(t, '/api/v1/notes?limit=0')).status).toBe(400);
                expect((await get(t, '/api/v1/notes?limit=200')).status).toBe(200);
            });

            it('游标不是自己发出去的那种时返回 400', async () => {
                for (const cursor of ['abc', '!!!', 'WzEsMl0']) {
                    expect((await get(t, `/api/v1/notes?cursor=${cursor}`)).status, cursor).toBe(400);
                }
            });
        });
    });
});

describe('回收站接口', () => {
    interface Trash {
        folders: FolderJson[];
        notes: NoteJson[];
        next_cursor: string | null;
    }
    const trash = async (query = ''): Promise<Trash> => (await (await get(t, `/api/v1/trash${query}`)).json()) as Trash;

    it('列出直接被删除的文件夹和笔记，最近删除的在前', async () => {
        await push(t, folderPut(1), folderPut(2), noteCreate(10), noteCreate(11), noteCreate(12));
        await send('DELETE', `/api/v1/notes/${id(10)}`);
        t.clock.advance(1000);
        await send('DELETE', `/api/v1/folders/${id(1)}`);
        t.clock.advance(1000);
        await send('DELETE', `/api/v1/notes/${id(11)}`);

        const list = await trash();
        expect(list.folders.map((f) => f.id)).toEqual([id(1)]);
        expect(list.notes.map((n) => n.id)).toEqual([id(11), id(10)]);
        expect(list.next_cursor).toBeNull();
    });

    it('被删除的文件夹里面的内容不单独列出', async () => {
        await push(
            t,
            folderPut(1),
            folderPut(2, { parent_id: id(1) }),
            noteCreate(10, { folder_id: id(2) }),
            noteCreate(11, { folder_id: id(1) }),
        );
        // 先删里面的一篇和子文件夹，再删外面的文件夹
        await send('DELETE', `/api/v1/notes/${id(11)}`);
        await send('DELETE', `/api/v1/folders/${id(2)}`);
        await send('DELETE', `/api/v1/folders/${id(1)}`);

        const list = await trash();
        expect(list.folders.map((f) => f.id)).toEqual([id(1)]);
        expect(list.notes).toEqual([]);

        // 恢复外面的文件夹之后，里面单独删过的那些重新出现在回收站里
        await send('POST', `/api/v1/trash/folder/${id(1)}/restore`);
        const after = await trash();
        expect(after.folders.map((f) => f.id)).toEqual([id(2)]);
        expect(after.notes.map((n) => n.id)).toEqual([id(11)]);
    });

    it('笔记分页；文件夹只在第一页给出', async () => {
        await push(t, folderPut(1), ...Array.from({ length: 5 }, (_, i) => noteCreate(10 + i)));
        await send('DELETE', `/api/v1/folders/${id(1)}`);
        for (let i = 0; i < 5; i++) {
            t.clock.advance(1000);
            await send('DELETE', `/api/v1/notes/${id(10 + i)}`);
        }
        const first = await trash('?limit=2');
        expect(first.folders).toHaveLength(1);
        expect(first.notes.map((n) => n.id)).toEqual([id(14), id(13)]);
        const second = await trash(`?limit=2&cursor=${first.next_cursor}`);
        expect(second.folders).toEqual([]);
        expect(second.notes.map((n) => n.id)).toEqual([id(12), id(11)]);
        const third = await trash(`?limit=2&cursor=${second.next_cursor}`);
        expect(third.notes.map((n) => n.id)).toEqual([id(10)]);
        expect(third.next_cursor).toBeNull();
    });

    describe('恢复', () => {
        it('笔记回到原来的文件夹', async () => {
            await push(t, folderPut(1), noteCreate(10, { folder_id: id(1) }));
            await send('DELETE', `/api/v1/notes/${id(10)}`);
            const res = await send('POST', `/api/v1/trash/note/${id(10)}/restore`);
            expect(res.status).toBe(200);
            expect(await res.json()).toMatchObject({
                adjusted: false,
                note: { id: id(10), deleted_at: null, folder_id: id(1) },
            });
            expect((await listNotes()).items).toHaveLength(1);
        });

        it('原来的文件夹已不可用：恢复到根下，并在响应里说明', async () => {
            await push(t, folderPut(1), noteCreate(10, { folder_id: id(1) }));
            await send('DELETE', `/api/v1/notes/${id(10)}`);
            await send('DELETE', `/api/v1/folders/${id(1)}`);
            const res = await send('POST', `/api/v1/trash/note/${id(10)}/restore`);
            expect(await res.json()).toMatchObject({ adjusted: true, note: { folder_id: null, deleted_at: null } });
        });

        it('恢复文件夹，里面的笔记一起回来', async () => {
            await push(t, folderPut(1), noteCreate(10, { folder_id: id(1) }));
            await send('DELETE', `/api/v1/folders/${id(1)}`);
            expect((await listNotes()).items).toEqual([]);
            const res = await send('POST', `/api/v1/trash/folder/${id(1)}/restore`);
            const body = (await res.json()) as Record<string, unknown>;
            expect(body).toMatchObject({ folder: { id: id(1), deleted_at: null } });
            // 恢复的是文件夹，响应里没有 note 这一项
            expect(body).not.toHaveProperty('note');
            expect((await listNotes()).items.map((n) => n.id)).toEqual([id(10)]);
        });

        it('不存在的条目返回 410', async () => {
            expect((await send('POST', `/api/v1/trash/note/${id(1)}/restore`)).status).toBe(410);
        });
    });

    describe('彻底删除', () => {
        it('只能删除回收站里的条目', async () => {
            await push(t, folderPut(1), noteCreate(10));
            for (const path of [`/api/v1/trash/note/${id(10)}`, `/api/v1/trash/folder/${id(1)}`]) {
                const res = await send('DELETE', path);
                expect(res.status, path).toBe(409);
                expect((await errorOf(res)).code).toBe('conflict');
            }
            expect(await count('notes')).toBe(1);
            expect(await count('folders')).toBe(1);
        });

        it('删除后不可恢复，别的设备通过同步得知', async () => {
            await apply(t, noteCreate(10));
            await send('DELETE', `/api/v1/notes/${id(10)}`);
            const before = await seqOf();
            const res = await send('DELETE', `/api/v1/trash/note/${id(10)}`);
            expect(res.status).toBe(200);
            expect(await res.json()).toEqual({ has_more: false });
            expect(await count('notes')).toBe(0);
            expect((await send('POST', `/api/v1/trash/note/${id(10)}/restore`)).status).toBe(410);

            const changes = (await (await get(t, `/api/v1/sync/changes?scope=normal&cursor=${before}`)).json()) as {
                deleted: unknown[];
            };
            expect(changes.deleted).toEqual([{ type: 'note', id: id(10) }]);
        });

        it('文件夹里的内容很多时，响应里说明还没删完', async () => {
            await apply(t, folderPut(1));
            await db
                .prepare(
                    `INSERT INTO notes (id, scope, folder_id, title, excerpt, format, pinned, schema_version,
                                        content_version, content_size, created_at, updated_at, change_seq)
                     WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < ?2)
                     SELECT printf('00000000-0000-7000-9000-%012x', i), 'normal', ?1, 't', '', 'markdown', 0, 0, 1, 0, 0, 0, 0
                     FROM n`,
                )
                .bind(id(1), SYNC.purgeBatchesPerRequest * SYNC.purgeBatchSize + 1)
                .run();
            await send('DELETE', `/api/v1/folders/${id(1)}`);

            const first = await send('DELETE', `/api/v1/trash/folder/${id(1)}`);
            expect(await first.json()).toEqual({ has_more: true });
            const second = await send('DELETE', `/api/v1/trash/folder/${id(1)}`);
            expect(await second.json()).toEqual({ has_more: false });
            expect(await count('notes')).toBe(0);
            expect(await count('folders')).toBe(0);
        });

        it('已经彻底删除过的再删一次仍然成功；从未存在过的返回 410', async () => {
            await apply(t, noteCreate(10));
            await send('DELETE', `/api/v1/notes/${id(10)}`);
            await send('DELETE', `/api/v1/trash/note/${id(10)}`);
            expect((await send('DELETE', `/api/v1/trash/note/${id(10)}`)).status).toBe(200);
            expect((await send('DELETE', `/api/v1/trash/note/${id(99)}`)).status).toBe(410);
        });

        it('类型只能是 folder 或 note', async () => {
            expect((await send('DELETE', `/api/v1/trash/attachment/${id(1)}`)).status).toBe(400);
        });
    });
});

describe('搜索接口', () => {
    const search = async (q: string, extra = ''): Promise<NoteList> => {
        const res = await get(t, `/api/v1/search?q=${encodeURIComponent(q)}${extra}`);
        if (res.status !== 200) throw new Error(`搜索失败：${res.status}`);
        return (await res.json()) as NoteList;
    };
    const found = async (q: string) => (await search(q)).items.map((n) => n.id).sort();

    beforeEach(async () => {
        await push(
            t,
            noteCreate(1, { title: '会议记录', markdown: '周一讨论了 Cloudflare 的免费额度' }),
            noteCreate(2, { title: 'Shopping List', markdown: '牛奶、鸡蛋、面包' }),
            richCreate(3, { title: '读书笔记', markdown: '《设计数据密集型应用》第三章：存储与检索' }),
        );
    });

    it('按标题搜到', async () => {
        expect(await found('会议')).toEqual([id(1)]);
    });

    it('按正文搜到，富文本笔记搜的是派生的 Markdown', async () => {
        expect(await found('鸡蛋')).toEqual([id(2)]);
        expect(await found('存储与检索')).toEqual([id(3)]);
    });

    it('英文不区分大小写', async () => {
        expect(await found('cloudflare')).toEqual([id(1)]);
        expect(await found('SHOPPING')).toEqual([id(2)]);
    });

    it('标题和正文任何一处命中都算，同一篇只出现一次', async () => {
        await apply(t, noteCreate(4, { title: '牛奶的保存', markdown: '牛奶要冷藏' }));
        expect(await found('牛奶')).toEqual([id(2), id(4)]);
    });

    it('只搜正文：标题命中的不算，给本地缓存了标题的客户端用', async () => {
        const res = await get(t, `/api/v1/search?q=${encodeURIComponent('会议')}&in=body`);
        // 「会议记录」只有标题里有这个词
        expect(((await res.json()) as NoteList).items).toEqual([]);
        const body = await get(t, `/api/v1/search?q=${encodeURIComponent('鸡蛋')}&in=body`);
        expect(((await body.json()) as NoteList).items.map((n) => n.id)).toEqual([id(2)]);
        expect((await get(t, '/api/v1/search?q=x&in=title')).status).toBe(400);
    });

    it('搜不到时返回空列表', async () => {
        expect(await search('不存在的词')).toEqual({ items: [], next_cursor: null });
    });

    it('很长的中文关键词也能搜（超过 50 字节）', async () => {
        const phrase = '这是一段用来测试长关键词的文字它的长度超过了五十个字节';
        expect(new TextEncoder().encode(phrase).length).toBeGreaterThan(50);
        await apply(t, noteCreate(5, { markdown: `前面的内容。${phrase}。后面的内容。` }));
        expect(await found(phrase)).toEqual([id(5)]);
    });

    it('百分号和下划线按字面匹配，不是通配符', async () => {
        await apply(t, noteCreate(6, { markdown: '折扣 50% 起' }));
        await apply(t, noteCreate(7, { markdown: 'snake_case 命名' }));
        expect(await found('50%')).toEqual([id(6)]);
        expect(await found('_case')).toEqual([id(7)]);
        expect(await found('%')).toEqual([id(6)]);
    });

    it('回收站里的搜不到；所在的文件夹在回收站里的也搜不到', async () => {
        await push(t, folderPut(1), noteCreate(8, { folder_id: id(1), markdown: '藏在文件夹里的鸡蛋' }));
        expect(await found('鸡蛋')).toEqual([id(2), id(8)]);
        await send('DELETE', `/api/v1/notes/${id(2)}`);
        await send('DELETE', `/api/v1/folders/${id(1)}`);
        expect(await found('鸡蛋')).toEqual([]);
    });

    it('最近编辑的在前，可以分页', async () => {
        await push(
            t,
            ...Array.from({ length: 5 }, (_, i) =>
                noteCreate(20 + i, { markdown: '共同的关键词', updated_at: 5000 + i }),
            ),
        );
        const first = await search('共同的关键词', '&limit=2');
        expect(first.items.map((n) => n.id)).toEqual([id(24), id(23)]);
        const second = await search('共同的关键词', `&limit=2&cursor=${first.next_cursor}`);
        expect(second.items.map((n) => n.id)).toEqual([id(22), id(21)]);
        const third = await search('共同的关键词', `&limit=2&cursor=${second.next_cursor}`);
        expect(third.items.map((n) => n.id)).toEqual([id(20)]);
        expect(third.next_cursor).toBeNull();
    });

    it('关键词 1 到 100 个字符，首尾的空白不算', async () => {
        expect((await get(t, '/api/v1/search?q=')).status).toBe(400);
        expect((await get(t, '/api/v1/search?q=%20%20')).status).toBe(400);
        expect((await get(t, '/api/v1/search')).status).toBe(400);
        expect((await get(t, `/api/v1/search?q=${'a'.repeat(101)}`)).status).toBe(400);
        expect((await get(t, `/api/v1/search?q=${'a'.repeat(100)}`)).status).toBe(200);
        expect(await found('  会议  ')).toEqual([id(1)]);
    });

    it('未登录不能搜索', async () => {
        expect((await t.request('/api/v1/search?q=x')).status).toBe(401);
    });
});

describe('偏好接口', () => {
    // 共用的认领助手会把网页会话的闲置时长改成 7 天；这一组看的是服务端的默认值
    beforeEach(async () => {
        await resetDatabase();
        t = await createClaimedApp({}, { webSessionIdle: null });
    });

    const DEFAULTS = {
        default_note_format: 'rich',
        external_media_normal: 'click',
        external_media_vault: 'click',
        folder_sort: 'name_asc',
        note_sort: 'updated_desc',
        auto_lock: 'off',
        web_session_idle: '1d',
        language: 'zh-CN',
        time_display: 'local',
        app_title: 'SecureNote',
        lock_shortcut: 'Mod+Shift+L',
        editor_end_space_enabled: true,
        editor_end_space: 50,
    };

    it('时间按本地还是 UTC 显示：默认本地；只认 local、utc', async () => {
        expect(await (await get(t, '/api/v1/preferences')).json()).toMatchObject({ time_display: 'local' });
        const res = await send('PATCH', '/api/v1/preferences', { time_display: 'utc' });
        expect(await res.json()).toMatchObject({ time_display: 'utc' });
        for (const bad of ['UTC', 'gmt', '+08:00', '']) {
            expect((await send('PATCH', '/api/v1/preferences', { time_display: bad })).status, bad).toBe(400);
        }
        await send('PATCH', '/api/v1/preferences', { time_display: 'local' });
    });

    it('编辑区的底部留白：默认开、50%；10 到 90 按 10 调；关掉时数值留着；别的取值被拒绝', async () => {
        let res = await send('PATCH', '/api/v1/preferences', { editor_end_space: 30 });
        expect(await res.json()).toMatchObject({ editor_end_space_enabled: true, editor_end_space: 30 });
        res = await send('PATCH', '/api/v1/preferences', { editor_end_space_enabled: false });
        expect(await res.json()).toMatchObject({ editor_end_space_enabled: false, editor_end_space: 30 });
        expect(await (await get(t, '/api/v1/preferences')).json()).toMatchObject({
            editor_end_space_enabled: false,
            editor_end_space: 30,
        });
        for (const bad of [0, 5, 35, 100, 50.5, '50', null]) {
            const status = (await send('PATCH', '/api/v1/preferences', { editor_end_space: bad })).status;
            expect(status, JSON.stringify(bad)).toBe(400);
        }
        expect((await send('PATCH', '/api/v1/preferences', { editor_end_space_enabled: 'yes' })).status).toBe(400);
        await send('PATCH', '/api/v1/preferences', { editor_end_space_enabled: true, editor_end_space: 50 });
    });

    it('网页会话的闲置时长：默认 1 天，可选 1、6、12 小时和 1、3、7 天，别的取值被拒绝', async () => {
        expect(await (await get(t, '/api/v1/preferences')).json()).toMatchObject({ web_session_idle: '1d' });
        for (const value of ['1h', '6h', '12h', '1d', '3d', '7d']) {
            const res = await send('PATCH', '/api/v1/preferences', { web_session_idle: value });
            expect(await res.json(), value).toMatchObject({ web_session_idle: value });
        }
        for (const bad of ['30d', '2h', '', 'off']) {
            expect((await send('PATCH', '/api/v1/preferences', { web_session_idle: bad })).status, bad).toBe(400);
        }
    });

    it('语言：默认中文，可以改成英文；不认识的语言被拒绝', async () => {
        const res = await send('PATCH', '/api/v1/preferences', { language: 'en' });
        expect(await res.json()).toMatchObject({ language: 'en' });
        expect(await (await get(t, '/api/v1/preferences')).json()).toMatchObject({ language: 'en' });
        for (const bad of ['ja', 'zh', 'EN', '']) {
            expect((await send('PATCH', '/api/v1/preferences', { language: bad })).status, bad).toBe(400);
        }
    });

    it('锁屏：闲置自动锁屏的时长、锁屏的快捷键；写法不对的快捷键被拒绝，清空恢复默认', async () => {
        const res = await send('PATCH', '/api/v1/preferences', { auto_lock: '15m', lock_shortcut: 'Alt+Shift+K' });
        expect(await res.json()).toMatchObject({ auto_lock: '15m', lock_shortcut: 'Alt+Shift+K' });
        expect((await send('PATCH', '/api/v1/preferences', { lock_shortcut: 'F9' })).status).toBe(200);
        for (const bad of ['L', 'Shift+Mod+L', 'Mod+l', 'Mod+Shift', 'Mod+Shift+LL', 'Ctrl+L', 'Mod+F13']) {
            expect((await send('PATCH', '/api/v1/preferences', { lock_shortcut: bad })).status, bad).toBe(400);
        }
        expect((await send('PATCH', '/api/v1/preferences', { auto_lock: '2m' })).status).toBe(400);
        await send('PATCH', '/api/v1/preferences', { lock_shortcut: '' });
        expect(await (await get(t, '/api/v1/preferences')).json()).toMatchObject({ lock_shortcut: 'Mod+Shift+L' });
    });

    it('放宽保护（关掉或调长自动锁屏、调长网页会话的闲置时长）要求最近再次验证过；收紧、不变、别的偏好不用', async () => {
        await send('PATCH', '/api/v1/preferences', { auto_lock: '15m', web_session_idle: '1d' });
        t.clock.advance(SESSION.reauthWindowMs + 1000);
        for (const patch of [
            { auto_lock: 'off' },
            { auto_lock: '1h' },
            { web_session_idle: '3d' },
            { auto_lock: '5m', web_session_idle: '7d' },
        ]) {
            const res = await send('PATCH', '/api/v1/preferences', patch);
            expect(res.status, JSON.stringify(patch)).toBe(403);
            expect(((await res.json()) as ErrorBody).error.code).toBe('reauth_required');
        }
        expect(await (await get(t, '/api/v1/preferences')).json()).toMatchObject({
            auto_lock: '15m',
            web_session_idle: '1d',
        });
        for (const patch of [
            { auto_lock: '5m' },
            { auto_lock: '5m' },
            { web_session_idle: '6h' },
            { default_note_format: 'markdown' },
        ]) {
            expect((await send('PATCH', '/api/v1/preferences', patch)).status, JSON.stringify(patch)).toBe(200);
        }
        await t.post('/api/v1/auth/reauth', { login_auth: PASSWORD }, { cookie: t.cookie });
        const res = await send('PATCH', '/api/v1/preferences', { auto_lock: 'off', web_session_idle: '7d' });
        expect(await res.json()).toMatchObject({ auto_lock: 'off', web_session_idle: '7d' });
    });

    it('默认值', async () => {
        const res = await get(t, '/api/v1/preferences');
        expect(res.status).toBe(200);
        expect(await res.json()).toEqual(DEFAULTS);
    });

    it('只改提交的项，其余保持不变', async () => {
        const res = await send('PATCH', '/api/v1/preferences', { default_note_format: 'markdown' });
        expect(res.status).toBe(200);
        expect(await res.json()).toEqual({ ...DEFAULTS, default_note_format: 'markdown' });
        await send('PATCH', '/api/v1/preferences', { external_media_normal: 'always' });
        expect(await (await get(t, '/api/v1/preferences')).json()).toEqual({
            ...DEFAULTS,
            default_note_format: 'markdown',
            external_media_normal: 'always',
        });
    });

    it('普通笔记和私密笔记本的外部媒体策略分别设置', async () => {
        await send('PATCH', '/api/v1/preferences', { external_media_normal: 'always', external_media_vault: 'never' });
        expect(await (await get(t, '/api/v1/preferences')).json()).toMatchObject({
            external_media_normal: 'always',
            external_media_vault: 'never',
        });
    });

    it('安全加载只有普通笔记有：私密笔记引用了哪些地址不能让服务端知道（D50）', async () => {
        const res = await send('PATCH', '/api/v1/preferences', { external_media_normal: 'proxy' });
        expect(await res.json()).toMatchObject({ external_media_normal: 'proxy', external_media_vault: 'click' });
        expect((await send('PATCH', '/api/v1/preferences', { external_media_vault: 'proxy' })).status).toBe(400);
    });

    it('文件夹和笔记的排序方式分别设置', async () => {
        const res = await send('PATCH', '/api/v1/preferences', { folder_sort: 'name_asc', note_sort: 'title_desc' });
        expect(await res.json()).toMatchObject({ folder_sort: 'name_asc', note_sort: 'title_desc' });
        await send('PATCH', '/api/v1/preferences', { note_sort: 'created_asc' });
        expect(await (await get(t, '/api/v1/preferences')).json()).toMatchObject({
            folder_sort: 'name_asc',
            note_sort: 'created_asc',
        });
        expect((await send('PATCH', '/api/v1/preferences', { folder_sort: 'random' })).status).toBe(400);
        // 「手动」只对文件夹有意义
        expect((await send('PATCH', '/api/v1/preferences', { note_sort: 'manual' })).status).toBe(400);
    });

    it('笔记本的标题：可以改，首尾空白和控制字符去掉，最多 40 个字符；清空恢复为默认', async () => {
        const meta = async () =>
            ((await (await t.request('/api/v1/meta', { headers: { cookie: t.cookie } })).json()) as { title: string })
                .title;
        const anonymous = async () => ((await (await t.request('/api/v1/meta')).json()) as { title: string }).title;
        expect(await meta()).toBe('SecureNote');

        const res = await send('PATCH', '/api/v1/preferences', { app_title: '  老王的\n笔记本 📒 ' });
        expect(((await res.json()) as { app_title: string }).app_title).toBe('老王的 笔记本 📒');
        // 登录之后的实例信息里有；没登录的人看到的一律是默认的标题，看不出这是谁的笔记本
        expect(await meta()).toBe('老王的 笔记本 📒');
        expect(await anonymous()).toBe('SecureNote');

        const long = '字'.repeat(39) + '📒📒';
        await send('PATCH', '/api/v1/preferences', { app_title: long });
        expect(await meta()).toBe('字'.repeat(39) + '📒');
        expect((await send('PATCH', '/api/v1/preferences', { app_title: 'x'.repeat(161) })).status).toBe(400);

        await send('PATCH', '/api/v1/preferences', { app_title: '   ' });
        expect(await meta()).toBe('SecureNote');
        expect(await row<{ settings: string }>(`SELECT settings FROM instance`)).not.toMatchObject({
            settings: expect.stringContaining('app_title') as unknown,
        });
    });

    it('不认识的取值被拒绝', async () => {
        expect((await send('PATCH', '/api/v1/preferences', { default_note_format: 'html' })).status).toBe(400);
        expect((await send('PATCH', '/api/v1/preferences', { external_media_normal: 'sometimes' })).status).toBe(400);
        expect(await (await get(t, '/api/v1/preferences')).json()).toEqual(DEFAULTS);
    });

    it('改偏好不需要再次验证（与限额不同）', async () => {
        t.clock.advance(SESSION.reauthWindowMs + 1000);
        expect((await send('PATCH', '/api/v1/preferences', { default_note_format: 'markdown' })).status).toBe(200);
        expect((await send('PATCH', '/api/v1/instance/settings', { limits: { daily_requests: 50_000 } })).status).toBe(
            403,
        );
    });

    it('偏好和限额存在一起，互不覆盖', async () => {
        await send('PATCH', '/api/v1/instance/settings', { limits: { daily_requests: 50_000 } });
        await send('PATCH', '/api/v1/preferences', { default_note_format: 'markdown' });
        await send('PATCH', '/api/v1/instance/settings', { limits: { trash_retention_days: 7 } });
        expect(await (await get(t, '/api/v1/preferences')).json()).toMatchObject({ default_note_format: 'markdown' });
        const settings = (await (await get(t, '/api/v1/instance/settings')).json()) as {
            limits: Record<string, number>;
        };
        expect(settings.limits).toMatchObject({ daily_requests: 50_000, trash_retention_days: 7 });
    });

    it('值没变时不写数据库', async () => {
        await send('PATCH', '/api/v1/preferences', { default_note_format: 'markdown' });
        const before = await row<{ settings: string }>(`SELECT settings FROM instance`);
        await send('PATCH', '/api/v1/preferences', { default_note_format: 'markdown' });
        expect(await row(`SELECT settings FROM instance`)).toEqual(before);
    });

    it('未登录不能读写', async () => {
        expect((await t.request('/api/v1/preferences')).status).toBe(401);
        expect((await t.send('PATCH', '/api/v1/preferences', { default_note_format: 'markdown' })).status).toBe(401);
    });
});

describe('写保护期间', () => {
    beforeEach(async () => {
        await push(t, folderPut(1), noteCreate(10));
        await send('DELETE', `/api/v1/notes/${id(10)}`);
        const day = new Date(t.clock.now()).toISOString().slice(0, 10);
        await db
            .prepare(
                `INSERT INTO usage_daily (day, rows_written) VALUES (?1, 80000) ON CONFLICT (day) DO UPDATE SET rows_written = 80000`,
            )
            .bind(day)
            .run();
    });

    it('所有数据写入都被拒绝', async () => {
        const attempts: [string, string, unknown?][] = [
            ['PUT', `/api/v1/folders/${id(2)}`, { mutation_id: mid(), name: 'x', sort_key: 'a' }],
            ['DELETE', `/api/v1/folders/${id(1)}`],
            [
                'POST',
                '/api/v1/notes',
                { mutation_id: mid(), id: id(11), format: 'markdown', markdown: 'x', schema_version: 0 },
            ],
            ['PATCH', `/api/v1/notes/${id(10)}`, { mutation_id: mid(), title: 'x' }],
            ['POST', `/api/v1/trash/note/${id(10)}/restore`],
            ['DELETE', `/api/v1/trash/note/${id(10)}`],
            ['PATCH', '/api/v1/preferences', { default_note_format: 'markdown' }],
        ];
        for (const [method, path, body] of attempts) {
            const res = await send(method, path, body);
            expect(res.status, `${method} ${path}`).toBe(503);
            expect((await errorOf(res)).code).toBe('write_protected');
        }
    });

    it('读取照常', async () => {
        for (const path of [
            '/api/v1/folders',
            '/api/v1/notes',
            `/api/v1/notes/${id(10)}`,
            '/api/v1/trash',
            '/api/v1/search?q=x',
            '/api/v1/preferences',
        ]) {
            expect((await get(t, path)).status, path).toBe(200);
        }
    });
});
