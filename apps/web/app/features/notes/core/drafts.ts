// 本地草稿的存放：浏览器的 IndexedDB（docs/14-web-client.md 第 5.3 节）。
//
// 用 idb-keyval（VueUse 的 useIDBKeyval 包装的就是它）。这里直接用它而不是 useIDBKeyval：
// 草稿是按笔记 id 逐条读写、删除的，而 useIDBKeyval 是把「一个固定的键」绑定成响应式变量，用不上。
// 草稿用不了 localStorage：一篇正文最大七百多 KB，而它的总容量只有几 MB。
//
// 一个空间一个数据库（见 space.ts）。普通区的草稿原样存放；私密笔记本的先加密再存，
// 见 features/vault/core/vault-drafts.ts。
import { clear, createStore, del, entries, get, keys, set, type UseStore } from 'idb-keyval';
import type { Draft, DraftStore } from './note-session';
import type { UnsentRecord } from './pending-notes';

/** 除了逐篇读写，还能数一数、整个清掉（登出时用）。 */
export interface DraftArchive extends DraftStore {
    /** 本机有多少篇笔记留着草稿 */
    count(): Promise<number>;
    /** 留着草稿的是哪几篇 */
    keys(): Promise<string[]>;
    clear(): Promise<void>;
}

/** 按笔记 id 存放任意值的一张表。草稿在里面是什么形状由调用方决定。 */
export interface DraftTable<T> {
    get(noteId: string): Promise<T | null>;
    set(noteId: string, value: T): Promise<void>;
    remove(noteId: string): Promise<void>;
    count(): Promise<number>;
    keys(): Promise<string[]>;
    /** 全部的记录。只给条数很少的表用（启动时把它们全读出来） */
    entries(): Promise<[string, T][]>;
    clear(): Promise<void>;
}

/** 打开（没有就新建）一个放草稿的数据库。idb-keyval 的一个数据库里只有一张表。 */
export function createDraftTable<T>(dbName: string, tableName: string): DraftTable<T> {
    let store: UseStore | null = null;
    /** 第一次用到时才打开数据库。浏览器禁用了 IndexedDB 时这里会抛错，调用方按「没有草稿」处理 */
    const table = (): UseStore => (store ??= createStore(dbName, tableName));
    // 都写成 async：打不开数据库时是一个被拒绝的 Promise，而不是当场抛出的异常，调用方用 .catch() 就能接住
    return {
        get: async (noteId) => (await get<T>(noteId, table())) ?? null,
        set: async (noteId, value) => set(noteId, value, table()),
        remove: async (noteId) => del(noteId, table()),
        count: async () => (await keys(table())).length,
        keys: async () => (await keys<string>(table())).map(String),
        entries: async () => (await entries<string, T>(table())).map(([key, value]) => [String(key), value]),
        clear: async () => clear(table()),
    };
}

/** 普通区的草稿。 */
export const indexedDbDrafts: DraftArchive = createDraftTable<Draft>('securenote-drafts', 'normal');

/**
 * 普通区断网时新建、还没上传的笔记（pending-notes.ts 的 UnsentRecord）：标题、所在文件夹这些，正文在它的草稿里。
 * 另开一个数据库：idb-keyval 的一个数据库里只有一张表
 */
export const indexedDbUnsent: DraftTable<UnsentRecord> = createDraftTable<UnsentRecord>('securenote-unsent', 'normal');

/**
 * 普通区在这台设备上「还没存到服务器」的东西：草稿，加上断网时新建、还没上传的笔记（它的标题只记在后者里）。
 * 登出之前按篇数一数（同一篇两边都有算一篇），登出以后一起清掉
 */
export const normalUnsaved: Pick<DraftArchive, 'count' | 'clear'> = {
    count: async () => new Set([...(await indexedDbDrafts.keys()), ...(await indexedDbUnsent.keys())]).size,
    clear: async () => {
        await Promise.all([indexedDbDrafts.clear(), indexedDbUnsent.clear()]);
    },
};
