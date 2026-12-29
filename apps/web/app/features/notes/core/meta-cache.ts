// 笔记元数据在本地的存放：浏览器的 IndexedDB。
//
// 存的只有元数据（标题、摘要、所在文件夹、时间等，每篇约 300 字节），不存正文。
// 有了它，「最新」的列表和按标题的搜索都不用读服务端；每次打开页面只需要拉取上次之后变化的行。
// 登出时清空。
import type { Note } from '@securenote/api-contract';
import { clear, createStore, delMany, get, set, setMany, type UseStore, values } from 'idb-keyval';

/** 本地这份元数据对应的是哪个实例、同步到了哪里。 */
export interface MetaCacheState {
    /** 实例的 id。同一个地址换了一个实例（重新部署）时，旧的缓存不能用 */
    instanceId: string;
    /** 同步纪元。数据库被恢复到过去的时间点之后会变，那时要全部重来 */
    epoch: number;
    /** 已经同步到的序号 */
    cursor: number;
}

export interface MetaCache {
    load(): Promise<{ state: MetaCacheState | null; notes: Note[] }>;
    /** 写入一批变化，并记下同步到了哪里。先写数据再写位置：中途被打断的话，下次只是重复拉取一段，不会漏 */
    apply(upserts: readonly Note[], removals: readonly string[], state: MetaCacheState): Promise<void>;
    clear(): Promise<void>;
}

const STATE_KEY = 'normal';
let notesStore: UseStore | null = null;
let stateStore: UseStore | null = null;
// idb-keyval 的一个数据库里只有一张表，所以元数据和同步位置各用一个数据库
const notes = (): UseStore => (notesStore ??= createStore('securenote-note-meta', 'notes'));
const state = (): UseStore => (stateStore ??= createStore('securenote-sync-state', 'state'));

export const indexedDbMetaCache: MetaCache = {
    async load() {
        const [saved, all] = await Promise.all([get<MetaCacheState>(STATE_KEY, state()), values<Note>(notes())]);
        return { state: saved ?? null, notes: all };
    },
    async apply(upserts, removals, next) {
        if (upserts.length > 0)
            await setMany(
                upserts.map((note) => [note.id, note] as [string, Note]),
                notes(),
            );
        if (removals.length > 0) await delMany([...removals], notes());
        await set(STATE_KEY, next, state());
    },
    async clear() {
        await Promise.all([clear(notes()), clear(state())]);
    },
};
