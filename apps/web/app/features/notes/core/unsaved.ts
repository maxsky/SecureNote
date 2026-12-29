// 会话结束时怎么处理没保存的改动（docs/14-web-client.md 第 5.3 节）。
//
// 草稿是还没保存到服务器的正文，留在浏览器里。主动登出时：
// - 先把页面上打开的笔记尽量存上；
// - 还有存不上的（断网、冲突、写保护），告诉用户有几篇，让用户决定还登不登出；
// - 登出之后清掉全部草稿，页面上打开的笔记也不再往本机写。
//
// 会话自己失效（过期、在别的设备上被登出、打开页面时已经没有登录）时，普通区没存上的留着，最多 7 天，
// 重新登录后存上（2026-12-12 定的，kept-unsaved.ts）；私密笔记本的照旧清掉。
//
// 「页面上打开着的笔记」一个空间记一份（见 space.ts）：私密笔记本上锁时只收拾它自己的那些。
import type { LogoutGuard, SessionEnd } from '../../shell/core/logout-guard';
import type { DraftArchive } from './drafts';
import { LIBRARY_TEXT } from './texts';

/** 会话自己失效时留着没存上的改动（只有普通区，kept-unsaved.ts）。 */
export interface KeepOnLapse {
    /** 会话自己失效之后：留着，记下从什么时候开始；留得太久的清掉 */
    lapsed(): Promise<void>;
    /** 主动登出、清掉之后：忘掉留着的记录 */
    forget(): void;
}

/** 页面上打开着的一篇笔记。 */
export interface OpenNote {
    /** 把改动尽量存上 */
    flush(): Promise<void>;
    /** 不再保存，也不再写草稿 */
    abandon(): void;
    /**
     * 停手，没保存的改动留进草稿。save 为真时先尽量存上；为假时（已经存不上了）不发请求，只写草稿。
     * 没有提供时退而只调用 flush
     */
    close?(save: boolean): Promise<void>;
}

/** 一个空间里打开着的笔记。 */
export class OpenNotes {
    private readonly notes = new Set<OpenNote>();

    /** 编辑栏打开时登记，关闭时调用返回的函数。 */
    track(note: OpenNote): () => void {
        this.notes.add(note);
        return () => this.notes.delete(note);
    }

    /** 把每一篇尽量存上。某一篇存不上不影响别的。 */
    async flushAll(): Promise<void> {
        await Promise.all([...this.notes].map((note) => note.flush().catch(() => undefined)));
    }

    /** 让每一篇都停手，没保存的改动留进草稿。save 为真时先尽量存上。私密笔记本上锁时用。 */
    async closeAll(save = true): Promise<void> {
        const settle = (note: OpenNote): Promise<void> => {
            if (note.close) return note.close(save);
            return save ? note.flush() : Promise.resolve();
        };
        await Promise.all([...this.notes].map((note) => settle(note).catch(() => undefined)));
    }

    abandonAll(): void {
        for (const note of this.notes) note.abandon();
    }
}

/** 普通区打开着的笔记。 */
export const normalOpenNotes = new OpenNotes();

/** 普通区：编辑栏打开时登记，关闭时调用返回的函数。 */
export function trackOpenNote(note: OpenNote): () => void {
    return normalOpenNotes.track(note);
}

/**
 * 一个空间的登出守卫。不给后两个参数时是普通区的。
 * @param unsaved 还有 count 篇存不上时给用户看的说明
 */
export function createNotesLogoutGuard(
    drafts: Pick<DraftArchive, 'count' | 'clear'>,
    openNotes: OpenNotes = normalOpenNotes,
    unsaved: (count: number) => string = LIBRARY_TEXT.logout.unsaved,
    keep: KeepOnLapse | null = null,
): LogoutGuard {
    return {
        async beforeLogout() {
            await openNotes.flushAll();
            const count = await drafts.count().catch(() => 0);
            return count > 0 ? unsaved(count) : null;
        },
        async afterLogout(end: SessionEnd) {
            if (end === 'lapsed' && keep) {
                // 会话自己失效：打开着的笔记停手，最后的改动写进草稿；没存上的都留着，重新登录后存上
                await openNotes.closeAll(false);
                await keep.lapsed().catch(() => undefined);
                return;
            }
            // 这里先同步地让打开的笔记停手，再清草稿：顺序反过来的话，正在失败的那次保存会把草稿写回去
            openNotes.abandonAll();
            await drafts.clear().catch(() => undefined);
            keep?.forget();
        },
    };
}
