// 移动的记录存在哪里、同一时间只有一个标签页在移动（zone-move.ts，D44）。
//
// 记录放在浏览器的 IndexedDB 里（一个实例一份，同一个源只对应一个实例），里面只有 id 和做到了哪一步，
// 没有明文。做完、放弃、登出时删掉。
// 同一时间只能有一次移动：两个标签页一起接着做同一份记录，会把同一篇建两遍、删两遍。用浏览器的 Web Locks
// 拦住；没有这个接口的环境（单元测试）直接做。
import { createStore, del, get, set, type UseStore } from 'idb-keyval';
import type { MoveJob, MoveJobStore } from './zone-move';

let table: UseStore | null = null;
const jobs = (): UseStore => (table ??= createStore('securenote-zone-move', 'jobs'));
const KEY = 'current';

/** 存在 IndexedDB 里的那一份。 */
export const indexedDbMoveJob: MoveJobStore & { load(): Promise<MoveJob | null> } = {
    async load() {
        const job = await get<MoveJob>(KEY, jobs());
        return job?.v === 1 ? job : null;
    },
    save: async (job) => set(KEY, job, jobs()),
    clear: async () => del(KEY, jobs()),
};

/**
 * 会话结束时这份记录要不要留着：移入私密笔记本、有笔记已经建好新的但原来的还没删（creating、created），
 * 原来那份的明文和分享链接还在普通区。记录里只有 id 和做到哪一步，没有明文
 */
export function keepMoveJobAfterLogout(job: MoveJob): boolean {
    return job.direction === 'in' && job.notes.some((note) => note.stage === 'creating' || note.stage === 'created');
}

const PURGE_KEY = 'purge-backups';

/**
 * 移入时选了「同时删除现有的全部备份」、还没删成（移动中断了）：记一笔，接着做完时再删，放弃时提示没删
 * （2026-12-08 安全自查：原来中断后这个选择就丢了，明文一直留在备份里）。和记录放在一起，只是一个标记
 */
export const backupsPurgeMark = {
    get: async (): Promise<boolean> => (await get<boolean>(PURGE_KEY, jobs())) === true,
    set: async (): Promise<void> => set(PURGE_KEY, true, jobs()),
    clear: async (): Promise<void> => del(PURGE_KEY, jobs()),
};

/** 另一个标签页正在移动。 */
export class ZoneMoveBusyError extends Error {
    constructor() {
        super('Another tab is moving notes');
        this.name = 'ZoneMoveBusyError';
    }
}

const LOCK = 'securenote-zone-move';

/** 拿到锁才做；别的标签页正拿着时抛出 ZoneMoveBusyError。 */
export async function withMoveLock<T>(work: () => Promise<T>): Promise<T> {
    const locks = typeof navigator === 'undefined' ? undefined : navigator.locks;
    if (!locks) return work();
    let ran = false;
    const result = await locks.request(LOCK, { ifAvailable: true }, async (lock) => {
        if (!lock) return null;
        ran = true;
        return { value: await work() };
    });
    if (!ran || !result) throw new ZoneMoveBusyError();
    return result.value;
}

/** 此刻有没有别的标签页在移动（解锁后决定要不要问「接着做吗」时用）。 */
export async function moveLockHeld(): Promise<boolean> {
    const locks = typeof navigator === 'undefined' ? undefined : navigator.locks;
    if (!locks) return false;
    const state = await locks.query();
    return (state.held ?? []).some((lock) => lock.name === LOCK);
}
