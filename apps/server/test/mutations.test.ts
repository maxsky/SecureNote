// 普通区的写入：每种变更、每种结果状态（docs/09-sync-protocol.md 第 5–7 节）。
// 这里通过 /sync/push 来驱动；Web 的单条写接口走的是同一段代码。
import { beforeEach, describe, expect, it } from 'vitest';
import { CONTENT_LIMITS, SYNC } from '../src/config';
import { createClaimedApp, resetDatabase } from './helpers';
import {
    apply,
    changes,
    type Claimed,
    contentPut,
    count,
    db,
    folderPut,
    get,
    id,
    mid,
    noteCreate,
    push,
    pushRaw,
    richCreate,
    row,
    seqOf,
} from './notes-helpers';

let t: Claimed;

beforeEach(async () => {
    await resetDatabase();
    t = await createClaimedApp();
});

describe('文件夹', () => {
    it('新建：写入一行，序号加 1', async () => {
        const result = await apply(t, folderPut(1));
        expect(result).toMatchObject({ status: 'ok', change_seq: 1, has_more: false });
        // 没有的项不出现，而不是 null
        expect(result).not.toHaveProperty('error');
        expect(result).not.toHaveProperty('note');
        expect(result.folder).toMatchObject({
            id: id(1),
            parent_id: null,
            name: '文件夹 1',
            sort_key: 'a1',
            deleted_at: null,
            change_seq: 1,
        });
        // 时间由服务端按自己的时钟填写
        expect(result.folder!.created_at).toBe(t.clock.now());
        expect(await seqOf()).toBe(1);
    });

    it('新建时可以带上创建时间（离线创建的条目）', async () => {
        const result = await apply(t, folderPut(1, { created_at: 1_700_000_000_000, updated_at: 1_700_000_500_000 }));
        expect(result.folder).toMatchObject({ created_at: 1_700_000_000_000, updated_at: 1_700_000_500_000 });
    });

    it('新建在另一个文件夹下面', async () => {
        await apply(t, folderPut(1));
        const result = await apply(t, folderPut(2, { parent_id: id(1) }));
        expect(result).toMatchObject({ status: 'ok', folder: { parent_id: id(1) } });
    });

    it('新建时缺少名称或排序键被拒绝，不占用序号', async () => {
        const result = await apply(t, { type: 'folder.put', id: id(1), name: '只有名字' });
        expect(result).toMatchObject({ status: 'rejected', error: { code: 'invalid_request' } });
        expect(await seqOf()).toBe(0);
        expect(await count('folders')).toBe(0);
    });

    it.each([
        ['空的', ''],
        ['只有空白的', '   '],
    ])('%s名称被拒绝', async (_label, name) => {
        expect(await apply(t, folderPut(1, { name }))).toMatchObject({
            status: 'rejected',
            error: { code: 'invalid_request' },
        });
    });

    it('名称最长 200 个字符，按字符而不是按编码单元计', async () => {
        expect((await apply(t, folderPut(1, { name: '好'.repeat(200) }))).status).toBe('ok');
        // 一个表情占两个编码单元，但只算一个字符
        expect((await apply(t, folderPut(2, { name: '😀'.repeat(200) }))).status).toBe('ok');
        expect(await apply(t, folderPut(3, { name: '好'.repeat(201) }))).toMatchObject({
            status: 'rejected',
            error: { code: 'too_large', details: { max_chars: 200 } },
        });
    });

    it('更新时只改出现的字段：一边改名、一边移动，互不覆盖', async () => {
        await push(t, folderPut(1), folderPut(2));
        // 设备 A 只改名
        const renamed = await apply(t, { type: 'folder.put', id: id(2), name: '新名字' });
        expect(renamed.folder).toMatchObject({ name: '新名字', parent_id: null, sort_key: 'a2' });
        // 设备 B 只移动，它并不知道改名的事
        const moved = await apply(t, { type: 'folder.put', id: id(2), parent_id: id(1) });
        expect(moved.folder).toMatchObject({ name: '新名字', parent_id: id(1) });
    });

    it('改名：后到的生效', async () => {
        await apply(t, folderPut(1));
        await apply(t, { type: 'folder.put', id: id(1), name: '甲' });
        const last = await apply(t, { type: 'folder.put', id: id(1), name: '乙' });
        expect(last.folder!.name).toBe('乙');
    });

    it('没有任何变化的更新不写数据库', async () => {
        const created = await apply(t, folderPut(1));
        const same = await apply(t, {
            type: 'folder.put',
            id: id(1),
            name: '文件夹 1',
            sort_key: 'a1',
            parent_id: null,
        });
        expect(same).toMatchObject({ status: 'ok', change_seq: created.change_seq });
        expect(await seqOf()).toBe(1);
    });

    it('同一个变更重复提交：第二次不再写入', async () => {
        const mutation = { ...folderPut(1), mutation_id: mid() };
        await apply(t, mutation);
        const rename = { type: 'folder.put', id: id(1), name: '改过的名字', mutation_id: mid() };
        const first = await apply(t, rename);
        const retry = await apply(t, rename);
        expect(retry).toMatchObject({ status: 'ok', change_seq: first.change_seq });
        expect(await seqOf()).toBe(2);
    });

    it('两个同名的文件夹都保留，名称不要求唯一', async () => {
        const results = await push(t, folderPut(1, { name: '工作' }), folderPut(2, { name: '工作' }));
        expect(results.map((r) => r.status)).toEqual(['ok', 'ok']);
        expect(await count('folders')).toBe(2);
    });

    describe('目标文件夹不可用时改放到根下', () => {
        it('新建时指定的上级不存在', async () => {
            const result = await apply(t, folderPut(1, { parent_id: id(99) }));
            expect(result).toMatchObject({ status: 'adjusted', folder: { parent_id: null } });
        });

        it('新建时指定的上级在回收站里', async () => {
            await apply(t, folderPut(1));
            await apply(t, { type: 'folder.delete', id: id(1) });
            const result = await apply(t, folderPut(2, { parent_id: id(1) }));
            expect(result).toMatchObject({ status: 'adjusted', folder: { parent_id: null } });
        });

        it('上级的上级在回收站里，同样不可用', async () => {
            await push(t, folderPut(1), folderPut(2, { parent_id: id(1) }));
            await apply(t, { type: 'folder.delete', id: id(1) });
            const result = await apply(t, folderPut(3, { parent_id: id(2) }));
            expect(result).toMatchObject({ status: 'adjusted', folder: { parent_id: null } });
        });

        it('移动到已删除的文件夹', async () => {
            await push(t, folderPut(1), folderPut(2), folderPut(3, { parent_id: id(1) }));
            await apply(t, { type: 'folder.delete', id: id(2) });
            const result = await apply(t, { type: 'folder.put', id: id(3), parent_id: id(2) });
            expect(result).toMatchObject({ status: 'adjusted', folder: { parent_id: null } });
        });
    });

    describe('成环与深度', () => {
        it('不能移到自己下面', async () => {
            await apply(t, folderPut(1));
            const result = await apply(t, { type: 'folder.put', id: id(1), parent_id: id(1) });
            expect(result).toMatchObject({ status: 'rejected', error: { details: { reason: 'cycle' } } });
        });

        it('不能移到自己的后代下面', async () => {
            await push(t, folderPut(1), folderPut(2, { parent_id: id(1) }), folderPut(3, { parent_id: id(2) }));
            const result = await apply(t, { type: 'folder.put', id: id(1), parent_id: id(3) });
            expect(result).toMatchObject({ status: 'rejected', error: { details: { reason: 'cycle' } } });
            expect(
                (await row<{ parent_id: string | null }>(`SELECT parent_id FROM folders WHERE id = ?1`, id(1)))
                    ?.parent_id,
            ).toBeNull();
        });

        it('把 X 移到 Y 下、同时把 Y 移到 X 下：先到的生效，后到的被拒绝', async () => {
            await push(t, folderPut(1), folderPut(2));
            const first = await apply(t, { type: 'folder.put', id: id(1), parent_id: id(2) });
            const second = await apply(t, { type: 'folder.put', id: id(2), parent_id: id(1) });
            expect(first.status).toBe('ok');
            expect(second).toMatchObject({ status: 'rejected', error: { details: { reason: 'cycle' } } });
        });

        it('两个互相冲突的移动同时到达，也不会成环', async () => {
            await push(t, folderPut(1), folderPut(2));
            const [a, b] = await Promise.all([
                apply(t, { type: 'folder.put', id: id(1), parent_id: id(2) }),
                apply(t, { type: 'folder.put', id: id(2), parent_id: id(1) }),
            ]);
            expect([a.status, b.status].sort()).toEqual(['ok', 'rejected']);
            const parents = await db
                .prepare(`SELECT id, parent_id FROM folders ORDER BY id`)
                .all<{ parent_id: string | null }>();
            // 至少有一个还在根下
            expect(parents.results.some((folder) => folder.parent_id === null)).toBe(true);
        });

        it('最多 16 层', async () => {
            // 一层套一层，建到第 16 层
            const chain = Array.from({ length: 16 }, (_, i) => folderPut(i + 1, i === 0 ? {} : { parent_id: id(i) }));
            const results = [...(await push(t, ...chain.slice(0, 10))), ...(await push(t, ...chain.slice(10)))];
            expect(results.every((r) => r.status === 'ok')).toBe(true);

            const tooDeep = await apply(t, folderPut(17, { parent_id: id(16) }));
            expect(tooDeep).toMatchObject({
                status: 'rejected',
                error: { code: 'invalid_request', details: { reason: 'too_deep', max_depth: 16 } },
            });
        });

        it('移动整棵子树时，按移动之后的总深度检查', async () => {
            // 一条 10 层的链，和一棵 7 层的子树
            const chain = Array.from({ length: 10 }, (_, i) => folderPut(i + 1, i === 0 ? {} : { parent_id: id(i) }));
            const tree = Array.from({ length: 7 }, (_, i) =>
                folderPut(i + 101, i === 0 ? {} : { parent_id: id(i + 100) }),
            );
            await push(t, ...chain);
            await push(t, ...tree);

            // 接在第 10 层下面会有 17 层
            expect(await apply(t, { type: 'folder.put', id: id(101), parent_id: id(10) })).toMatchObject({
                status: 'rejected',
                error: { details: { reason: 'too_deep' } },
            });
            // 接在第 9 层下面正好 16 层
            expect((await apply(t, { type: 'folder.put', id: id(101), parent_id: id(9) })).status).toBe('ok');
        });
    });

    describe('回收站', () => {
        it('删除只改这一行，下面的文件夹和笔记不逐条修改', async () => {
            await push(t, folderPut(1), folderPut(2, { parent_id: id(1) }), noteCreate(10, { folder_id: id(2) }));
            const before = await seqOf();
            const result = await apply(t, { type: 'folder.delete', id: id(1) });
            expect(result.folder!.deleted_at).toBe(t.clock.now());
            expect(await seqOf()).toBe(before + 1);

            const page = await changes(t, before);
            expect(page.folders.map((f) => f.id)).toEqual([id(1)]);
            expect(page.notes).toEqual([]);
            // 进回收站不是物理删除，不出现在 deleted 里
            expect(page.deleted).toEqual([]);
        });

        it('重复删除不再写入', async () => {
            await apply(t, folderPut(1));
            const first = await apply(t, { type: 'folder.delete', id: id(1) });
            t.clock.advance(60_000);
            const again = await apply(t, { type: 'folder.delete', id: id(1) });
            expect(again.folder!.deleted_at).toBe(first.folder!.deleted_at);
            expect(await seqOf()).toBe(2);
        });

        it('恢复：清空删除时间，回到原来的位置', async () => {
            await push(t, folderPut(1), folderPut(2, { parent_id: id(1) }));
            await apply(t, { type: 'folder.delete', id: id(2) });
            const result = await apply(t, { type: 'folder.restore', id: id(2) });
            expect(result).toMatchObject({ status: 'ok', folder: { deleted_at: null, parent_id: id(1) } });
        });

        it('恢复时原来的上级已经在回收站里：恢复到根下', async () => {
            await push(t, folderPut(1), folderPut(2, { parent_id: id(1) }));
            await apply(t, { type: 'folder.delete', id: id(2) });
            await apply(t, { type: 'folder.delete', id: id(1) });
            const result = await apply(t, { type: 'folder.restore', id: id(2) });
            expect(result).toMatchObject({ status: 'adjusted', folder: { deleted_at: null, parent_id: null } });
        });

        it('不存在的文件夹：删除和恢复都返回 gone', async () => {
            expect((await apply(t, { type: 'folder.delete', id: id(1) })).status).toBe('gone');
            expect((await apply(t, { type: 'folder.restore', id: id(1) })).status).toBe('gone');
        });
    });

    describe('物理删除', () => {
        it('连同下面所有的文件夹和笔记一起删除，逐个写墓碑', async () => {
            await push(
                t,
                folderPut(1),
                folderPut(2, { parent_id: id(1) }),
                folderPut(3, { parent_id: id(2) }),
                folderPut(4),
                noteCreate(10, { folder_id: id(1) }),
                noteCreate(11, { folder_id: id(3) }),
                noteCreate(12, { folder_id: id(4) }),
                noteCreate(13),
            );
            const before = await seqOf();
            const result = await apply(t, { type: 'folder.purge', id: id(1) });
            expect(result).toMatchObject({ status: 'ok', has_more: false });

            // 别的文件夹和根下的笔记不受影响
            expect((await db.prepare(`SELECT id FROM folders`).all<{ id: string }>()).results.map((f) => f.id)).toEqual(
                [id(4)],
            );
            const left = await db.prepare(`SELECT id FROM notes ORDER BY id`).all<{ id: string }>();
            expect(left.results.map((n) => n.id)).toEqual([id(12), id(13)]);
            // 正文也一起删了
            expect(await count('note_contents')).toBe(2);

            const page = await changes(t, before);
            expect(page.deleted.map((d) => `${d.type}:${d.id}`).sort()).toEqual(
                [`folder:${id(1)}`, `folder:${id(2)}`, `folder:${id(3)}`, `note:${id(10)}`, `note:${id(11)}`].sort(),
            );
        });

        it('内容很多时分批进行：一次请求做不完，再发同一个变更继续', async () => {
            await apply(t, folderPut(1));
            const total = SYNC.purgeBatchesPerRequest * SYNC.purgeBatchSize + 50;
            // 直接往库里放一批笔记，比逐条走接口快得多
            await db
                .prepare(
                    `INSERT INTO notes (id, scope, folder_id, title, excerpt, format, pinned, schema_version,
                                        content_version, content_size, created_at, updated_at, change_seq)
                     WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < ?2)
                     SELECT printf('00000000-0000-7000-9000-%012x', i), 'normal', ?1, 't', '', 'markdown', 0, 0, 1, 0, 0, 0, 0
                     FROM n`,
                )
                .bind(id(1), total)
                .run();
            expect(await count('notes')).toBe(total);

            const purge = { type: 'folder.purge', id: id(1), mutation_id: mid() };
            const first = await apply(t, purge);
            expect(first).toMatchObject({ status: 'ok', has_more: true });
            expect(await count('notes')).toBe(50);
            // 文件夹自己最后才删
            expect(await count('folders')).toBe(1);

            const second = await apply(t, purge);
            expect(second).toMatchObject({ status: 'ok', has_more: false });
            expect(await count('notes')).toBe(0);
            expect(await count('folders')).toBe(0);
            expect(await count('tombstones')).toBe(total + 1);

            // 一个序号最多涉及一批的行数
            const largest = await row<{ n: number }>(
                `SELECT COUNT(*) AS n FROM tombstones GROUP BY change_seq ORDER BY n DESC LIMIT 1`,
            );
            expect(largest!.n).toBeLessThanOrEqual(SYNC.maxRowsPerSeq);
        });

        it('已经物理删除的再删一次：按成功处理', async () => {
            await apply(t, folderPut(1));
            const first = await apply(t, { type: 'folder.purge', id: id(1) });
            const again = await apply(t, { type: 'folder.purge', id: id(1) });
            expect(again).toMatchObject({ status: 'ok', change_seq: first.change_seq });
        });

        it('从未存在过的文件夹返回 gone', async () => {
            expect((await apply(t, { type: 'folder.purge', id: id(1) })).status).toBe('gone');
        });

        it('用过的 id 不能复活', async () => {
            await apply(t, folderPut(1));
            await apply(t, { type: 'folder.purge', id: id(1) });
            expect((await apply(t, folderPut(1))).status).toBe('gone');
            expect(await count('folders')).toBe(0);
        });
    });
});

describe('笔记', () => {
    describe('新建', () => {
        it('Markdown 笔记：版本号从 1 开始，正文原样保存', async () => {
            const source = '# 标题\n\n*  列表用星号\n\n行尾有两个空格  \n';
            const result = await apply(t, noteCreate(1, { markdown: source, excerpt: '标题' }));
            expect(result).toMatchObject({ status: 'ok', change_seq: 1, content_version: 1 });
            expect(result.note).toMatchObject({
                id: id(1),
                folder_id: null,
                title: '笔记 1',
                excerpt: '标题',
                format: 'markdown',
                pinned: false,
                schema_version: 0,
                content_version: 1,
                content_size: new TextEncoder().encode(source).length,
                deleted_at: null,
            });
            const stored = await row<{ doc: string | null; markdown: string }>(
                `SELECT doc, markdown FROM note_contents WHERE note_id = ?1`,
                id(1),
            );
            expect(stored).toEqual({ doc: null, markdown: source });
        });

        it('富文本笔记：同时保存 JSON 和派生的 Markdown', async () => {
            const mutation = richCreate(1);
            const result = await apply(t, mutation);
            expect(result.note).toMatchObject({ format: 'rich', schema_version: 1 });
            const stored = await row<{ doc: string; markdown: string }>(`SELECT doc, markdown FROM note_contents`);
            expect(stored).toEqual({ doc: mutation.doc, markdown: '正文' });
        });

        it('可以直接建在文件夹里，并置顶', async () => {
            await apply(t, folderPut(1));
            const result = await apply(t, noteCreate(10, { folder_id: id(1), pinned: true }));
            expect(result.note).toMatchObject({ folder_id: id(1), pinned: true });
        });

        it('id 已存在时视为重试：不重复创建，返回现有的笔记', async () => {
            const first = await apply(t, noteCreate(1));
            const again = await apply(t, noteCreate(1, { title: '另一个标题' }));
            expect(again).toMatchObject({ status: 'ok', change_seq: first.change_seq, note: { title: '笔记 1' } });
            expect(await count('notes')).toBe(1);
            expect(await seqOf()).toBe(1);
        });

        it('同一个新建请求同时到达两次：只创建一篇，两次都成功', async () => {
            const mutation = { ...noteCreate(1), mutation_id: mid() };
            const [a, b] = await Promise.all([apply(t, mutation), apply(t, mutation)]);
            expect([a.status, b.status]).toEqual(['ok', 'ok']);
            expect(await count('notes')).toBe(1);
            expect(await count('note_contents')).toBe(1);
        });

        it('所在的文件夹已删除：改放到根下', async () => {
            await apply(t, folderPut(1));
            await apply(t, { type: 'folder.delete', id: id(1) });
            const result = await apply(t, noteCreate(10, { folder_id: id(1) }));
            expect(result).toMatchObject({ status: 'adjusted', note: { folder_id: null } });
        });

        it.each([
            ['Markdown 笔记带了 doc', noteCreate(1, { doc: '{}' })],
            ['Markdown 笔记的 schema 版本不是 0', noteCreate(1, { schema_version: 1 })],
            ['富文本笔记没有 doc', richCreate(1, { doc: null })],
            ['富文本笔记的 schema 版本是 0', richCreate(1, { schema_version: 0 })],
            ['不认识的类型', noteCreate(1, { format: 'html' })],
        ])('%s时被拒绝', async (_label, mutation) => {
            expect(await apply(t, mutation)).toMatchObject({ status: 'rejected', error: { code: 'invalid_request' } });
            expect(await count('notes')).toBe(0);
            expect(await seqOf()).toBe(0);
        });

        it.each(['format', 'markdown', 'schema_version'])('缺少 %s 时被拒绝', async (field) => {
            const mutation = noteCreate(1);
            delete mutation[field];
            expect(await apply(t, mutation)).toMatchObject({ status: 'rejected', error: { code: 'invalid_request' } });
        });
    });

    describe('大小上限', () => {
        // 上限按 UTF-8 字节计。汉字每个 3 字节
        const ofBytes = (bytes: number): string => 'a'.repeat(bytes);

        it('Markdown 源码：正好 768 KiB 可以，多一个字节不行', async () => {
            expect(
                (await apply(t, noteCreate(1, { markdown: ofBytes(CONTENT_LIMITS.markdownSourceBytes) }))).status,
            ).toBe('ok');
            expect(
                await apply(t, noteCreate(2, { markdown: ofBytes(CONTENT_LIMITS.markdownSourceBytes + 1) })),
            ).toMatchObject({
                status: 'rejected',
                error: { code: 'too_large', details: { max_bytes: 786_432 } },
            });
        });

        it('按字节而不是按字符计：26 万个汉字超过 768 KiB', async () => {
            const result = await apply(t, noteCreate(1, { markdown: '字'.repeat(262_145) }));
            expect(result).toMatchObject({ status: 'rejected', error: { code: 'too_large' } });
        });

        it('富文本的 JSON 上限 512 KiB，派生的 Markdown 上限 256 KiB', async () => {
            const doc = (bytes: number) =>
                JSON.stringify({ type: 'doc', text: '' }).replace('""', `"${ofBytes(bytes - 24)}"`);
            expect(new TextEncoder().encode(doc(CONTENT_LIMITS.richDocBytes)).length).toBe(CONTENT_LIMITS.richDocBytes);

            expect((await apply(t, richCreate(1, { doc: doc(CONTENT_LIMITS.richDocBytes) }))).status).toBe('ok');
            expect(await apply(t, richCreate(2, { doc: doc(CONTENT_LIMITS.richDocBytes + 1) }))).toMatchObject({
                status: 'rejected',
                error: { code: 'too_large', details: { max_bytes: 524_288 } },
            });
            expect(
                await apply(t, richCreate(3, { markdown: ofBytes(CONTENT_LIMITS.richMarkdownBytes + 1) })),
            ).toMatchObject({
                status: 'rejected',
                error: { code: 'too_large', details: { max_bytes: 262_144 } },
            });
        });

        it('标题最长 500 个字符，摘要最长 200 个字符', async () => {
            expect((await apply(t, noteCreate(1, { title: '题'.repeat(500), excerpt: '摘'.repeat(200) }))).status).toBe(
                'ok',
            );
            expect(await apply(t, noteCreate(2, { title: '题'.repeat(501) }))).toMatchObject({
                status: 'rejected',
                error: { code: 'too_large', details: { max_chars: 500 } },
            });
            expect(await apply(t, noteCreate(3, { excerpt: '摘'.repeat(201) }))).toMatchObject({
                status: 'rejected',
                error: { code: 'too_large', details: { max_chars: 200 } },
            });
        });

        it('整个请求体超过 1.5 MiB 时直接拒绝', async () => {
            const res = await pushRaw(t, [noteCreate(1, { markdown: ofBytes(1_600_000) })]);
            expect(res.status).toBe(413);
            expect(((await res.json()) as { error: { code: string } }).error.code).toBe('too_large');
        });
    });

    describe('元数据', () => {
        beforeEach(async () => {
            await push(t, folderPut(1), folderPut(2), noteCreate(10, { folder_id: id(1) }));
        });

        it('只改出现的字段：改标题、移动、置顶互不覆盖', async () => {
            const titled = await apply(t, { type: 'note.put_meta', id: id(10), title: '新标题' });
            expect(titled.note).toMatchObject({ title: '新标题', folder_id: id(1), pinned: false });
            const moved = await apply(t, { type: 'note.put_meta', id: id(10), folder_id: id(2) });
            expect(moved.note).toMatchObject({ title: '新标题', folder_id: id(2), pinned: false });
            const pinned = await apply(t, { type: 'note.put_meta', id: id(10), pinned: true });
            expect(pinned.note).toMatchObject({ title: '新标题', folder_id: id(2), pinned: true });
        });

        it('移动和置顶不改变编辑时间和正文版本', async () => {
            const before = await row<{ updated_at: number; content_version: number }>(
                `SELECT updated_at, content_version FROM notes WHERE id = ?1`,
                id(10),
            );
            t.clock.advance(3_600_000);
            await apply(t, { type: 'note.put_meta', id: id(10), folder_id: id(2), pinned: true });
            const after = await row(`SELECT updated_at, content_version FROM notes WHERE id = ?1`, id(10));
            expect(after).toEqual(before);
        });

        it('移到根下', async () => {
            const result = await apply(t, { type: 'note.put_meta', id: id(10), folder_id: null });
            expect(result).toMatchObject({ status: 'ok', note: { folder_id: null } });
        });

        it('移到已删除的文件夹：改放到根下', async () => {
            await apply(t, { type: 'folder.delete', id: id(2) });
            const result = await apply(t, { type: 'note.put_meta', id: id(10), folder_id: id(2) });
            expect(result).toMatchObject({ status: 'adjusted', note: { folder_id: null } });
        });

        it('没有任何变化的更新不写数据库', async () => {
            const before = await seqOf();
            await apply(t, { type: 'note.put_meta', id: id(10), title: '笔记 10', pinned: false });
            expect(await seqOf()).toBe(before);
        });

        it('不存在的笔记返回 gone', async () => {
            expect((await apply(t, { type: 'note.put_meta', id: id(99), title: 'x' })).status).toBe('gone');
        });
    });

    describe('保存正文', () => {
        beforeEach(async () => {
            await apply(t, noteCreate(1));
        });

        it('基准版本正确：版本号加 1，正文、大小、摘要、编辑时间一起更新', async () => {
            t.clock.advance(5_000);
            const result = await apply(t, contentPut(1, 1, '第二版的内容'));
            expect(result).toMatchObject({ status: 'ok', change_seq: 2, content_version: 2 });
            const meta = await row(
                `SELECT content_version, content_size, excerpt, updated_at FROM notes WHERE id = ?1`,
                id(1),
            );
            expect(meta).toEqual({
                content_version: 2,
                content_size: new TextEncoder().encode('第二版的内容').length,
                excerpt: '第二版的内容',
                updated_at: t.clock.now(),
            });
            expect((await row<{ markdown: string }>(`SELECT markdown FROM note_contents`))?.markdown).toBe(
                '第二版的内容',
            );
        });

        it('基准版本过期：返回 conflict 和服务端当前的元数据，什么都不写', async () => {
            await apply(t, contentPut(1, 1, '设备 A 的内容'));
            const before = await seqOf();
            const result = await apply(t, contentPut(1, 1, '设备 B 的内容'));
            expect(result).toMatchObject({ status: 'conflict', content_version: 2, note: { content_version: 2 } });
            expect((await row<{ markdown: string }>(`SELECT markdown FROM note_contents`))?.markdown).toBe(
                '设备 A 的内容',
            );
            // 整批回滚：序号没有被占用
            expect(await seqOf()).toBe(before);
        });

        it('两次保存同时到达：一个成功，一个冲突，内容是成功的那一份', async () => {
            const [a, b] = await Promise.all([apply(t, contentPut(1, 1, '甲')), apply(t, contentPut(1, 1, '乙'))]);
            expect([a.status, b.status].sort()).toEqual(['conflict', 'ok']);
            const winner = a.status === 'ok' ? '甲' : '乙';
            expect((await row<{ markdown: string }>(`SELECT markdown FROM note_contents`))?.markdown).toBe(winner);
            expect((await row<{ content_version: number }>(`SELECT content_version FROM notes`))?.content_version).toBe(
                2,
            );
        });

        it('幂等：保存成功但响应丢了，带着同一个变更 id 重试时不算冲突', async () => {
            const mutation = { ...contentPut(1, 1, '新的内容'), mutation_id: mid() };
            const first = await apply(t, mutation);
            // 客户端没收到响应，原样重发。此时基准版本已经过期
            const retry = await apply(t, mutation);
            expect(retry).toMatchObject({ status: 'ok', change_seq: first.change_seq, content_version: 2 });
            expect(await seqOf()).toBe(2);
            expect((await row<{ content_version: number }>(`SELECT content_version FROM notes`))?.content_version).toBe(
                2,
            );
        });

        it('响应丢了、重发之前别处改了这篇的标题：正文和现在的一模一样，按已经存上处理，不算冲突、不再写（D44）', async () => {
            const mutation = { ...contentPut(1, 1, '新的内容'), mutation_id: mid() };
            await apply(t, mutation);
            await apply(t, { type: 'note.put_meta', id: id(1), title: '别处改的标题' });
            const before = await seqOf();
            const retry = await apply(t, mutation);
            expect(retry).toMatchObject({ status: 'ok', content_version: 2, note: { title: '别处改的标题' } });
            expect(await seqOf()).toBe(before);
            expect(await row(`SELECT title, content_version FROM notes WHERE id = ?1`, id(1))).toEqual({
                title: '别处改的标题',
                content_version: 2,
            });
        });

        it('重发之前别处又改了正文：处理过的变更里有它，按已经存上处理，返回当时的正文版本和现在的这一篇（D44）', async () => {
            const mutation = { ...contentPut(1, 1, '新的内容'), mutation_id: mid() };
            const first = await apply(t, mutation);
            await apply(t, contentPut(1, 2, '别处接着改的'));
            const before = await seqOf();
            // 正文版本是这次写入的 2：客户端据此知道手里的是第 2 版，别处存的第 3 版由拉取取回
            expect(await apply(t, mutation)).toMatchObject({
                status: 'ok',
                change_seq: first.change_seq,
                content_version: 2,
                note: { content_version: 3 },
            });
            expect(await seqOf()).toBe(before);
            expect((await row<{ markdown: string }>(`SELECT markdown FROM note_contents`))?.markdown).toBe(
                '别处接着改的',
            );
        });

        it('处理过的变更已经回收（超过 30 天）时：退回到比较正文，正文不一样照旧是冲突', async () => {
            const mutation = { ...contentPut(1, 1, '新的内容'), mutation_id: mid() };
            await apply(t, mutation);
            await apply(t, contentPut(1, 2, '别处接着改的'));
            await db.prepare(`DELETE FROM applied_mutations`).run();
            expect(await apply(t, mutation)).toMatchObject({ status: 'conflict', content_version: 3 });
        });

        it('富文本也一样：doc 和 Markdown 都和现在的一模一样才当作已经存上，doc 不一样照旧是冲突', async () => {
            await apply(t, richCreate(2));
            const doc = (text: string) =>
                JSON.stringify({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] });
            const rich = (text: string) => ({ format: 'rich', doc: doc(text), schema_version: 1 });
            const mutation = { ...contentPut(2, 1, '新的正文', rich('新的正文')), mutation_id: mid() };
            expect((await apply(t, mutation)).status).toBe('ok');
            await apply(t, { type: 'note.put_meta', id: id(2), title: '别处改的标题' });
            expect(await apply(t, mutation)).toMatchObject({ status: 'ok', content_version: 2 });
            // Markdown 一样、doc 不一样（比如多了一个加粗）：不是同一份
            const other = contentPut(2, 1, '新的正文', rich('新的正文 '));
            expect(await apply(t, other)).toMatchObject({ status: 'conflict', content_version: 2 });
        });

        it('另一个变更带着过期的基准版本、正文和现在的一模一样：也当作已经存上', async () => {
            await apply(t, contentPut(1, 1, '同样的内容'));
            const before = await seqOf();
            expect(await apply(t, contentPut(1, 1, '同样的内容'))).toMatchObject({ status: 'ok', content_version: 2 });
            expect(await seqOf()).toBe(before);
        });

        it('类型转换就是一次带着新类型的正文保存，笔记 id 不变', async () => {
            const doc = JSON.stringify({ type: 'doc', content: [] });
            const result = await apply(t, {
                type: 'note.put_content',
                id: id(1),
                base_content_version: 1,
                format: 'rich',
                doc,
                markdown: '',
                excerpt: '',
                schema_version: 1,
            });
            expect(result.status).toBe('ok');
            expect(await row(`SELECT format, schema_version FROM notes WHERE id = ?1`, id(1))).toEqual({
                format: 'rich',
                schema_version: 1,
            });
            expect(await row(`SELECT doc, markdown FROM note_contents`)).toEqual({ doc, markdown: '' });
        });

        it('提交的字段与类型不符时被拒绝，不占用序号', async () => {
            const result = await apply(t, contentPut(1, 1, 'x', { doc: '{}' }));
            expect(result).toMatchObject({ status: 'rejected', error: { code: 'invalid_request' } });
            expect(await seqOf()).toBe(1);
        });

        it('缺少基准版本时被拒绝', async () => {
            const mutation = contentPut(1, 1, 'x');
            delete mutation.base_content_version;
            expect(await apply(t, mutation)).toMatchObject({ status: 'rejected', error: { code: 'invalid_request' } });
        });
    });

    describe('回收站与物理删除', () => {
        beforeEach(async () => {
            await push(t, folderPut(1), noteCreate(10, { folder_id: id(1) }));
        });

        it('删除后进回收站，恢复后回来', async () => {
            const removed = await apply(t, { type: 'note.delete', id: id(10) });
            expect(removed.note!.deleted_at).toBe(t.clock.now());
            const restored = await apply(t, { type: 'note.restore', id: id(10) });
            expect(restored).toMatchObject({ status: 'ok', note: { deleted_at: null, folder_id: id(1) } });
        });

        it('恢复时原来的文件夹已不可用：恢复到根下', async () => {
            await apply(t, { type: 'note.delete', id: id(10) });
            await apply(t, { type: 'folder.delete', id: id(1) });
            const result = await apply(t, { type: 'note.restore', id: id(10) });
            expect(result).toMatchObject({ status: 'adjusted', note: { deleted_at: null, folder_id: null } });
        });

        it('笔记自己没删、但所在的文件夹删了：恢复就是把它拿出来放到根下', async () => {
            await apply(t, { type: 'folder.delete', id: id(1) });
            const result = await apply(t, { type: 'note.restore', id: id(10) });
            expect(result).toMatchObject({ status: 'adjusted', note: { deleted_at: null, folder_id: null } });
        });

        it('物理删除：元数据和正文都没了，留下墓碑', async () => {
            const before = await seqOf();
            const result = await apply(t, { type: 'note.purge', id: id(10) });
            expect(result).toMatchObject({ status: 'ok', change_seq: before + 1 });
            expect(await count('notes')).toBe(0);
            expect(await count('note_contents')).toBe(0);
            // 墓碑里只有 id、序号和删除时间，没有标题等任何内容
            expect(await row(`SELECT * FROM tombstones`)).toEqual({
                scope: 'normal',
                entity_type: 'note',
                id: id(10),
                change_seq: before + 1,
                created_at: t.clock.now(),
            });
        });

        it('重复的物理删除按成功处理；从未存在过的返回 gone', async () => {
            const first = await apply(t, { type: 'note.purge', id: id(10) });
            expect(await apply(t, { type: 'note.purge', id: id(10) })).toMatchObject({
                status: 'ok',
                change_seq: first.change_seq,
            });
            expect((await apply(t, { type: 'note.purge', id: id(99) })).status).toBe('gone');
        });

        it('用过的 id 不能复活', async () => {
            await apply(t, { type: 'note.purge', id: id(10) });
            expect((await apply(t, noteCreate(10))).status).toBe('gone');
        });
    });
});

// docs/09-sync-protocol.md 第 7.1 节的冲突矩阵，逐行对应
describe('冲突矩阵', () => {
    beforeEach(async () => {
        await push(t, folderPut(1), folderPut(2), noteCreate(10, { folder_id: id(1) }));
    });

    it('改正文 × 改同一篇的正文：先到的生效，后到的收到 conflict', async () => {
        expect((await apply(t, contentPut(10, 1, '甲'))).status).toBe('ok');
        expect((await apply(t, contentPut(10, 1, '乙'))).status).toBe('conflict');
    });

    it('改正文 × 改标题、移动、置顶：都生效，不算冲突', async () => {
        await apply(t, { type: 'note.put_meta', id: id(10), title: '新标题', folder_id: id(2), pinned: true });
        // 改正文的设备还不知道上面这些改动，基准版本仍然是 1
        const saved = await apply(t, contentPut(10, 1, '新正文'));
        expect(saved.status).toBe('ok');
        const meta = await row(`SELECT title, folder_id, pinned, content_version FROM notes WHERE id = ?1`, id(10));
        expect(meta).toEqual({ title: '新标题', folder_id: id(2), pinned: 1, content_version: 2 });
    });

    it('改标题 × 改标题：后到的生效', async () => {
        await apply(t, { type: 'note.put_meta', id: id(10), title: '甲' });
        await apply(t, { type: 'note.put_meta', id: id(10), title: '乙' });
        expect((await row<{ title: string }>(`SELECT title FROM notes WHERE id = ?1`, id(10)))?.title).toBe('乙');
    });

    it('改正文 × 删除（进回收站）：都生效，笔记留在回收站里，内容是最新的', async () => {
        await apply(t, { type: 'note.delete', id: id(10) });
        const saved = await apply(t, contentPut(10, 1, '删除之后才到的修改'));
        expect(saved.status).toBe('ok');
        const meta = await row<{ deleted_at: number | null; content_version: number }>(
            `SELECT deleted_at, content_version FROM notes WHERE id = ?1`,
            id(10),
        );
        expect(meta!.deleted_at).not.toBeNull();
        expect(meta!.content_version).toBe(2);
        expect((await row<{ markdown: string }>(`SELECT markdown FROM note_contents`))?.markdown).toBe(
            '删除之后才到的修改',
        );
    });

    it('改正文 × 物理删除：改正文的一方收到 gone', async () => {
        await apply(t, { type: 'note.purge', id: id(10) });
        expect((await apply(t, contentPut(10, 1, '晚到的修改'))).status).toBe('gone');
    });

    it('在文件夹 X 里新建或移入条目 × 删除文件夹 X：条目被改放到根下，返回 adjusted', async () => {
        await apply(t, { type: 'folder.delete', id: id(2) });
        expect(await apply(t, noteCreate(11, { folder_id: id(2) }))).toMatchObject({
            status: 'adjusted',
            note: { folder_id: null },
        });
        expect(await apply(t, { type: 'note.put_meta', id: id(10), folder_id: id(2) })).toMatchObject({
            status: 'adjusted',
            note: { folder_id: null },
        });
        expect(await apply(t, folderPut(3, { parent_id: id(2) }))).toMatchObject({
            status: 'adjusted',
            folder: { parent_id: null },
        });
    });

    it('把 X 移到 Y 下 × 把 Y 移到 X 下：先到的生效，后到的会成环，被 rejected', async () => {
        expect((await apply(t, { type: 'folder.put', id: id(1), parent_id: id(2) })).status).toBe('ok');
        expect((await apply(t, { type: 'folder.put', id: id(2), parent_id: id(1) })).status).toBe('rejected');
    });

    it('新建文件夹「工作」× 新建文件夹「工作」：两个都保留', async () => {
        const results = await push(t, folderPut(5, { name: '工作' }), folderPut(6, { name: '工作' }));
        expect(results.map((r) => r.status)).toEqual(['ok', 'ok']);
    });

    it('恢复笔记 × 物理删除同一篇：物理删除生效', async () => {
        await apply(t, { type: 'note.delete', id: id(10) });
        await apply(t, { type: 'note.purge', id: id(10) });
        expect((await apply(t, { type: 'note.restore', id: id(10) })).status).toBe('gone');
        expect(await count('notes')).toBe(0);
    });
});

describe('重发：推送的响应丢了，重发之前别处又改过（处理过的变更，D44）', () => {
    beforeEach(async () => {
        await push(t, folderPut(1), folderPut(2), noteCreate(10, { folder_id: id(1) }));
    });

    const title = async (n: number) =>
        (await row<{ title: string }>(`SELECT title FROM notes WHERE id = ?1`, id(n)))?.title;

    it('改标题：重发不再写，别处后改的标题留着；返回当时的序号和现在的这一篇', async () => {
        const mutation = { type: 'note.put_meta', id: id(10), title: '手机改的', mutation_id: mid() };
        const first = await apply(t, mutation);
        await apply(t, { type: 'note.put_meta', id: id(10), title: '别处后改的' });
        const before = await seqOf();
        expect(await apply(t, mutation)).toMatchObject({
            status: 'ok',
            change_seq: first.change_seq,
            note: { title: '别处后改的' },
        });
        expect(await seqOf()).toBe(before);
        expect(await title(10)).toBe('别处后改的');
    });

    it('置顶、移动：别处后来的修改不被盖回去', async () => {
        const mutation = { type: 'note.put_meta', id: id(10), pinned: true, folder_id: id(2), mutation_id: mid() };
        await apply(t, mutation);
        await apply(t, { type: 'note.put_meta', id: id(10), pinned: false, folder_id: id(1) });
        await apply(t, mutation);
        expect(await row(`SELECT pinned, folder_id FROM notes WHERE id = ?1`, id(10))).toEqual({
            pinned: 0,
            folder_id: id(1),
        });
    });

    it('文件夹改名、移动：别处后来的修改不被盖回去', async () => {
        const mutation = { type: 'folder.put', id: id(2), name: '手机改的名字', parent_id: id(1), mutation_id: mid() };
        await apply(t, mutation);
        await apply(t, { type: 'folder.put', id: id(2), name: '别处后改的名字', parent_id: null });
        expect(await apply(t, mutation)).toMatchObject({ status: 'ok', folder: { name: '别处后改的名字' } });
        expect(await row(`SELECT name, parent_id FROM folders WHERE id = ?1`, id(2))).toEqual({
            name: '别处后改的名字',
            parent_id: null,
        });
    });

    it('新建文件夹：重发之前别处改了名，重发不会把名字和位置改回新建时的', async () => {
        const mutation = { ...folderPut(3, { name: '新建的', parent_id: id(1) }), mutation_id: mid() };
        await apply(t, mutation);
        await apply(t, { type: 'folder.put', id: id(3), name: '别处改的', parent_id: null });
        expect(await apply(t, mutation)).toMatchObject({ status: 'ok', folder: { name: '别处改的', parent_id: null } });
    });

    it('删除（进回收站）：重发之前别处恢复了，重发不会再删一次', async () => {
        const mutation = { type: 'note.delete', id: id(10), mutation_id: mid() };
        await apply(t, mutation);
        await apply(t, { type: 'note.restore', id: id(10) });
        expect(await apply(t, mutation)).toMatchObject({ status: 'ok', note: { deleted_at: null } });
        const folder = { type: 'folder.delete', id: id(2), mutation_id: mid() };
        await apply(t, folder);
        await apply(t, { type: 'folder.restore', id: id(2) });
        expect(await apply(t, folder)).toMatchObject({ status: 'ok', folder: { deleted_at: null } });
    });

    it('恢复：重发之前别处又删了，重发不会再恢复', async () => {
        await apply(t, { type: 'note.delete', id: id(10) });
        const mutation = { type: 'note.restore', id: id(10), mutation_id: mid() };
        await apply(t, mutation);
        await apply(t, { type: 'note.delete', id: id(10) });
        await apply(t, mutation);
        expect(
            (await row<{ deleted_at: number | null }>(`SELECT deleted_at FROM notes WHERE id = ?1`, id(10)))
                ?.deleted_at,
        ).not.toBeNull();
    });

    it('当时是 adjusted（目标文件夹已删除，改放到根下）：重发时照样返回 adjusted', async () => {
        await apply(t, { type: 'folder.delete', id: id(2) });
        const mutation = { type: 'note.put_meta', id: id(10), folder_id: id(2), mutation_id: mid() };
        expect((await apply(t, mutation)).status).toBe('adjusted');
        await apply(t, { type: 'note.put_meta', id: id(10), title: '别处改的' });
        expect(await apply(t, mutation)).toMatchObject({
            status: 'adjusted',
            note: { folder_id: null, title: '别处改的' },
        });
    });

    it('同一个变更同时到了两次：只写一次，两次都是 ok', async () => {
        const mutation = { type: 'note.put_meta', id: id(10), title: '同时到的', mutation_id: mid() };
        const before = await seqOf();
        const [a, b] = await Promise.all([apply(t, mutation), apply(t, mutation)]);
        expect([a.status, b.status]).toEqual(['ok', 'ok']);
        expect(await seqOf()).toBe(before + 1);
        const content = { ...contentPut(10, 1, '同时到的正文'), mutation_id: mid() };
        const [c, d] = await Promise.all([apply(t, content), apply(t, content)]);
        expect([c.status, d.status]).toEqual(['ok', 'ok']);
        expect([c.content_version, d.content_version]).toEqual([2, 2]);
    });

    it('编号相同、条目不同（有毛病的客户端）：不当成重发', async () => {
        const reused = mid();
        await apply(t, { type: 'note.put_meta', id: id(10), title: '第一次', mutation_id: reused });
        const other = await apply(t, { type: 'folder.put', id: id(2), name: '借用编号', mutation_id: reused });
        expect(other.status).not.toBe('ok');
        expect((await row<{ name: string }>(`SELECT name FROM folders WHERE id = ?1`, id(2)))?.name).toBe('文件夹 2');
    });

    it('只记真的写了的：什么都没变的变更不记，不多算写入', async () => {
        const before = await count('applied_mutations');
        await apply(t, { type: 'note.put_meta', id: id(10), folder_id: id(1) });
        expect(await count('applied_mutations')).toBe(before);
        await apply(t, { type: 'note.put_meta', id: id(10), title: '真的改了' });
        expect(await count('applied_mutations')).toBe(before + 1);
    });

    it('记下变更编号、范围、条目和当时的状态（私密笔记本的在 vault.test.ts）', async () => {
        const mutation = { type: 'note.put_meta', id: id(10), title: '记下', mutation_id: mid() };
        await apply(t, mutation);
        expect(
            await row(
                `SELECT scope, entity_type, entity_id, status FROM applied_mutations WHERE mutation_id = ?1`,
                mutation.mutation_id,
            ),
        ).toEqual({ scope: 'normal', entity_type: 'note', entity_id: id(10), status: 'ok' });
    });
});

describe('一次推送多个变更', () => {
    it('逐个执行，一个失败不影响其它，结果的顺序与请求一致', async () => {
        const mutations = [
            { ...folderPut(1), mutation_id: mid() },
            { ...noteCreate(10, { folder_id: id(1) }), mutation_id: mid() },
            // 这一个不合法
            { ...noteCreate(11, { format: 'html' }), mutation_id: mid() },
            { ...contentPut(10, 1, '改过的正文'), mutation_id: mid() },
            { type: 'note.delete', id: id(99), mutation_id: mid() },
        ];
        const results = await push(t, ...mutations);
        expect(results.map((r) => r.mutation_id)).toEqual(mutations.map((m) => m.mutation_id));
        expect(results.map((r) => r.status)).toEqual(['ok', 'ok', 'rejected', 'ok', 'gone']);
        // 每个生效的变更各占一个序号
        expect(results.map((r) => r.change_seq)).toEqual([1, 2, null, 3, null]);
        expect(await seqOf()).toBe(3);
    });

    it('最多 10 个', async () => {
        const many = Array.from({ length: 11 }, (_, i) => folderPut(i + 1));
        expect((await pushRaw(t, many)).status).toBe(400);
        expect((await pushRaw(t, many.slice(0, 10))).status).toBe(200);
    });

    it.each([
        ['id 不是 UUID', { type: 'folder.put', id: 'not-a-uuid', name: 'x', sort_key: 'a' }],
        ['不认识的变更类型', { type: 'folder.rename', id: id(1) }],
        ['变更 id 里有不允许的字符', { ...folderPut(1), mutation_id: '有 空格' }],
    ])('%s时整个请求被拒绝', async (_label, mutation) => {
        expect((await pushRaw(t, [mutation])).status).toBe(400);
        expect(await count('folders')).toBe(0);
    });

    it('未登录不能推送', async () => {
        const res = await t.post('/api/v1/sync/push', {
            scope: 'normal',
            mutations: [{ ...folderPut(1), mutation_id: mid() }],
        });
        expect(res.status).toBe(401);
    });

    it('私密流在没有解锁时不能推送：返回「未解锁」', async () => {
        const res = await pushRaw(t, [folderPut(1)], 'vault');
        expect(res.status).toBe(423);
        expect(((await res.json()) as { error: { code: string } }).error.code).toBe('vault_locked');
    });
});

describe('数据库容量上限', () => {
    /** 让服务端以为数据库已经这么大了。 */
    const pretendDatabaseSize = (bytes: number) => {
        t.runtime.usage.databaseBytes = bytes;
    };
    const FULL = 490_000_000;

    it('满了之后拒绝新建', async () => {
        pretendDatabaseSize(FULL);
        expect(await apply(t, noteCreate(1))).toMatchObject({ status: 'rejected', error: { code: 'database_full' } });
        pretendDatabaseSize(FULL);
        expect(await apply(t, folderPut(1))).toMatchObject({ status: 'rejected', error: { code: 'database_full' } });
    });

    it('满了之后拒绝让正文变大的保存，缩小的可以', async () => {
        await apply(t, noteCreate(1, { markdown: '原来的内容有这么长' }));
        pretendDatabaseSize(FULL);
        expect(await apply(t, contentPut(1, 1, '比原来的内容更长更长更长更长更长'))).toMatchObject({
            status: 'rejected',
            error: { code: 'database_full' },
        });
        pretendDatabaseSize(FULL);
        expect((await apply(t, contentPut(1, 1, '短'))).status).toBe('ok');
    });

    it('满了之后删除、恢复、改标题、物理删除都不受影响', async () => {
        await apply(t, noteCreate(1));
        for (const mutation of [
            { type: 'note.put_meta', id: id(1), title: '新标题' },
            { type: 'note.delete', id: id(1) },
            { type: 'note.restore', id: id(1) },
            { type: 'note.purge', id: id(1) },
        ]) {
            pretendDatabaseSize(FULL);
            expect((await apply(t, mutation)).status, mutation.type).toBe('ok');
        }
    });

    it('没到上限时不受影响', async () => {
        pretendDatabaseSize(100_000_000);
        expect((await apply(t, noteCreate(1))).status).toBe('ok');
    });
});

describe('写保护', () => {
    it('写保护期间不能推送，拉取照常', async () => {
        await apply(t, folderPut(1));
        const day = new Date(t.clock.now()).toISOString().slice(0, 10);
        await db
            .prepare(
                `INSERT INTO usage_daily (day, rows_written) VALUES (?1, 80000) ON CONFLICT (day) DO UPDATE SET rows_written = 80000`,
            )
            .bind(day)
            .run();
        const res = await pushRaw(t, [folderPut(2)]);
        expect(res.status).toBe(503);
        expect(((await res.json()) as { error: { code: string } }).error.code).toBe('write_protected');
        expect((await get(t, '/api/v1/sync/changes?scope=normal&cursor=0')).status).toBe(200);
        expect((await get(t, '/api/v1/sync/head')).status).toBe(200);
    });
});
