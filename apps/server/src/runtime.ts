// 跨请求保留在 Worker 实例内存里的状态：用量的累计，以及实例信息的短时缓存。
//
// 这些状态不在 Worker 实例之间共享，所以用量统计是近似的，汇总有最长约一分钟的延迟。
// 设计上默认预算留了 20% 的余量，正是为此（docs/03-quota-budget.md 第 7.4 节）。
import type { UsageDelta, UsageRow } from './repositories/usage.repository';

const EMPTY_USAGE: UsageRow = { requests: 0, share_requests: 0, rows_read: 0, rows_written: 0, anon_writes: 0 };

export interface UsageStore {
    read(day: string): Promise<UsageRow | null>;
    add(day: string, delta: UsageDelta): Promise<void>;
}

export interface UsageTrackerOptions {
    /** 累计值最多多久落库一次 */
    flushIntervalMs?: number;
    /** 当日用量最多多久从数据库刷新一次 */
    refreshIntervalMs?: number;
}

/**
 * 用量统计。
 * 每个请求结束时把它的请求数和读写行数记到内存里；内存里的累计值最多每分钟写回数据库一次。
 * 这样统计本身每天最多写一千四百多行，而不是每个请求写一次。
 */
export class UsageTracker {
    private pendingDay = '';
    private pending: Required<UsageDelta> = {
        requests: 0,
        shareRequests: 0,
        rowsRead: 0,
        rowsWritten: 0,
        anonWrites: 0,
    };
    private lastFlushAt = 0;
    private snapshot: { day: string; row: UsageRow; fetchedAt: number } | null = null;
    private readonly flushIntervalMs: number;
    private readonly refreshIntervalMs: number;

    /** 最近一次查询返回的数据库大小（字节）。还没有查询过时为 null。 */
    databaseBytes: number | null = null;

    constructor(options: UsageTrackerOptions = {}) {
        this.flushIntervalMs = options.flushIntervalMs ?? 60_000;
        this.refreshIntervalMs = options.refreshIntervalMs ?? 60_000;
    }

    /** 记下一个请求的用量。跨过 UTC 零点时，前一天还没落库的部分会在下一次落库时写到前一天。 */
    record(day: string, delta: UsageDelta): void {
        if (this.pendingDay !== day) {
            // 换日：旧的累计值留给 flush 处理，这里不能直接丢弃
            if (this.pendingDay !== '' && this.hasPending())
                this.carried.push({ day: this.pendingDay, delta: this.pending });
            this.pendingDay = day;
            this.pending = { requests: 0, shareRequests: 0, rowsRead: 0, rowsWritten: 0, anonWrites: 0 };
        }
        this.pending.requests += delta.requests ?? 0;
        this.pending.shareRequests += delta.shareRequests ?? 0;
        this.pending.rowsRead += delta.rowsRead ?? 0;
        this.pending.rowsWritten += delta.rowsWritten ?? 0;
        this.pending.anonWrites += delta.anonWrites ?? 0;
    }

    private readonly carried: { day: string; delta: Required<UsageDelta> }[] = [];

    private hasPending(): boolean {
        const p = this.pending;
        return p.requests + p.shareRequests + p.rowsRead + p.rowsWritten + p.anonWrites > 0;
    }

    shouldFlush(now: number): boolean {
        return (this.hasPending() || this.carried.length > 0) && now - this.lastFlushAt >= this.flushIntervalMs;
    }

    /** 把内存里的累计值写回数据库。 */
    async flush(store: UsageStore, now: number): Promise<void> {
        const batches = [...this.carried.splice(0)];
        if (this.hasPending()) batches.push({ day: this.pendingDay, delta: this.pending });
        this.pending = { requests: 0, shareRequests: 0, rowsRead: 0, rowsWritten: 0, anonWrites: 0 };
        this.lastFlushAt = now;
        for (let i = 0; i < batches.length; i++) {
            const { day, delta } = batches[i]!;
            try {
                await store.add(day, delta);
            } catch (err) {
                // 写不进去的部分放回去，下一次落库时再写，不能丢
                this.carried.push(...batches.slice(i));
                throw err;
            }
            // 已落库的部分并入快照，避免在下一次刷新前被漏算
            if (this.snapshot?.day === day) {
                const row = this.snapshot.row;
                row.requests += delta.requests;
                row.share_requests += delta.shareRequests;
                row.rows_read += delta.rowsRead;
                row.rows_written += delta.rowsWritten;
                row.anon_writes += delta.anonWrites;
            }
        }
    }

    /** 还在内存里、没有落库的各天用量之和中属于某一天的部分。 */
    private unflushed(day: string): Required<UsageDelta> {
        const sum = { requests: 0, shareRequests: 0, rowsRead: 0, rowsWritten: 0, anonWrites: 0 };
        const parts = this.carried.filter((c) => c.day === day).map((c) => c.delta);
        if (this.pendingDay === day) parts.push(this.pending);
        for (const p of parts) {
            sum.requests += p.requests;
            sum.shareRequests += p.shareRequests;
            sum.rowsRead += p.rowsRead;
            sum.rowsWritten += p.rowsWritten;
            sum.anonWrites += p.anonWrites;
        }
        return sum;
    }

    /** 当天的用量：数据库里的值（短时缓存）加上内存里还没落库的部分。 */
    async current(store: UsageStore, day: string, now: number): Promise<UsageRow> {
        if (!this.snapshot || this.snapshot.day !== day || now - this.snapshot.fetchedAt >= this.refreshIntervalMs) {
            this.snapshot = { day, row: { ...((await store.read(day)) ?? EMPTY_USAGE) }, fetchedAt: now };
        }
        const base = this.snapshot.row;
        const p = this.unflushed(day);
        return {
            requests: base.requests + p.requests,
            share_requests: base.share_requests + p.shareRequests,
            rows_read: base.rows_read + p.rowsRead,
            rows_written: base.rows_written + p.rowsWritten,
            anon_writes: base.anon_writes + p.anonWrites,
        };
    }
}

/**
 * 分享的近似计数，只在这个 Worker 实例的内存里（docs/12-sharing.md 第 2.2 节）：
 * - 每个分享当天的请求数。不落库，换了实例就从零开始，所以「单个分享每日请求上限」是近似的。
 * - 还没落库的访问次数。和用量一起最多每分钟写回一次，匿名访问因此不会逐次写数据库。
 */
export class ShareTracker {
    private day = '';
    private readonly requests = new Map<string, number>();
    private readonly views = new Map<string, number>();

    /** 上一次尝试触发熔断的时间。触发要调用 Cloudflare 的接口，不能每个请求都试一次 */
    breakerAttemptAt = 0;

    private roll(day: string): void {
        if (this.day === day) return;
        this.day = day;
        this.requests.clear();
    }

    /** 这个分享今天已经有多少个请求（按这个实例看到的算）。 */
    requestsOf(day: string, id: string): number {
        this.roll(day);
        return this.requests.get(id) ?? 0;
    }

    /** 记下这个分享的一个请求。只对确实存在的分享调用，这样表的大小不会超过分享的个数。 */
    hit(day: string, id: string): void {
        this.roll(day);
        this.requests.set(id, (this.requests.get(id) ?? 0) + 1);
    }

    /** 记下一次成功的访问（读到了正文）。 */
    view(id: string): void {
        this.views.set(id, (this.views.get(id) ?? 0) + 1);
    }

    /** 这个分享还没落库的访问次数。 */
    pendingViews(id: string): number {
        return this.views.get(id) ?? 0;
    }

    hasPendingViews(): boolean {
        return this.views.size > 0;
    }

    /** 取出最多 max 个分享的待落库次数。取出的部分从内存里拿掉，落库失败时用 putBackViews 放回来。 */
    takeViews(max: number): [string, number][] {
        const taken: [string, number][] = [];
        for (const entry of this.views) {
            if (taken.length >= max) break;
            taken.push(entry);
        }
        for (const [id] of taken) this.views.delete(id);
        return taken;
    }

    putBackViews(entries: readonly (readonly [string, number])[]): void {
        for (const [id, views] of entries) this.views.set(id, (this.views.get(id) ?? 0) + views);
    }

    /** 分享被撤销之后，它的计数不用留着了。 */
    forget(id: string): void {
        this.requests.delete(id);
        this.views.delete(id);
    }
}

/** 缓存里的实例信息。只在实例已认领时缓存。 */
export interface CachedInstance {
    instance_id: string;
    canonical_origin: string;
    settings: string;
}

/**
 * 一个应用实例的运行时状态。正式运行时每个 Worker 实例只有一份；测试里每个应用各建一份。
 */
export class Runtime {
    readonly usage: UsageTracker;
    readonly shares = new ShareTracker();
    private instance: { value: CachedInstance; fetchedAt: number } | null = null;
    private readonly instanceTtlMs: number;

    constructor(options: UsageTrackerOptions & { instanceTtlMs?: number } = {}) {
        this.usage = new UsageTracker(options);
        this.instanceTtlMs = options.instanceTtlMs ?? 30_000;
    }

    /**
     * 实例信息，带短时缓存。规范源检查和写保护每个请求都要用到它，缓存后不必每次读库。
     * 未认领时不缓存，这样认领一完成，所有请求立刻能看到。
     */
    async getInstance(load: () => Promise<CachedInstance | null>, now: number): Promise<CachedInstance | null> {
        if (this.instance && now - this.instance.fetchedAt < this.instanceTtlMs) return this.instance.value;
        const value = await load();
        this.instance = value ? { value, fetchedAt: now } : null;
        return value;
    }

    /** 认领、修改设置、修改规范源之后调用，让下一个请求重新读取。 */
    invalidateInstance(): void {
        this.instance = null;
    }
}
