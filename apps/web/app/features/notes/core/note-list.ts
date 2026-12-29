// 笔记列表的纯逻辑：排序、归属判断、本地搜索。不依赖 Vue，方便单独测试。
//
// 全部笔记的元数据都在本地（见 note-sync.ts），所以列表和按标题、摘要的搜索都在这里完成，不读服务端。
import type { Note } from '@securenote/api-contract';
import type { NoteListTarget } from './notes.gateway';

/** 与服务端相同的顺序：置顶的在前，再按编辑时间倒序，最后按 id（docs/10-api.md 第 2.4 节）。 */
export function compareNotes(a: Note, b: Note): number {
    if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
    return compareByTime(a, b);
}

/** 「最新」和搜索结果的顺序：最近编辑的在前，不看置顶。 */
export function compareByTime(a: Note, b: Note): number {
    if (a.updated_at !== b.updated_at) return b.updated_at - a.updated_at;
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

/** 没在回收站里：笔记自己没被删除，它所在的文件夹（及其上级）也还在树上。 */
export function isAlive(note: Note, isFolderAlive: (folderId: string) => boolean): boolean {
    return note.deleted_at === null && (note.folder_id === null || isFolderAlive(note.folder_id));
}

/**
 * 某个范围里的笔记，已经排好序。
 * `isFolderAlive` 判断一个文件夹是不是还在树上（它和它的上级都没进回收站）。
 * 搜索的范围不在这里处理，见 searchLocal。
 */
export function listNotes(
    notes: Iterable<Note>,
    target: Exclude<NoteListTarget, { kind: 'search' }>,
    isFolderAlive: (folderId: string) => boolean,
    /** 文件夹里怎么排。不传时是默认的顺序：置顶的在前，再按编辑时间倒序。「最新」不用它，固定按编辑时间 */
    compare: (a: Note, b: Note) => number = compareNotes,
): Note[] {
    const out: Note[] = [];
    for (const note of notes) {
        if (!isAlive(note, isFolderAlive)) continue;
        if (target.kind === 'folder' && note.folder_id !== target.folderId) continue;
        out.push(note);
    }
    return out.sort(target.kind === 'recent' ? compareByTime : compare);
}

/**
 * 在本地按标题和摘要搜索。英文不区分大小写，与服务端的搜索一致。
 * 正文不在本地，所以只出现在正文里的词搜不到，那一部分由服务端补上（见 mergeSearchResults）。
 */
export function searchLocal(
    notes: Iterable<Note>,
    keyword: string,
    isFolderAlive: (folderId: string) => boolean,
): Note[] {
    const needle = keyword.trim().toLowerCase();
    if (needle === '') return [];
    const out: Note[] = [];
    for (const note of notes) {
        if (!isAlive(note, isFolderAlive)) continue;
        if (note.title.toLowerCase().includes(needle) || note.excerpt.toLowerCase().includes(needle)) out.push(note);
    }
    return out.sort(compareByTime);
}

/**
 * 把本地搜到的（标题、摘要）和服务端搜到的（正文）合成一份结果：同一篇只出现一次，最近编辑的在前。
 * 服务端返回的元数据可能比本地的旧一点（它是搜索那一刻的），所以同一篇以本地的为准；
 * 本地已经没有的（刚被删除）不出现。
 */
export function mergeSearchResults(
    local: readonly Note[],
    remote: readonly Note[],
    current: (id: string) => Note | undefined,
    isFolderAlive: (folderId: string) => boolean,
): Note[] {
    const byId = new Map(local.map((note) => [note.id, note]));
    for (const hit of remote) {
        if (byId.has(hit.id)) continue;
        const latest = current(hit.id);
        if (latest && isAlive(latest, isFolderAlive)) byId.set(hit.id, latest);
    }
    return [...byId.values()].sort(compareByTime);
}
