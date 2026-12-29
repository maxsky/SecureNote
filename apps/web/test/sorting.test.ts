// 文件夹和笔记的排序方式（app/features/notes/core/sorting.ts），以及它们接进树和列表之后的结果。
import type { Folder, Note } from '@securenote/api-contract';
import { describe, expect, it } from 'vitest';
import { buildTree } from '../app/features/folders/core/folder-tree';
import { listNotes } from '../app/features/notes/core/note-list';
import {
    compareNames,
    folderComparator,
    type FolderSort,
    noteComparator,
    type NoteSort,
} from '../app/features/notes/core/sorting';

const folder = (id: string, fields: Partial<Folder> = {}): Folder => ({
    id,
    parent_id: null,
    name: id,
    sort_key: 'a0',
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
    updated_at: 0,
    deleted_at: null,
    change_seq: 1,
    ...fields,
});

const FOLDERS = [
    folder('f1', { name: '第 10 章', sort_key: 'a3', created_at: 30, updated_at: 5 }),
    folder('f2', { name: 'beta', sort_key: 'a1', created_at: 10, updated_at: 20 }),
    folder('f3', { name: '第 2 章', sort_key: 'a2', created_at: 20, updated_at: 30 }),
    folder('f4', { name: 'Alpha', sort_key: 'a4', created_at: 40, updated_at: 10 }),
];

const sortedFolders = (sort: FolderSort): string[] => [...FOLDERS].sort(folderComparator(sort)).map((f) => f.name);

describe('按名称比较', () => {
    it('数字和英文排在中文前面，中文之间按拼音，中英混排时逐段比较', () => {
        const names = ['周报', 'apple', 'Banana', '安排', '1 号', '张三', '李四', 'A 计划', 'A plan'];
        expect([...names].sort(compareNames)).toEqual([
            '1 号',
            // 逐段比较：「A 」这一段比「A plan」短，排在前面
            'A 计划',
            'A plan',
            'apple',
            'Banana',
            '安排',
            '李四',
            '张三',
            '周报',
        ]);
        expect(compareNames('', 'a')).toBeLessThan(0);
        expect(compareNames('同名', '同名')).toBe(0);
    });
});

describe('文件夹的排序', () => {
    it('手动：按拖出来的顺序', () => {
        expect(sortedFolders('manual')).toEqual(['beta', '第 2 章', '第 10 章', 'Alpha']);
    });

    it('按名称：不区分大小写，数字按数值比（第 2 章在第 10 章前面）', () => {
        expect(sortedFolders('name_asc')).toEqual(['Alpha', 'beta', '第 2 章', '第 10 章']);
        expect(sortedFolders('name_desc')).toEqual(['第 10 章', '第 2 章', 'beta', 'Alpha']);
    });

    it('按创建时间和修改时间，各有新旧两个方向', () => {
        expect(sortedFolders('created_asc')).toEqual(['beta', '第 2 章', '第 10 章', 'Alpha']);
        expect(sortedFolders('created_desc')).toEqual(['Alpha', '第 10 章', '第 2 章', 'beta']);
        expect(sortedFolders('updated_desc')).toEqual(['第 2 章', 'beta', 'Alpha', '第 10 章']);
        expect(sortedFolders('updated_asc')).toEqual(['第 10 章', 'Alpha', 'beta', '第 2 章']);
    });

    it('一样的时候退回手动的顺序，结果是确定的', () => {
        const same = [folder('x', { name: '同名', sort_key: 'b2' }), folder('y', { name: '同名', sort_key: 'b1' })];
        expect([...same].sort(folderComparator('name_asc')).map((f) => f.id)).toEqual(['y', 'x']);
        expect([...same].sort(folderComparator('name_desc')).map((f) => f.id)).toEqual(['y', 'x']);
    });

    it('文件夹树的每一层都按选定的方式排', () => {
        const folders = [
            folder('p', { name: '上级', sort_key: 'a1' }),
            folder('c1', { name: 'b 子', parent_id: 'p', sort_key: 'a1' }),
            folder('c2', { name: 'a 子', parent_id: 'p', sort_key: 'a2' }),
            folder('q', { name: '另一个', sort_key: 'a0' }),
        ];
        expect(buildTree(folders).map((n) => n.label)).toEqual(['另一个', '上级']);
        const tree = buildTree(folders, folderComparator('name_desc'));
        expect(tree.map((n) => n.label)).toEqual(['上级', '另一个']);
        expect(tree[0]!.children!.map((n) => n.label)).toEqual(['b 子', 'a 子']);
    });
});

const NOTES = [
    note('n1', { title: '周报', created_at: 10, updated_at: 40 }),
    note('n2', { title: 'apple', created_at: 30, updated_at: 10 }),
    note('n3', { title: 'Banana', created_at: 20, updated_at: 30, pinned: true }),
    note('n4', { title: '安排', created_at: 40, updated_at: 20 }),
];

const sortedNotes = (sort: NoteSort): string[] => [...NOTES].sort(noteComparator(sort)).map((n) => n.title);

describe('笔记的排序', () => {
    it('默认：最近编辑的在前；置顶的始终在最前面', () => {
        expect(sortedNotes('updated_desc')).toEqual(['Banana', '周报', '安排', 'apple']);
        expect(sortedNotes('updated_asc')).toEqual(['Banana', 'apple', '安排', '周报']);
    });

    it('按创建时间', () => {
        expect(sortedNotes('created_desc')).toEqual(['Banana', '安排', 'apple', '周报']);
        expect(sortedNotes('created_asc')).toEqual(['Banana', '周报', 'apple', '安排']);
    });

    it('按标题：英文在前，中文按拼音；置顶的仍然在最前面', () => {
        expect(sortedNotes('title_asc')).toEqual(['Banana', 'apple', '安排', '周报']);
        expect(sortedNotes('title_desc')).toEqual(['Banana', '周报', '安排', 'apple']);
    });

    it('一样的时候按 id，结果是确定的', () => {
        const same = [note('b', { title: '同名' }), note('a', { title: '同名' })];
        expect([...same].sort(noteComparator('title_asc')).map((n) => n.id)).toEqual(['a', 'b']);
        expect([...same].sort(noteComparator('title_desc')).map((n) => n.id)).toEqual(['a', 'b']);
    });

    it('列表按选定的方式排；不传时是原来的默认顺序', () => {
        const alive = () => true;
        expect(listNotes(NOTES, { kind: 'folder', folderId: null }, alive).map((n) => n.id)).toEqual([
            'n3',
            'n1',
            'n4',
            'n2',
        ]);
        expect(
            listNotes(NOTES, { kind: 'folder', folderId: null }, alive, noteComparator('title_asc')).map((n) => n.id),
        ).toEqual(['n3', 'n2', 'n4', 'n1']);
    });
});
