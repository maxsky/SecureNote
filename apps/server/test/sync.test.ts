// 同步的读取：探测、增量拉取、批量取正文（docs/09-sync-protocol.md 第 4、8 节）。
import { beforeEach, describe, expect, it } from 'vitest';
import { SYNC } from '../src/config';
import type { ErrorBody } from '../src/errors';
import { createClaimedApp, resetDatabase } from './helpers';
import {
    apply,
    changes,
    type ChangesJson,
    type Claimed,
    contentPut,
    db,
    folderPut,
    get,
    id,
    noteCreate,
    push,
    richCreate,
    seqOf,
} from './notes-helpers';

let t: Claimed;

beforeEach(async () => {
    await resetDatabase();
    t = await createClaimedApp();
});

interface ContentsJson {
    contents: {
        id: string;
        format: string;
        schema_version: number;
        content_version: number;
        doc: string | null;
        markdown: string;
    }[];
    remaining_ids: string[];
    missing_ids: string[];
}

const contents = (ids: string[], scope = 'normal') =>
    t.post('/api/v1/sync/contents', { scope, ids }, { cookie: t.cookie });

/** 从游标 0 开始一页一页拉到底，返回每一页。 */
async function pullAll(limit: number): Promise<ChangesJson[]> {
    const pages: ChangesJson[] = [];
    let cursor = 0;
    for (let guard = 0; guard < 200; guard++) {
        const page = await changes(t, cursor, limit);
        pages.push(page);
        if (!page.has_more) return pages;
        expect(page.next_cursor, '游标必须前进').toBeGreaterThan(cursor);
        cursor = page.next_cursor;
    }
    throw new Error('拉取没有结束');
}

describe('探测', () => {
    it('刚认领的实例：两条流的序号都是 0，私密流未解锁', async () => {
        const res = await get(t, '/api/v1/sync/head');
        expect(res.status).toBe(200);
        expect(await res.json()).toEqual({ epoch: 1, normal: 0, vault: null });
    });

    it('每次写入之后序号加 1', async () => {
        await push(t, folderPut(1), noteCreate(10));
        expect(await (await get(t, '/api/v1/sync/head')).json()).toMatchObject({ normal: 2 });
    });

    it('未登录不能探测', async () => {
        expect((await t.request('/api/v1/sync/head')).status).toBe(401);
    });
});

describe('增量拉取', () => {
    it('没有任何数据时返回空页', async () => {
        expect(await changes(t)).toEqual({
            epoch: 1,
            seq: 0,
            folders: [],
            notes: [],
            attachments: [],
            vault_folders: [],
            vault_notes: [],
            vault_attachments: [],
            deleted: [],
            next_cursor: 0,
            has_more: false,
        });
    });

    it('从 0 开始拉到全部内容；笔记只有元数据，不含正文', async () => {
        await push(t, folderPut(1), noteCreate(10, { folder_id: id(1) }), richCreate(11));
        const page = await changes(t);
        expect(page.folders.map((f) => f.id)).toEqual([id(1)]);
        expect(page.notes.map((n) => n.id)).toEqual([id(10), id(11)]);
        expect(page.next_cursor).toBe(3);
        expect(page.has_more).toBe(false);
        expect(page.notes[0]).not.toHaveProperty('markdown');
        expect(page.notes[0]).not.toHaveProperty('doc');
        // 幂等用的变更 id 是服务端内部的字段，不下发
        expect(page.notes[0]).not.toHaveProperty('mutation_id');
    });

    it('只返回序号大于游标的行', async () => {
        await push(t, folderPut(1), folderPut(2));
        const cursor = await seqOf();
        await push(t, folderPut(3), noteCreate(10));
        const page = await changes(t, cursor);
        expect(page.folders.map((f) => f.id)).toEqual([id(3)]);
        expect(page.notes.map((n) => n.id)).toEqual([id(10)]);
        expect(page.next_cursor).toBe(cursor + 2);
    });

    it('一行被改了多次，只拉到最新的状态', async () => {
        await apply(t, noteCreate(10));
        await apply(t, { type: 'note.put_meta', id: id(10), title: '第一次改' });
        await apply(t, { type: 'note.put_meta', id: id(10), title: '第二次改' });
        const page = await changes(t);
        expect(page.notes).toHaveLength(1);
        expect(page.notes[0]).toMatchObject({ title: '第二次改', change_seq: 3 });
    });

    it('进回收站的条目带着 deleted_at 出现在列表里；物理删除的出现在 deleted 里', async () => {
        await push(t, noteCreate(10), noteCreate(11));
        await apply(t, { type: 'note.delete', id: id(10) });
        await apply(t, { type: 'note.purge', id: id(11) });
        const page = await changes(t);
        expect(page.notes.map((n) => n.id)).toEqual([id(10)]);
        expect(page.notes[0]!.deleted_at).not.toBeNull();
        expect(page.deleted).toEqual([{ type: 'note', id: id(11) }]);
    });

    it('拉到底之后游标等于这条流当前的序号，再拉一次是空页', async () => {
        await push(t, folderPut(1), noteCreate(10));
        const page = await changes(t);
        expect(page.next_cursor).toBe(page.seq);
        const again = await changes(t, page.next_cursor);
        expect(again).toMatchObject({ folders: [], notes: [], deleted: [], has_more: false, next_cursor: page.seq });
    });

    describe('分页', () => {
        it('一页一页拉到底，每一行正好出现一次', async () => {
            // 25 个文件夹和 25 篇笔记交替写入
            for (let i = 0; i < 5; i++) {
                const batch = Array.from({ length: 5 }, (_, j) => i * 5 + j + 1);
                await push(t, ...batch.flatMap((n) => [folderPut(n), noteCreate(100 + n)]));
            }
            const pages = await pullAll(7);
            expect(pages.length).toBeGreaterThan(5);
            const folderIds = pages.flatMap((p) => p.folders.map((f) => f.id));
            const noteIds = pages.flatMap((p) => p.notes.map((n) => n.id));
            expect(folderIds).toHaveLength(25);
            expect(noteIds).toHaveLength(25);
            expect(new Set([...folderIds, ...noteIds]).size).toBe(50);
            // 每一页内部和页与页之间，序号都是递增的
            const seqs = pages.flatMap((p) =>
                [...p.folders, ...p.notes].map((r) => r.change_seq).sort((a, b) => a - b),
            );
            expect(seqs).toEqual([...seqs].sort((a, b) => a - b));
            expect(pages.at(-1)!.next_cursor).toBe(50);
        });

        it('不会把同一个序号的行拆到两页', async () => {
            // 物理删除一个装了 60 篇笔记的文件夹：60 个墓碑共用一个序号
            await apply(t, folderPut(1));
            await db
                .prepare(
                    `INSERT INTO notes (id, scope, folder_id, title, excerpt, format, pinned, schema_version,
                                        content_version, content_size, created_at, updated_at, change_seq)
                     WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 60)
                     SELECT printf('00000000-0000-7000-9000-%012x', i), 'normal', ?1, 't', '', 'markdown', 0, 0, 1, 0, 0, 0, 0
                     FROM n`,
                )
                .bind(id(1))
                .run();
            await apply(t, { type: 'folder.purge', id: id(1) });
            await push(t, folderPut(2), folderPut(3));

            // 一页只要 10 行，但第二个序号有 60 行，必须整个放在同一页里
            const pages = await pullAll(10);
            const sizes = pages.map((p) => p.deleted.length);
            expect(sizes.reduce((a, b) => a + b, 0)).toBe(61);
            expect(sizes).toContain(60);
            for (const page of pages) expect([0, 1, 60, 61]).toContain(page.deleted.length);
        });

        it('游标必填：不传、不是非负整数都返回 400（契约里也是必填，docs/10-api.md 第 4 节）', async () => {
            for (const query of ['', '&cursor=-1', '&cursor=1.5', '&cursor=abc']) {
                expect((await get(t, `/api/v1/sync/changes?scope=normal${query}`)).status).toBe(400);
            }
        });

        it('每页最多 500 行，不传时默认 500', async () => {
            expect((await get(t, '/api/v1/sync/changes?scope=normal&cursor=0&limit=501')).status).toBe(400);
            expect((await get(t, '/api/v1/sync/changes?scope=normal&cursor=0&limit=500')).status).toBe(200);
            expect(SYNC.changesPageSize).toBe(500);
        });
    });

    describe('游标失效', () => {
        const expired = async (cursor: number) => {
            const res = await get(t, `/api/v1/sync/changes?scope=normal&cursor=${cursor}`);
            return { status: res.status, body: (await res.json()) as ErrorBody };
        };

        it('游标早于墓碑回收的水位：必须全量重同步', async () => {
            await push(t, folderPut(1), folderPut(2), folderPut(3));
            await db.prepare(`UPDATE sync_meta SET min_valid_seq = 2 WHERE scope = 'normal'`).run();
            const { status, body } = await expired(1);
            expect(status).toBe(410);
            expect(body.error.code).toBe('cursor_expired');
            expect(body.error.details).toMatchObject({ epoch: 1, seq: 3 });
            // 水位及之后的游标仍然可用
            expect((await get(t, '/api/v1/sync/changes?scope=normal&cursor=2')).status).toBe(200);
        });

        it('游标比服务端的序号还大（数据库被恢复到了过去）：必须全量重同步', async () => {
            await push(t, folderPut(1));
            expect((await expired(5)).status).toBe(410);
        });

        it('游标 0 始终可用：全量重同步和新设备的首次同步都从它开始', async () => {
            await push(t, folderPut(1), folderPut(2));
            // 0 在水位之下，但它表示「我什么都没有」，没有需要靠墓碑删掉的东西
            await db.prepare(`UPDATE sync_meta SET min_valid_seq = 2 WHERE scope = 'normal'`).run();
            const res = await get(t, '/api/v1/sync/changes?scope=normal&cursor=0');
            expect(res.status).toBe(200);
            expect(((await res.json()) as ChangesJson).folders).toHaveLength(2);
        });

        it('纪元随每个响应下发', async () => {
            await db.prepare(`UPDATE instance SET sync_epoch = 7`).run();
            expect((await changes(t)).epoch).toBe(7);
            expect(await (await get(t, '/api/v1/sync/head')).json()).toMatchObject({ epoch: 7 });
        });
    });

    it('参数不合法时返回 400', async () => {
        for (const query of [
            'scope=normal',
            'scope=normal&cursor=-1',
            'scope=other&cursor=0',
            'scope=normal&cursor=abc',
        ]) {
            expect((await get(t, `/api/v1/sync/changes?${query}`)).status, query).toBe(400);
        }
    });

    it('未登录不能拉取；私密流在未解锁时不能拉取', async () => {
        expect((await t.request('/api/v1/sync/changes?scope=normal&cursor=0')).status).toBe(401);
        expect((await get(t, '/api/v1/sync/changes?scope=vault&cursor=0')).status).toBe(423);
    });
});

describe('批量取正文', () => {
    it('按请求里的顺序返回，带类型和版本', async () => {
        const rich = richCreate(11);
        await push(t, noteCreate(10, { markdown: '# 十' }), rich);
        await apply(t, contentPut(10, 1, '# 十，第二版'));
        const body = (await (await contents([id(11), id(10)])).json()) as ContentsJson;
        expect(body).toEqual({
            contents: [
                { id: id(11), format: 'rich', schema_version: 1, content_version: 1, doc: rich.doc, markdown: '正文' },
                {
                    id: id(10),
                    format: 'markdown',
                    schema_version: 0,
                    content_version: 2,
                    doc: null,
                    markdown: '# 十，第二版',
                },
            ],
            vault_contents: [],
            remaining_ids: [],
            missing_ids: [],
        });
    });

    it('已经不存在的 id 单独列出', async () => {
        await apply(t, noteCreate(10));
        const body = (await (await contents([id(10), id(99)])).json()) as ContentsJson;
        expect(body.contents.map((c) => c.id)).toEqual([id(10)]);
        expect(body.missing_ids).toEqual([id(99)]);
    });

    it('回收站里的笔记照样能取到正文', async () => {
        await apply(t, noteCreate(10));
        await apply(t, { type: 'note.delete', id: id(10) });
        const body = (await (await contents([id(10)])).json()) as ContentsJson;
        expect(body.contents).toHaveLength(1);
    });

    it('按字节数分页：累计超过约 1 MB 就停下，剩下的 id 让客户端继续请求', async () => {
        const big = 'a'.repeat(600_000);
        await apply(t, noteCreate(1, { markdown: big }));
        await apply(t, noteCreate(2, { markdown: big }));
        await apply(t, noteCreate(3, { markdown: '小' }));

        const first = (await (await contents([id(1), id(2), id(3)])).json()) as ContentsJson;
        expect(first.contents.map((c) => c.id)).toEqual([id(1), id(3)]);
        expect(first.remaining_ids).toEqual([id(2)]);

        const second = (await (await contents(first.remaining_ids)).json()) as ContentsJson;
        expect(second.contents.map((c) => c.id)).toEqual([id(2)]);
        expect(second.remaining_ids).toEqual([]);
        expect(second.contents[0]!.markdown).toHaveLength(600_000);
    });

    it('重复的 id 只返回一次', async () => {
        await apply(t, noteCreate(10));
        const body = (await (await contents([id(10), id(10)])).json()) as ContentsJson;
        expect(body.contents).toHaveLength(1);
    });

    it('一次最多 50 个 id，至少 1 个', async () => {
        const many = Array.from({ length: 51 }, (_, i) => id(i + 1));
        expect((await contents(many)).status).toBe(400);
        expect((await contents(many.slice(0, 50))).status).toBe(200);
        expect((await contents([])).status).toBe(400);
    });

    it('未登录不能取；私密流尚未开放', async () => {
        expect((await t.post('/api/v1/sync/contents', { scope: 'normal', ids: [id(1)] })).status).toBe(401);
        expect((await contents([id(1)], 'vault')).status).toBe(423);
    });
});
