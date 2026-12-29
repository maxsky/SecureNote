// 笔记元数据的同步（docs/09-sync-protocol.md 第 4 节，docs/14-web-client.md 第 5.1 节）。
//
// 一个空间一份（见 space.ts）。下面说的是普通区；私密笔记本用的是同一个引擎，只是没有 IndexedDB 那一份。
//
// 本地有一份全部笔记的元数据（内存里一份，IndexedDB 里一份）。打开页面时先用本地的那份，
// 再向服务端拉取上次之后变化的行；之后页面可见时定期探测同步序号，有变化就再拉。
// 这样「最新」的列表、按文件夹的列表、按标题的搜索都不读服务端，
// 别的设备（或另一个标签页）的修改也能及时看到。
import type { Note, SyncChanges, SyncHead } from '@securenote/api-contract';
import { isApiError } from '../../shell/core/api';
import type { MetaCache, MetaCacheState } from './meta-cache';
import type { NotesGateway } from './notes.gateway';

export interface NoteSyncTarget {
    /** 当前实例的 id。还不知道时为 null */
    instanceId(): string | null;
    /** 用一份完整的元数据替换内存里的：来自本地缓存，或者清空 */
    replaceNotes(notes: Note[]): void;
    /** 合并一批变更（文件夹、笔记、物理删除） */
    apply(changes: SyncChanges): void;
    /** 本地的内容要全部重来时：重新读取文件夹树 */
    reloadFolders(): Promise<void>;
    /** 本地的元数据能不能拿来显示了：缓存已载入，或者已经从服务端拉完 */
    setReady(ready: boolean): void;
}

/** 笔记的远端变化。正在编辑这篇笔记的界面据此决定要不要重新载入。 */
export type NoteChangeListener = (event: { type: 'changed'; note: Note } | { type: 'purged'; id: string }) => void;

/** 一次拉取最多翻多少页（每页约 500 行）。防止意外的死循环 */
const MAX_PAGES = 400;

export class NoteSync {
    private state: MetaCacheState | null = null;
    private starting: Promise<void> | null = null;
    private running: Promise<boolean> | null = null;
    private probing: Promise<void> | null = null;
    /** 本地有东西可以显示了 */
    private shown = false;
    /** 最近一次拉取失败的原因 */
    private lastError: unknown = null;
    /** 每次 reset 加 1：还在路上的旧请求回来时发现号码对不上，就不再动本地的数据 */
    private generation = 0;

    constructor(
        private readonly gateway: Pick<NotesGateway, 'syncHead' | 'syncChanges'>,
        private readonly cache: MetaCache,
        private readonly target: NoteSyncTarget,
        /**
         * 探测结果里属于这条流的序号。默认是普通流；私密笔记本的那一份看私密流。
         * 返回 null 表示这条流此刻读不到（私密流在服务端已经上锁），这一次探测什么都不做
         */
        private readonly seqOf: (head: SyncHead) => number | null = (head) => head.normal,
    ) {}

    get started(): boolean {
        return this.starting !== null;
    }

    /**
     * 开始：载入本地缓存，然后拉取上次之后的变化。多次调用只做一次。
     * 拉取失败（例如断网）而本地有缓存时不算失败：缓存里的内容照样可以看，下一次探测再试。
     * 本地什么都没有又拉取失败时抛出失败的原因。
     */
    start(): Promise<void> {
        this.starting ??= (async () => {
            const generation = this.generation;
            await this.loadCache();
            // 载入缓存的时候登出了：到此为止
            if (generation !== this.generation) return;
            const upToDate = await this.pull();
            if (generation !== this.generation) return;
            if (!upToDate && !this.shown) throw this.lastError;
        })();
        return this.starting;
    }

    /** 探测一次：序号变了就拉取。上一次还没结束时等它结束。失败时什么都不做，下一次再试。 */
    async poll(): Promise<void> {
        if (!this.starting) return this.start().catch(() => undefined);
        await this.starting.catch(() => undefined);
        if (this.running) return void (await this.running);
        if (!this.state) return void (await this.pull());
        // 同时发起的探测只做一次
        this.probing ??= this.probe().finally(() => {
            this.probing = null;
        });
        return this.probing;
    }

    private async probe(): Promise<void> {
        const generation = this.generation;
        try {
            const head = await this.gateway.syncHead();
            if (generation !== this.generation || !this.state) return;
            const seq = this.seqOf(head);
            if (seq === null) return;
            if (head.epoch !== this.state.epoch || seq !== this.state.cursor) await this.pull();
        } catch {
            // 后台的探测，断网之类的失败不提示
        }
    }

    /** 登出，或者会话失效：清掉本地的元数据，回到没有开始的状态。 */
    async reset(): Promise<void> {
        this.generation += 1;
        this.starting = null;
        this.running = null;
        this.probing = null;
        this.state = null;
        this.shown = false;
        this.target.setReady(false);
        this.target.replaceNotes([]);
        await this.cache.clear().catch(() => undefined);
    }

    // ---------------------------------------------------------------- 内部

    private async loadCache(): Promise<void> {
        const generation = this.generation;
        const instanceId = this.target.instanceId();
        try {
            const saved = await this.cache.load();
            if (generation !== this.generation) return;
            if (saved.state && instanceId !== null && saved.state.instanceId === instanceId) {
                this.state = saved.state;
                this.target.replaceNotes(saved.notes);
                this.markShown();
                return;
            }
            // 是另一个实例留下的（同一个地址重新部署过），或者只写了一半：不能用
            if (saved.state || saved.notes.length > 0) await this.cache.clear();
        } catch {
            // 浏览器禁用了本地存储等：当作没有缓存，每次打开页面都从头拉取
        }
    }

    private markShown(): void {
        this.shown = true;
        this.target.setReady(true);
    }

    /** 拉取到与服务端一致为止。返回是否成功。同一时间只有一次在进行。 */
    private pull(): Promise<boolean> {
        if (this.running) return this.running;
        const run = this.pullOnce(this.generation).finally(() => {
            if (this.running === run) this.running = null;
        });
        this.running = run;
        return run;
    }

    private async pullOnce(generation: number): Promise<boolean> {
        const instanceId = this.target.instanceId();
        if (instanceId === null) return false;
        let restarted = false;
        try {
            for (let page = 0; page < MAX_PAGES; page++) {
                let changes: SyncChanges;
                try {
                    changes = await this.gateway.syncChanges(this.state?.cursor ?? 0);
                } catch (error) {
                    if (generation !== this.generation) return false;
                    // 游标失效：离开太久（墓碑已经回收），或者数据库被恢复过。丢掉本地的，从头来
                    const expired = isApiError(error) && error.code === 'cursor_expired';
                    if (!expired || restarted || !this.state) throw error;
                    await this.discard();
                    restarted = true;
                    continue;
                }
                if (generation !== this.generation) return false;
                // 纪元变了：数据库被恢复到过去的某个时间点，本地的内容可能比服务端还新，全部重来
                if (this.state && changes.epoch !== this.state.epoch) {
                    await this.discard();
                    restarted = true;
                    continue;
                }
                this.target.apply(changes);
                this.state = { instanceId, epoch: changes.epoch, cursor: changes.next_cursor };
                const removals = changes.deleted.filter((item) => item.type === 'note').map((item) => item.id);
                // 写不进本地存储不影响使用，只是下次打开页面要多拉一些
                await this.cache.apply(changes.notes, removals, this.state).catch(() => undefined);
                if (generation !== this.generation) return false;
                if (!changes.has_more) {
                    this.markShown();
                    return true;
                }
            }
            return false;
        } catch (error) {
            // 断网等：留到下一次探测
            if (generation === this.generation) this.lastError = error;
            return false;
        }
    }

    /** 丢掉本地的全部元数据。文件夹树也重新读一遍：本地可能留着服务端已经没有的文件夹。 */
    private async discard(): Promise<void> {
        this.state = null;
        this.shown = false;
        this.target.setReady(false);
        this.target.replaceNotes([]);
        await this.cache.clear().catch(() => undefined);
        await this.target.reloadFolders();
    }
}
