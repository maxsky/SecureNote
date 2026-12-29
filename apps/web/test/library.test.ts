// 文件夹树和笔记列表的纯逻辑：排序键、主键、树的组织与拖放、本地的列表与搜索、笔记元数据的同步。
import { readFileSync } from 'node:fs';
import type { Folder, Note, SyncChanges } from '@securenote/api-contract';
import { describe, expect, it, vi } from 'vitest';
import {
    buildTree,
    childrenOf,
    flattenTree,
    MAX_FOLDER_DEPTH,
    moveTargets,
    pathOf,
    planDrop,
    planMoveInto,
    planReorder,
    sortKeyAtEnd,
    subtreeHeight,
} from '../app/features/folders/core/folder-tree';
import type { MetaCache, MetaCacheState } from '../app/features/notes/core/meta-cache';
import { compareNotes, listNotes, mergeSearchResults, searchLocal } from '../app/features/notes/core/note-list';
import { NoteSync } from '../app/features/notes/core/note-sync';
import { ApiError } from '../app/features/shell/core/api';
import { newMutationId, uuidv7 } from '../app/utils/helper/id';
import { compareBySortKey, keyBetween } from '../app/utils/helper/sort-key';
import { formatDateTime, formatListTime, setTimeDisplay } from '../app/utils/helper/time';

const folder = (id: string, parent: string | null = null, sortKey = 'V'): Folder => ({
    id,
    parent_id: parent,
    name: `文件夹 ${id}`,
    sort_key: sortKey,
    created_at: 0,
    updated_at: 0,
    deleted_at: null,
    change_seq: 1,
});

const note = (id: string, fields: Partial<Note> = {}): Note => ({
    id,
    folder_id: null,
    title: id,
    excerpt: '',
    format: 'markdown',
    pinned: false,
    schema_version: 0,
    content_version: 1,
    content_size: 0,
    created_at: 0,
    updated_at: 1000,
    deleted_at: null,
    change_seq: 1,
    ...fields,
});

describe('排序键', () => {
    it('第一个键是计数器的起点', () => {
        expect(keyBetween(null, null)).toBe('a1');
    });

    it('生成的键严格介于两者之间，而且不以 0 结尾', () => {
        const cases: [string | null, string | null][] = [
            [null, 'a1'],
            ['a1', null],
            ['a1', 'a2'],
            ['a1', 'a1V'],
            ['a1V', 'a2'],
            ['az', 'b11'],
            ['a', 'a1'],
            ['V', null],
            ['V', 'W'],
            ['Vz', 'W'],
            [null, '1'],
            ['zz', null],
            ['bzz', null],
        ];
        for (const [a, b] of cases) {
            const key = keyBetween(a, b);
            if (a !== null) expect(key > a, `${key} > ${a}`).toBe(true);
            if (b !== null) expect(key < b, `${key} < ${b}`).toBe(true);
            // 以 0 结尾的键前面插不进东西
            expect(key.endsWith('0'), key).toBe(false);
        }
    });

    it('连续在末尾追加 5000 次：顺序始终正确，键只有几个字符', () => {
        const keys: string[] = [];
        let last: string | null = null;
        for (let i = 0; i < 5000; i++) {
            last = keyBetween(last, null);
            keys.push(last);
        }
        // 这里的 sort() 就是按字符编码比较，与服务端的排序方式相同
        expect([...keys].sort()).toEqual(keys);
        expect(new Set(keys).size).toBe(5000);
        expect(Math.max(...keys.map((key) => key.length))).toBeLessThanOrEqual(4);
    });

    it('一位的计数器用完后进到两位：az 之后是 b11', () => {
        expect(keyBetween('az', null)).toBe('b11');
        expect(keyBetween('b1z', null)).toBe('b21');
        expect(keyBetween('bzz', null)).toBe('c111');
    });

    it('在插入得到的键之后追加，回到计数器上，不会越来越长', () => {
        // a1V 是插在 a1 和 a2 之间得到的
        expect(keyBetween('a1V', null)).toBe('a2');
        // 排在计数器范围之前的键之后追加，从计数器的第一个开始
        expect(keyBetween('V', null)).toBe('a1');
    });

    it('反复在同一个位置插入 200 次，顺序始终正确，长度不超过服务端的上限', () => {
        let low = keyBetween(null, null);
        const high = keyBetween(low, null);
        for (let i = 0; i < 200; i++) {
            const mid = keyBetween(low, high);
            expect(mid > low && mid < high).toBe(true);
            low = mid;
        }
        expect(low.length).toBeLessThanOrEqual(64);
    });

    it('反复插到最前面 100 次，顺序始终正确', () => {
        let first = keyBetween(null, null);
        for (let i = 0; i < 100; i++) {
            const before = keyBetween(null, first);
            expect(before < first).toBe(true);
            expect(before.endsWith('0')).toBe(false);
            first = before;
        }
        expect(first.length).toBeLessThanOrEqual(64);
    });

    it('顺序不对时报错，而不是悄悄生成一个错的键', () => {
        expect(() => keyBetween('a2', 'a1')).toThrow();
        expect(() => keyBetween('a1', 'a1')).toThrow();
    });

    it('共用的测试向量（App 的 Dart 实现核对同一份）', () => {
        const vectors = JSON.parse(
            readFileSync(new URL('../../../packages/shared/vectors/sort-key.json', import.meta.url), 'utf8'),
        ) as {
            between: { a: string | null; b: string | null; key: string }[];
            invalid: { a: string; b: string }[];
            order: { items: { id: string; sort_key: string }[]; sorted_ids: string[] }[];
        };
        expect(vectors.between.length).toBeGreaterThan(300);
        for (const { a, b, key } of vectors.between) expect(keyBetween(a, b), `${a} ~ ${b}`).toBe(key);
        for (const { a, b } of vectors.invalid) expect(() => keyBetween(a, b)).toThrow();
        for (const { items, sorted_ids } of vectors.order) {
            expect([...items].sort(compareBySortKey).map((item) => item.id)).toEqual(sorted_ids);
        }
    });

    it('按字符编码比较，不按语言习惯：大写字母排在小写字母前面', () => {
        const items = [
            { id: '1', sort_key: 'a' },
            { id: '2', sort_key: 'B' },
            { id: '3', sort_key: '9' },
        ];
        expect(items.sort(compareBySortKey).map((item) => item.sort_key)).toEqual(['9', 'B', 'a']);
    });

    it('键相同时用 id 分出先后', () => {
        const items = [
            { id: 'b', sort_key: 'V' },
            { id: 'a', sort_key: 'V' },
        ];
        expect(items.sort(compareBySortKey).map((item) => item.id)).toEqual(['a', 'b']);
    });
});

describe('主键', () => {
    it('是小写的 UUID，版本号是 7', () => {
        const id = uuidv7();
        expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    });

    it('前 48 位是生成时的毫秒时间戳，所以后生成的排在后面', () => {
        const time = Date.UTC(2026, 10, 26, 12, 0, 0);
        const id = uuidv7(time);
        expect(parseInt(id.replace(/-/g, '').slice(0, 12), 16)).toBe(time);
        expect(uuidv7(time + 1) > id).toBe(true);
    });

    it('同一毫秒里生成的也不重复', () => {
        const ids = new Set(Array.from({ length: 1000 }, () => uuidv7(1_800_000_000_000)));
        expect(ids.size).toBe(1000);
    });

    it('变更 id 符合服务端要求的格式', () => {
        expect(newMutationId()).toMatch(/^[A-Za-z0-9_-]{8,64}$/);
    });
});

describe('文件夹树', () => {
    const folders = [
        folder('a', null, 'b'),
        folder('b', null, 'a'),
        folder('a1', 'a', 'V'),
        folder('a2', 'a', 'G'),
        folder('a1x', 'a1', 'V'),
    ];

    it('按上级组织成树，同级按排序键排列', () => {
        expect(buildTree(folders)).toEqual([
            { key: 'b', label: '文件夹 b' },
            {
                key: 'a',
                label: '文件夹 a',
                children: [
                    { key: 'a2', label: '文件夹 a2' },
                    { key: 'a1', label: '文件夹 a1', children: [{ key: 'a1x', label: '文件夹 a1x' }] },
                ],
            },
        ]);
    });

    it('上级不在列表里的文件夹放在根下，不让它消失', () => {
        expect(buildTree([folder('orphan', 'missing')]).map((node) => node.key)).toEqual(['orphan']);
    });

    it('路径、子树高度、同级列表', () => {
        expect(pathOf(folders, 'a1x').map((item) => item.id)).toEqual(['a', 'a1', 'a1x']);
        expect(pathOf(folders, 'nope')).toEqual([]);
        expect(subtreeHeight(folders, 'a')).toBe(3);
        expect(subtreeHeight(folders, 'b')).toBe(1);
        expect(childrenOf(folders, 'a').map((item) => item.id)).toEqual(['a2', 'a1']);
    });

    it('新建的排在同级的最后', () => {
        expect(sortKeyAtEnd(folders, 'a') > 'V').toBe(true);
        expect(sortKeyAtEnd(folders, 'b')).toBe('a1');
    });

    describe('拖放', () => {
        it('放到另一个文件夹里面：成为它的最后一个子文件夹', () => {
            const plan = planDrop(folders, 'b', 'a', 'inside');
            expect(plan).toMatchObject({ ok: true, parentId: 'a' });
            expect(plan.ok && plan.sortKey > 'V').toBe(true);
        });

        it('放到某个文件夹的前面或后面：与它同级，排序键介于相邻的两个之间', () => {
            const before = planDrop(folders, 'b', 'a1', 'before');
            expect(before).toMatchObject({ ok: true, parentId: 'a' });
            expect(before.ok && before.sortKey > 'G' && before.sortKey < 'V').toBe(true);
            const after = planDrop(folders, 'b', 'a1', 'after');
            expect(after.ok && after.sortKey > 'V').toBe(true);
            const first = planDrop(folders, 'b', 'a2', 'before');
            expect(first.ok && first.sortKey < 'G').toBe(true);
        });

        it('在同级里调整顺序：计算位置时不把被拖的那个算进去', () => {
            // a 下面是 a2(G)、a1(V)。把 a1 拖到 a2 前面
            const plan = planDrop(folders, 'a1', 'a2', 'before');
            expect(plan).toMatchObject({ ok: true, parentId: 'a' });
            expect(plan.ok && plan.sortKey < 'G').toBe(true);
        });

        it('不能拖到自己的后代下面', () => {
            expect(planDrop(folders, 'a', 'a1x', 'inside')).toEqual({ ok: false, reason: 'cycle' });
            expect(planDrop(folders, 'a', 'a1x', 'after')).toEqual({ ok: false, reason: 'cycle' });
        });

        it('拖过去之后超过 16 层时不允许', () => {
            const chain = Array.from({ length: MAX_FOLDER_DEPTH }, (_, i) =>
                folder(`c${i}`, i === 0 ? null : `c${i - 1}`),
            );
            const all = [...chain, folder('x')];
            expect(planDrop(all, 'x', `c${MAX_FOLDER_DEPTH - 1}`, 'inside')).toEqual({ ok: false, reason: 'too_deep' });
            expect(planDrop(all, 'x', `c${MAX_FOLDER_DEPTH - 2}`, 'inside')).toMatchObject({ ok: true });
        });

        it('相邻两个的排序键相同时（两台设备同时插入），放到这一级的最后', () => {
            const same = [folder('p', null, 'V'), folder('q', null, 'V'), folder('r', null, 'k')];
            const plan = planDrop(same, 'r', 'q', 'before');
            expect(plan.ok && plan.sortKey > 'V').toBe(true);
        });

        it('拖到自己身上或不存在的目标上什么都不做', () => {
            expect(planDrop(folders, 'a', 'a', 'inside')).toEqual({ ok: false, reason: 'unknown' });
            expect(planDrop(folders, 'a', 'nope', 'inside')).toEqual({ ok: false, reason: 'unknown' });
        });
    });

    describe('移到…（不能拖拽时）', () => {
        it('移到某个文件夹里：和拖进它里面一样，排在最后', () => {
            expect(planMoveInto(folders, 'b', 'a')).toEqual(planDrop(folders, 'b', 'a', 'inside'));
        });

        it('移到最外层：排在最外层的最后，不算它自己', () => {
            const plan = planMoveInto(folders, 'a1', null);
            expect(plan).toMatchObject({ ok: true, parentId: null });
            expect(plan.ok && plan.sortKey > 'b').toBe(true);
            expect(planMoveInto(folders, 'nope', null)).toEqual({ ok: false, reason: 'unknown' });
        });

        it('不能移到自己下面', () => {
            expect(planMoveInto(folders, 'a', 'a1x')).toEqual({ ok: false, reason: 'cycle' });
        });

        it('可选的位置：最外层加上按树的顺序列出的文件夹；它自己下面的不列，现在所在的那一层不能选', () => {
            const targets = moveTargets(folders, buildTree(folders), 'a1', '最外层');
            expect(targets.map((target) => [target.id, target.depth, target.disabled])).toEqual([
                [null, 0, false],
                ['b', 1, false],
                ['a', 1, true],
                ['a2', 2, false],
                ['a1', 2, true],
            ]);
            expect(targets[0]!.label).toBe('最外层');
            // 已经在最外层的文件夹：最外层不能选
            expect(moveTargets(folders, buildTree(folders), 'b', '最外层')[0]!.disabled).toBe(true);
        });

        it('移动笔记可以选的位置：最外层和全部文件夹按树的顺序平铺，每一项都能选', () => {
            const targets = flattenTree(buildTree(folders), '最外层');
            expect(targets.map((target) => [target.id, target.depth, target.disabled])).toEqual([
                [null, 0, false],
                ['b', 1, false],
                ['a', 1, false],
                ['a2', 2, false],
                ['a1', 2, false],
                ['a1x', 3, false],
            ]);
        });
    });
});

describe('笔记列表', () => {
    const alive = (id: string) => id === 'live';

    it('置顶的在前，再按编辑时间倒序，最后按 id', () => {
        const items = [
            note('c', { updated_at: 1 }),
            note('a', { updated_at: 5 }),
            note('b', { updated_at: 5 }),
            note('p', { updated_at: 0, pinned: true }),
        ];
        expect(items.sort(compareNotes).map((item) => item.id)).toEqual(['p', 'a', 'b', 'c']);
    });

    it('某个文件夹的列表只收这个文件夹里的，已经排好序', () => {
        const notes = [
            note('old', { folder_id: 'live', updated_at: 1 }),
            note('new', { folder_id: 'live', updated_at: 9 }),
            note('elsewhere', { folder_id: 'other' }),
            note('root'),
            note('trashed', { folder_id: 'live', deleted_at: 5 }),
        ];
        const listed = listNotes(notes, { kind: 'folder', folderId: 'live' }, alive);
        expect(listed.map((item) => item.id)).toEqual(['new', 'old']);
    });

    it('最外层只收没放进文件夹的，不混进文件夹里的', () => {
        const notes = [
            note('root', { updated_at: 3 }),
            note('in-live', { folder_id: 'live', updated_at: 9 }),
            note('trashed', { deleted_at: 5 }),
            note('pinned', { pinned: true, updated_at: 1 }),
        ];
        const listed = listNotes(notes, { kind: 'folder', folderId: null }, alive);
        expect(listed.map((item) => item.id)).toEqual(['pinned', 'root']);
    });

    it('「最新」收所有文件夹里的，按编辑时间、不看置顶；不收回收站里的，也不收所在文件夹已经不在树上的', () => {
        const notes = [
            note('root', { updated_at: 3 }),
            note('in-live', { folder_id: 'live', updated_at: 2 }),
            note('in-dead', { folder_id: 'dead' }),
            note('trashed', { deleted_at: 5 }),
            note('pinned', { pinned: true, updated_at: 1 }),
        ];
        expect(listNotes(notes, { kind: 'recent' }, alive).map((item) => item.id)).toEqual([
            'root',
            'in-live',
            'pinned',
        ]);
        // 笔记的排序偏好对它不起作用
        const byTitle = listNotes(notes, { kind: 'recent' }, alive, (a, b) => (a.id < b.id ? -1 : 1));
        expect(byTitle.map((item) => item.id)).toEqual(['root', 'in-live', 'pinned']);
    });

    describe('本地搜索', () => {
        const notes = [
            note('a', { title: '会议记录', updated_at: 1 }),
            note('b', { title: 'Shopping List', excerpt: '鸡蛋、牛奶', updated_at: 5 }),
            note('c', { title: '置顶的会议', pinned: true, updated_at: 3 }),
            note('d', { title: '会议（已删除）', deleted_at: 9 }),
            note('e', { title: '会议（文件夹已删除）', folder_id: 'dead' }),
        ];

        it('搜标题和摘要，最近编辑的在前，不看置顶；回收站里的搜不到', () => {
            expect(searchLocal(notes, '会议', alive).map((item) => item.id)).toEqual(['c', 'a']);
            expect(searchLocal(notes, '鸡蛋', alive).map((item) => item.id)).toEqual(['b']);
        });

        it('英文不区分大小写；关键词两头的空白不算；空的关键词什么都搜不到', () => {
            expect(searchLocal(notes, ' SHOPPING ', alive).map((item) => item.id)).toEqual(['b']);
            expect(searchLocal(notes, '   ', alive)).toEqual([]);
        });

        it('与服务端搜到的合在一起：同一篇只出现一次，以本地的元数据为准', () => {
            const local = searchLocal(notes, '会议', alive);
            const current = (id: string) => notes.find((item) => item.id === id);
            const merged = mergeSearchResults(
                local,
                // b 的正文里有这个词；a 标题和正文都有；服务端给的 b 是旧的元数据
                [note('b', { title: '旧标题', updated_at: 4 }), note('a', { updated_at: 1 })],
                current,
                alive,
            );
            expect(merged.map((item) => item.id)).toEqual(['b', 'c', 'a']);
            expect(merged[0]!.title).toBe('Shopping List');
        });

        it('服务端搜到的笔记本地已经没有，或者已经在回收站里：不出现', () => {
            const current = (id: string) => notes.find((item) => item.id === id);
            const merged = mergeSearchResults([], [note('gone'), note('d'), note('e')], current, alive);
            expect(merged).toEqual([]);
        });
    });
});

describe('笔记元数据的同步', () => {
    const page = (fields: Partial<SyncChanges>): SyncChanges => ({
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
        ...fields,
    });
    const offline = () => new ApiError('network_error', 0, '');

    /** 放在内存里的缓存，行为与 IndexedDB 的那个一致。 */
    function memoryCache(saved?: { state: MetaCacheState; notes: Note[] }) {
        const store = {
            state: saved?.state ?? null,
            notes: new Map((saved?.notes ?? []).map((item) => [item.id, item])),
        };
        const cache: MetaCache = {
            load: async () => ({ state: store.state, notes: [...store.notes.values()] }),
            apply: async (upserts, removals, state) => {
                for (const item of upserts) store.notes.set(item.id, item);
                for (const id of removals) store.notes.delete(id);
                store.state = state;
            },
            clear: async () => {
                store.state = null;
                store.notes.clear();
            },
        };
        return { cache, store };
    }

    type Step = SyncChanges | Error;

    function setup(options: { saved?: { state: MetaCacheState; notes: Note[] }; steps?: Step[]; heads?: number[] }) {
        const { cache, store } = memoryCache(options.saved);
        const steps = [...(options.steps ?? [])];
        const heads = [...(options.heads ?? [])];
        const syncChanges = vi.fn<(cursor: number) => Promise<SyncChanges>>(async () => {
            const step = steps.shift();
            if (!step) throw new Error('测试里没有准备这一次拉取');
            if (step instanceof Error) throw step;
            return step;
        });
        const syncHead = vi.fn(async () => ({ epoch: 1, normal: heads.shift() ?? 0, vault: null }));
        const target = {
            instanceId: () => 'instance-1' as string | null,
            replaceNotes: vi.fn<(notes: Note[]) => void>(),
            apply: vi.fn<(changes: SyncChanges) => void>(),
            reloadFolders: vi.fn(async () => undefined),
            setReady: vi.fn<(ready: boolean) => void>(),
        };
        const sync = new NoteSync({ syncHead, syncChanges }, cache, target);
        return { sync, cache, store, syncChanges, syncHead, target };
    }
    const cursors = (mock: { mock: { calls: number[][] } }) => mock.mock.calls.map((call) => call[0]);
    const savedAt = (cursor: number, notes: Note[] = []) => ({
        state: { instanceId: 'instance-1', epoch: 1, cursor },
        notes,
    });

    it('本地没有缓存：从头拉取全部，一页拉不完接着拉，写进缓存后才算可以显示', async () => {
        const first = page({ notes: [note('a')], next_cursor: 4, has_more: true });
        const second = page({ notes: [note('b')], next_cursor: 9 });
        const { sync, store, syncChanges, target } = setup({ steps: [first, second] });
        await sync.start();
        expect(cursors(syncChanges)).toEqual([0, 4]);
        expect(target.apply.mock.calls.map((call) => call[0])).toEqual([first, second]);
        expect([...store.notes.keys()]).toEqual(['a', 'b']);
        expect(store.state).toEqual({ instanceId: 'instance-1', epoch: 1, cursor: 9 });
        expect(target.setReady.mock.calls).toEqual([[true]]);
    });

    it('本地有缓存：先拿缓存显示，再从上次的位置拉取变化', async () => {
        const { sync, store, syncChanges, target } = setup({
            saved: savedAt(7, [note('a'), note('b')]),
            steps: [page({ notes: [note('b', { title: '改过的' })], next_cursor: 8 })],
        });
        await sync.start();
        expect(target.replaceNotes.mock.calls[0]![0].map((item) => item.id)).toEqual(['a', 'b']);
        // 缓存一载入就可以显示了，这发生在向服务端拉取之前
        expect(target.setReady.mock.invocationCallOrder[0]!).toBeLessThan(syncChanges.mock.invocationCallOrder[0]!);
        expect(cursors(syncChanges)).toEqual([7]);
        expect(store.notes.get('b')!.title).toBe('改过的');
        expect(store.state!.cursor).toBe(8);
    });

    it('缓存是另一个实例留下的：不用它，清掉之后从头拉取', async () => {
        const { sync, store, syncChanges, target } = setup({
            saved: { state: { instanceId: 'another', epoch: 1, cursor: 7 }, notes: [note('stale')] },
            steps: [page({ notes: [note('a')], next_cursor: 3 })],
        });
        await sync.start();
        expect(target.replaceNotes).not.toHaveBeenCalled();
        expect(cursors(syncChanges)).toEqual([0]);
        expect([...store.notes.keys()]).toEqual(['a']);
    });

    it('被物理删除的笔记从缓存里拿掉；文件夹的删除不影响笔记的缓存', async () => {
        const { sync, store } = setup({
            saved: savedAt(7, [note('a'), note('b')]),
            steps: [
                page({
                    deleted: [
                        { type: 'note', id: 'a' },
                        { type: 'folder', id: 'b' },
                    ],
                    next_cursor: 9,
                }),
            ],
        });
        await sync.start();
        expect([...store.notes.keys()]).toEqual(['b']);
    });

    it('探测：序号没变时不拉取，变了才拉取', async () => {
        const { sync, syncChanges, syncHead } = setup({
            saved: savedAt(7),
            steps: [page({ next_cursor: 7 }), page({ notes: [note('n')], next_cursor: 8 })],
            heads: [7, 8, 8],
        });
        await sync.start();
        await sync.poll();
        expect(syncChanges).toHaveBeenCalledTimes(1);
        await sync.poll();
        expect(cursors(syncChanges)).toEqual([7, 7]);
        await sync.poll();
        expect(syncChanges).toHaveBeenCalledTimes(2);
        expect(syncHead).toHaveBeenCalledTimes(3);
    });

    it('同时发起的探测只做一次', async () => {
        const { sync, syncHead } = setup({ saved: savedAt(7), steps: [page({ next_cursor: 7 })], heads: [7] });
        await sync.start();
        await Promise.all([sync.poll(), sync.poll(), sync.poll()]);
        expect(syncHead).toHaveBeenCalledOnce();
    });

    it('游标失效：丢掉本地的，重新读取文件夹树，从头拉取', async () => {
        const { sync, store, syncChanges, target } = setup({
            saved: savedAt(7, [note('stale')]),
            steps: [new ApiError('cursor_expired', 410, ''), page({ notes: [note('a')], next_cursor: 3 })],
        });
        await sync.start();
        expect(cursors(syncChanges)).toEqual([7, 0]);
        expect(target.reloadFolders).toHaveBeenCalledOnce();
        expect(target.replaceNotes).toHaveBeenLastCalledWith([]);
        expect([...store.notes.keys()]).toEqual(['a']);
        expect(target.setReady.mock.calls).toEqual([[true], [false], [true]]);
    });

    it('纪元变了（数据库被恢复到过去）：同样丢掉本地的，从头拉取', async () => {
        const { sync, store, syncChanges, target } = setup({
            saved: savedAt(7, [note('stale')]),
            steps: [page({ epoch: 2, next_cursor: 7 }), page({ epoch: 2, notes: [note('a')], next_cursor: 2 })],
        });
        await sync.start();
        expect(cursors(syncChanges)).toEqual([7, 0]);
        expect(target.reloadFolders).toHaveBeenCalledOnce();
        expect(store.state).toEqual({ instanceId: 'instance-1', epoch: 2, cursor: 2 });
        expect([...store.notes.keys()]).toEqual(['a']);
    });

    it('断网而本地有缓存：不算失败，缓存照样可以看，下一次探测再拉', async () => {
        const { sync, store, target } = setup({
            saved: savedAt(7, [note('a')]),
            steps: [offline(), page({ notes: [note('b')], next_cursor: 8 })],
            heads: [8],
        });
        await expect(sync.start()).resolves.toBeUndefined();
        expect(target.setReady).toHaveBeenLastCalledWith(true);
        await sync.poll();
        expect([...store.notes.keys()]).toEqual(['a', 'b']);
    });

    it('断网而本地什么都没有：抛出原因；下一次探测成功后恢复正常', async () => {
        const failure = offline();
        const { sync, store, target } = setup({ steps: [failure, page({ notes: [note('a')], next_cursor: 3 })] });
        await expect(sync.start()).rejects.toBe(failure);
        expect(target.setReady).not.toHaveBeenCalled();
        await sync.poll();
        expect([...store.notes.keys()]).toEqual(['a']);
        expect(target.setReady).toHaveBeenLastCalledWith(true);
    });

    it('本地存储不可用：照常工作，只是每次都从头拉取', async () => {
        const { sync, cache, target } = setup({ steps: [page({ notes: [note('a')], next_cursor: 3 })] });
        cache.load = async () => Promise.reject(new Error('IndexedDB 被禁用了'));
        cache.apply = async () => Promise.reject(new Error('IndexedDB 被禁用了'));
        await sync.start();
        expect(target.apply).toHaveBeenCalledOnce();
        expect(target.setReady).toHaveBeenLastCalledWith(true);
    });

    it('登出：清掉本地的元数据；再次开始时从头拉取', async () => {
        const { sync, store, syncChanges, target } = setup({
            saved: savedAt(7, [note('a')]),
            steps: [page({ next_cursor: 7 }), page({ notes: [note('a')], next_cursor: 7 })],
        });
        await sync.start();
        await sync.reset();
        expect(store.state).toBeNull();
        expect(store.notes.size).toBe(0);
        expect(target.replaceNotes).toHaveBeenLastCalledWith([]);
        expect(target.setReady).toHaveBeenLastCalledWith(false);
        expect(sync.started).toBe(false);

        await sync.start();
        expect(cursors(syncChanges)).toEqual([7, 0]);
    });

    it('登出时还在路上的拉取回来之后，不再往本地写东西', async () => {
        let release: (value: SyncChanges) => void = () => undefined;
        const { sync, store, syncChanges, target } = setup({});
        syncChanges.mockImplementationOnce(() => new Promise((resolve) => (release = resolve)));
        const starting = sync.start().catch(() => undefined);
        await vi.waitFor(() => expect(syncChanges).toHaveBeenCalledOnce());
        await sync.reset();
        release(page({ notes: [note('late')], next_cursor: 5 }));
        await starting;
        expect(target.apply).not.toHaveBeenCalled();
        expect(store.notes.size).toBe(0);
        expect(store.state).toBeNull();
    });
});

describe('列表里的时间', () => {
    const now = new Date(2026, 10, 26, 15, 30).getTime();

    it('今天的显示时和分', () => {
        expect(formatListTime(new Date(2026, 10, 26, 9, 5).getTime(), now)).toBe('09:05');
    });

    it('今年的显示月和日，更早的带上年份', () => {
        expect(formatListTime(new Date(2026, 2, 8, 9, 5).getTime(), now)).toBe('03-08');
        expect(formatListTime(new Date(2025, 11, 31, 23, 59).getTime(), now)).toBe('2025-12-31');
    });

    it('偏好选了 UTC：按协调世界时显示，完整的时间后面带「UTC」，「今天」也按 UTC 算', () => {
        // 时间点都用 UTC 写，和跑测试的机器在哪个时区无关
        const at = Date.UTC(2026, 11, 14, 23, 30);
        try {
            setTimeDisplay('utc');
            expect(formatDateTime(at)).toBe('2026-12-14 23:30 UTC');
            expect(formatListTime(at, Date.UTC(2026, 11, 14, 23, 59))).toBe('23:30');
            expect(formatListTime(at, Date.UTC(2026, 11, 15, 0, 1))).toBe('12-14');
            expect(formatListTime(at, Date.UTC(2027, 0, 1, 0, 0))).toBe('2026-12-14');
        } finally {
            setTimeDisplay('local');
        }
        // 改回本地：没有后缀，和本地的 Date 一样
        const local = new Date(at);
        expect(formatDateTime(at)).toBe(
            `${local.getFullYear()}-${String(local.getMonth() + 1).padStart(2, '0')}-${String(local.getDate()).padStart(2, '0')} ` +
                `${String(local.getHours()).padStart(2, '0')}:${String(local.getMinutes()).padStart(2, '0')}`,
        );
    });
});

describe('不是自定义排序时拖动调整顺序', () => {
    // 界面此刻按名称排：甲、乙、丙。它们原来的自定义顺序是丙、甲、乙
    const jia = { ...folder('jia', null, 'a2'), name: '甲' };
    const yi = { ...folder('yi', null, 'a3'), name: '乙' };
    const bing = { ...folder('bing', null, 'a1'), name: '丙' };
    const inView = [jia, yi, bing];

    it('先把看到的顺序记成自定义的顺序，再把拖动的那个放进去', () => {
        // 把丙拖到甲的前面：丙、甲、乙
        const steps = planReorder(inView, bing, 'jia', 'before', null);
        const keyOf = (id: string) =>
            steps.find((step) => step.id === id)?.sortKey ?? inView.find((f) => f.id === id)!.sort_key;
        const order = ['bing', 'jia', 'yi'].map(keyOf);
        expect([...order].sort()).toEqual(order);
        expect(steps.every((step) => step.parentId === null)).toBe(true);
    });

    it('拖到后面；键没变的不写', () => {
        // 甲拖到乙的后面：乙、甲、丙。乙拿到第一个键 a1，和丙原来的键重了也没关系，丙会被重写
        const steps = planReorder(inView, jia, 'yi', 'after', null);
        const keys = new Map(inView.map((f) => [f.id, f.sort_key]));
        for (const step of steps) keys.set(step.id, step.sortKey);
        expect(['yi', 'jia', 'bing'].map((id) => keys.get(id)!)).toEqual(
            ['yi', 'jia', 'bing'].map((id) => keys.get(id)!).sort(),
        );
        // 已经是想要的键就不出现在要写的里面
        const again = planReorder(
            ['yi', 'jia', 'bing'].map((id) => ({ ...inView.find((f) => f.id === id)!, sort_key: keys.get(id)! })),
            { ...jia, sort_key: keys.get('jia')! },
            'yi',
            'after',
            null,
        );
        expect(again).toEqual([]);
    });

    it('从别的文件夹拖过来：被拖的那个换上级，一起写', () => {
        const outsider = { ...folder('w', 'other', 'a1'), name: '外来的' };
        const steps = planReorder(inView, outsider, 'yi', 'before', null);
        expect(steps.find((step) => step.id === 'w')).toMatchObject({ parentId: null });
    });
});
