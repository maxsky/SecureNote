// 笔记和文件夹的状态：列表从本地的元数据里筛出来；搜索是本地的结果加上服务端搜到的正文。
import type { Folder, Note, NoteCreateRequest, NoteList, NoteResult } from '@securenote/api-contract';
import { createPinia, setActivePinia } from 'pinia';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useFoldersStore } from '../app/features/folders/core/folders.store';
import { notesGateway } from '../app/features/notes/core/notes.gateway';
import { useNotesStore } from '../app/features/notes/core/notes.store';

const folder = (id: string, parent: string | null = null, fields: Partial<Folder> = {}): Folder => ({
    id,
    parent_id: parent,
    name: id,
    sort_key: 'V',
    created_at: 0,
    updated_at: 0,
    deleted_at: null,
    change_seq: 1,
    ...fields,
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

const ids = (items: readonly Note[]) => items.map((item) => item.id);
const hits = (items: Note[], next: string | null = null): NoteList => ({ items, next_cursor: next });

beforeEach(() => {
    setActivePinia(createPinia());
    vi.restoreAllMocks();
});

describe('文件夹的状态', () => {
    it('文件夹进了回收站：连同它下面的文件夹一起从树上拿掉', () => {
        const folders = useFoldersStore();
        for (const item of [folder('a'), folder('b', 'a'), folder('c', 'b'), folder('other')]) folders.upsert(item);
        folders.upsert(folder('a', null, { deleted_at: 5 }));
        expect(folders.folders.map((item) => item.id)).toEqual(['other']);
    });

    it('文件夹被物理删除：同样连同下面的一起拿掉', () => {
        const folders = useFoldersStore();
        for (const item of [folder('a'), folder('b', 'a'), folder('other')]) folders.upsert(item);
        folders.remove('a');
        expect(folders.folders.map((item) => item.id)).toEqual(['other']);
    });
});

describe('笔记的状态', () => {
    function setup() {
        const folders = useFoldersStore();
        folders.upsert(folder('work'));
        const notes = useNotesStore();
        notes.replaceAll([
            note('root', { updated_at: 30 }),
            note('in-work', { folder_id: 'work', updated_at: 20 }),
            note('trashed', { deleted_at: 5 }),
            note('orphan', { folder_id: 'gone' }),
        ]);
        notes.setReady(true);
        return { folders, notes };
    }

    it('列表是从本地的元数据里筛出来的，不向服务端要', async () => {
        const searchBody = vi.spyOn(notesGateway, 'searchBody');
        const { notes } = setup();
        // 刚打开时停在最外层，不亮出文件夹里最近写的
        expect(ids(notes.items)).toEqual(['root']);
        await notes.open({ kind: 'recent' });
        expect(ids(notes.items)).toEqual(['root', 'in-work']);
        await notes.open({ kind: 'folder', folderId: 'work' });
        expect(ids(notes.items)).toEqual(['in-work']);
        expect(searchBody).not.toHaveBeenCalled();
    });

    it('停在哪个文件夹都搜全部笔记', async () => {
        vi.spyOn(notesGateway, 'searchBody').mockResolvedValue({ items: [], next_cursor: null });
        const { notes } = setup();
        notes.applyChanges([note('in-work', { folder_id: 'work', title: '周会', updated_at: 5 })], []);
        for (const folderId of [null, 'work']) {
            await notes.open({ kind: 'folder', folderId });
            await notes.open({ kind: 'search', keyword: '周会' });
            expect(ids(notes.items)).toEqual(['in-work']);
        }
    });

    it('文件夹进了回收站，里面的笔记从「最新」里消失；恢复后回来', async () => {
        const { folders, notes } = setup();
        await notes.open({ kind: 'recent' });
        folders.upsert(folder('work', null, { deleted_at: 9 }));
        expect(ids(notes.items)).toEqual(['root']);
        folders.upsert(folder('work'));
        expect(ids(notes.items)).toEqual(['root', 'in-work']);
    });

    it('比本地还旧的元数据（慢的请求带回来的）不覆盖新的', () => {
        const { notes } = setup();
        notes.apply(note('root', { title: '新的', change_seq: 8, updated_at: 30 }));
        notes.applyChanges([note('root', { title: '旧的', change_seq: 5, updated_at: 30 })], []);
        expect(notes.items[0]!.title).toBe('新的');
    });

    it('一次只显示一部分，可以接着显示更多', async () => {
        const { notes } = setup();
        notes.replaceAll(Array.from({ length: 120 }, (_, index) => note(`n${index}`, { updated_at: index })));
        expect(notes.items).toHaveLength(50);
        expect(notes.hasMore).toBe(true);
        await notes.loadMore();
        await notes.loadMore();
        expect(notes.items).toHaveLength(120);
        expect(notes.hasMore).toBe(false);
    });

    it('移入回收站的笔记从列表里消失，物理删除的从本地拿掉', async () => {
        const { notes } = setup();
        await notes.open({ kind: 'recent' });
        notes.apply(note('root', { deleted_at: 9, change_seq: 2 }));
        expect(ids(notes.items)).toEqual(['in-work']);
        notes.remove('in-work');
        expect(notes.items).toEqual([]);
    });

    describe('新建（标题或正文有了输入才在服务端建，你 2026-12-12 定的）', () => {
        const created = (body: NoteCreateRequest): NoteResult => ({
            note: note(body.id, { title: '', format: body.format, change_seq: 7, updated_at: 50 }),
            adjusted: false,
        });

        it('准备的时候不发请求、不进列表；建的时候放进列表，同时要建的共用一次请求', async () => {
            const { notes } = setup();
            const create = vi.spyOn(notesGateway, 'create').mockImplementation(async (body) => created(body));
            const draft = notes.prepare('rich', 3, 'work');
            expect(create).not.toHaveBeenCalled();
            expect(draft).toMatchObject({ folder_id: 'work', format: 'rich', schema_version: 3, content_version: 1 });
            expect(notes.prepared(draft.id)).toBe(draft);
            expect(ids(notes.items)).not.toContain(draft.id);

            // Pinia 给每次调用包了一层 Promise，所以比请求次数
            const [first, second] = [notes.materialize(draft.id), notes.materialize(draft.id)];
            expect((await first)!.change_seq).toBe(7);
            expect((await second)!.id).toBe(draft.id);
            expect(create).toHaveBeenCalledTimes(1);
            expect(create.mock.calls[0]![0]).toMatchObject({
                id: draft.id,
                title: '',
                markdown: '',
                folder_id: 'work',
            });
            expect(ids(notes.items)).toContain(draft.id);
            // 建好以后就是普通的笔记了
            expect(notes.prepared(draft.id)).toBeNull();
            expect(notes.materialize(draft.id)).toBeNull();
        });

        it('建失败了下次重发同一个请求（同一个变更 id），服务端收没收到都不会建出两篇', async () => {
            const { notes } = setup();
            const create = vi
                .spyOn(notesGateway, 'create')
                .mockRejectedValueOnce(new Error('offline'))
                .mockImplementation(async (body) => created(body));
            const draft = notes.prepare('markdown', 3, null);
            await expect(notes.materialize(draft.id)).rejects.toThrow('offline');
            expect(notes.prepared(draft.id)).toBe(draft);
            await notes.materialize(draft.id);
            expect(create.mock.calls[1]![0].mutation_id).toBe(create.mock.calls[0]![0].mutation_id);
            expect(create.mock.calls[0]![0]).toMatchObject({ format: 'markdown', doc: null, schema_version: 0 });
        });

        it('什么都没写就离开：丢掉，不发请求；正在建的不丢；再点「新建」换成新的一篇', async () => {
            const { notes } = setup();
            const create = vi.spyOn(notesGateway, 'create').mockImplementation(async (body) => created(body));
            const first = notes.prepare('rich', 1, null);
            notes.discard(first.id);
            expect(notes.prepared(first.id)).toBeNull();
            expect(notes.materialize(first.id)).toBeNull();

            const second = notes.prepare('rich', 1, null);
            const creating = notes.materialize(second.id);
            notes.discard(second.id);
            await creating;
            expect(ids(notes.items)).toContain(second.id);

            const third = notes.prepare('rich', 1, null);
            const fourth = notes.prepare('rich', 1, null);
            expect(notes.prepared(third.id)).toBeNull();
            expect(notes.prepared(fourth.id)).toBe(fourth);
            expect(create).toHaveBeenCalledTimes(1);
        });
    });

    describe('搜索', () => {
        it('本地搜到的立刻显示，服务端搜到的正文随后合进来', async () => {
            const { notes } = setup();
            notes.apply(note('titled', { title: '周会纪要', updated_at: 10 }));
            let release: (page: NoteList) => void = () => undefined;
            const searchBody = vi
                .spyOn(notesGateway, 'searchBody')
                .mockImplementation(() => new Promise((resolve) => (release = resolve)));

            const opening = notes.open({ kind: 'search', keyword: '周会' });
            expect(ids(notes.items)).toEqual(['titled']);
            expect(notes.loading).toBe(true);
            // 正文里有这个词的笔记；其中一篇是别的设备刚新建的，本地还没有
            release(hits([note('in-work', { folder_id: 'work', updated_at: 20 }), note('fresh', { updated_at: 40 })]));
            await opening;
            expect(searchBody).toHaveBeenCalledWith('周会', null, 50);
            expect(ids(notes.items)).toEqual(['fresh', 'in-work', 'titled']);
            expect(notes.loading).toBe(false);
        });

        it('结果里的笔记被编辑后留在原来的位置；进了回收站的拿掉；新的笔记不会加进来', async () => {
            const { notes } = setup();
            vi.spyOn(notesGateway, 'searchBody').mockResolvedValue(hits([]));
            notes.apply(note('a', { title: '计划 A', updated_at: 9 }));
            notes.apply(note('b', { title: '计划 B', updated_at: 5 }));
            await notes.open({ kind: 'search', keyword: '计划' });
            expect(ids(notes.items)).toEqual(['a', 'b']);

            notes.apply(note('b', { title: '计划 B（改）', updated_at: 99, change_seq: 2 }));
            expect(ids(notes.items)).toEqual(['a', 'b']);
            expect(notes.items[1]!.title).toBe('计划 B（改）');

            notes.apply(note('c', { title: '计划 C', updated_at: 100 }));
            notes.apply(note('a', { title: '计划 A', deleted_at: 7, change_seq: 2 }));
            expect(ids(notes.items)).toEqual(['b']);
        });

        it('服务端搜索失败：本地搜到的照样显示，错误交给调用方', async () => {
            const { notes } = setup();
            const failure = new Error('断网');
            vi.spyOn(notesGateway, 'searchBody').mockRejectedValue(failure);
            await expect(notes.open({ kind: 'search', keyword: 'root' })).rejects.toBe(failure);
            expect(ids(notes.items)).toEqual(['root']);
            expect(notes.loading).toBe(false);
        });

        it('换了关键词之后，上一次搜索迟到的结果不要', async () => {
            const { notes } = setup();
            let releaseFirst: (page: NoteList) => void = () => undefined;
            vi.spyOn(notesGateway, 'searchBody')
                .mockImplementationOnce(() => new Promise((resolve) => (releaseFirst = resolve)))
                .mockResolvedValueOnce(hits([]));
            const first = notes.open({ kind: 'search', keyword: 'root' });
            await notes.open({ kind: 'search', keyword: 'work' });
            releaseFirst(hits([note('trashed')]));
            await first;
            expect(ids(notes.items)).toEqual(['in-work']);
        });

        it('服务端的结果还有下一页：本地的显示完之后再取', async () => {
            const { notes } = setup();
            const searchBody = vi
                .spyOn(notesGateway, 'searchBody')
                .mockResolvedValueOnce(hits([note('in-work', { folder_id: 'work', updated_at: 20 })], 'next'))
                .mockResolvedValueOnce(hits([note('root', { updated_at: 30 })]));
            await notes.open({ kind: 'search', keyword: '正文里的词' });
            expect(ids(notes.items)).toEqual(['in-work']);
            expect(notes.hasMore).toBe(true);
            await notes.loadMore();
            expect(searchBody).toHaveBeenLastCalledWith('正文里的词', 'next', 50);
            expect(ids(notes.items)).toEqual(['root', 'in-work']);
            expect(notes.hasMore).toBe(false);
        });

        it('本地的元数据在搜索之后才载入（直接打开了搜索的地址）：载入后再搜一次', async () => {
            const notes = useNotesStore();
            vi.spyOn(notesGateway, 'searchBody').mockResolvedValue(hits([]));
            await notes.open({ kind: 'search', keyword: 'late' });
            expect(notes.items).toEqual([]);
            notes.replaceAll([note('late')]);
            notes.setReady(true);
            await vi.waitFor(() => expect(ids(notes.items)).toEqual(['late']));
        });
    });
});
