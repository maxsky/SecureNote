import { describe, expect, it } from 'vitest';
import type { UsageDelta, UsageRow } from '../src/repositories/usage.repository';
import { Runtime, type UsageStore, UsageTracker } from '../src/runtime';
import { resolveLimits, validateLimitPatch } from '../src/settings';
import type { Env } from '../src/env';

/** 内存里的用量存储，记录每次读写，方便断言落库的次数。 */
function memoryStore() {
    const rows = new Map<string, UsageRow>();
    const calls = { read: 0, add: 0 };
    const store: UsageStore = {
        read: async (day) => {
            calls.read++;
            return rows.get(day) ?? null;
        },
        add: async (day, delta: UsageDelta) => {
            calls.add++;
            const row = rows.get(day) ?? {
                requests: 0,
                share_requests: 0,
                rows_read: 0,
                rows_written: 0,
                anon_writes: 0,
            };
            row.requests += delta.requests ?? 0;
            row.share_requests += delta.shareRequests ?? 0;
            row.rows_read += delta.rowsRead ?? 0;
            row.rows_written += delta.rowsWritten ?? 0;
            row.anon_writes += delta.anonWrites ?? 0;
            rows.set(day, row);
        },
    };
    return { store, rows, calls };
}

const MINUTE = 60_000;

describe('用量统计', () => {
    it('一分钟内的多个请求只落库一次', async () => {
        const { store, rows, calls } = memoryStore();
        const tracker = new UsageTracker();
        let now = 10 * MINUTE;
        for (let i = 0; i < 50; i++) {
            tracker.record('2026-11-26', { requests: 1, rowsRead: 2, rowsWritten: 1 });
            if (tracker.shouldFlush(now)) await tracker.flush(store, now);
            now += 1000;
        }
        // 50 个请求跨了不到一分钟：第一次立刻落库，其余的攒着
        expect(calls.add).toBe(1);
        now += MINUTE;
        expect(tracker.shouldFlush(now)).toBe(true);
        await tracker.flush(store, now);
        expect(calls.add).toBe(2);
        expect(rows.get('2026-11-26')).toMatchObject({ requests: 50, rows_read: 100, rows_written: 50 });
    });

    it('没有新的用量时不落库', () => {
        const tracker = new UsageTracker();
        expect(tracker.shouldFlush(10 * MINUTE)).toBe(false);
    });

    it('当日用量 = 数据库里的值 + 内存里还没落库的部分', async () => {
        const { store } = memoryStore();
        await store.add('2026-11-26', { requests: 100, rowsWritten: 40 });
        const tracker = new UsageTracker();
        tracker.record('2026-11-26', { requests: 3, rowsWritten: 7 });
        const current = await tracker.current(store, '2026-11-26', 10 * MINUTE);
        expect(current).toMatchObject({ requests: 103, rows_written: 47 });
    });

    it('当日用量有短时缓存，不会每次都读库', async () => {
        const { store, calls } = memoryStore();
        const tracker = new UsageTracker();
        let now = 10 * MINUTE;
        for (let i = 0; i < 20; i++) {
            await tracker.current(store, '2026-11-26', now);
            now += 1000;
        }
        expect(calls.read).toBe(1);
        await tracker.current(store, '2026-11-26', now + MINUTE);
        expect(calls.read).toBe(2);
    });

    it('落库之后再读当日用量，不会把刚落库的部分漏掉或重复计算', async () => {
        const { store } = memoryStore();
        const tracker = new UsageTracker();
        const now = 10 * MINUTE;
        await tracker.current(store, '2026-11-26', now);
        tracker.record('2026-11-26', { requests: 5 });
        await tracker.flush(store, now);
        tracker.record('2026-11-26', { requests: 2 });
        // 缓存还没过期：5（已落库，并入了快照）+ 2（内存里）
        expect((await tracker.current(store, '2026-11-26', now + 1000)).requests).toBe(7);
    });

    it('落库失败时累计值不丢，下一次落库时补上', async () => {
        const { store, rows } = memoryStore();
        let broken = true;
        const flaky: UsageStore = {
            read: store.read,
            add: async (day, delta) => {
                if (broken) throw new Error('D1 暂时不可用');
                await store.add(day, delta);
            },
        };
        const tracker = new UsageTracker();
        tracker.record('2026-11-26', { requests: 5, rowsWritten: 3 });
        await expect(tracker.flush(flaky, 10 * MINUTE)).rejects.toThrow();
        // 失败期间，当日用量里仍然算着这部分
        expect((await tracker.current(flaky, '2026-11-26', 10 * MINUTE)).requests).toBe(5);

        broken = false;
        tracker.record('2026-11-26', { requests: 1 });
        expect(tracker.shouldFlush(11 * MINUTE)).toBe(true);
        await tracker.flush(flaky, 11 * MINUTE);
        expect(rows.get('2026-11-26')).toMatchObject({ requests: 6, rows_written: 3 });
    });

    it('跨过 UTC 零点时，前一天没落库的部分仍然记在前一天', async () => {
        const { store, rows } = memoryStore();
        const tracker = new UsageTracker();
        tracker.record('2026-11-26', { requests: 4 });
        tracker.record('2026-11-27', { requests: 1 });
        await tracker.flush(store, 10 * MINUTE);
        expect(rows.get('2026-11-26')?.requests).toBe(4);
        expect(rows.get('2026-11-27')?.requests).toBe(1);
        // 新的一天从零开始算
        expect((await tracker.current(store, '2026-11-27', 10 * MINUTE)).requests).toBe(1);
    });
});

describe('实例信息的缓存', () => {
    const instance = { instance_id: 'i', canonical_origin: 'https://note.example.com', settings: '{}' };

    it('已认领的实例在有效期内只读一次库', async () => {
        const runtime = new Runtime();
        let loads = 0;
        const load = async () => {
            loads++;
            return instance;
        };
        await runtime.getInstance(load, 0);
        await runtime.getInstance(load, 10_000);
        expect(loads).toBe(1);
        await runtime.getInstance(load, 31_000);
        expect(loads).toBe(2);
    });

    it('未认领时不缓存，认领一完成就能读到', async () => {
        const runtime = new Runtime();
        let claimed = false;
        const load = async () => (claimed ? instance : null);
        expect(await runtime.getInstance(load, 0)).toBeNull();
        claimed = true;
        expect(await runtime.getInstance(load, 1)).toEqual(instance);
    });

    it('修改之后可以让缓存立刻失效', async () => {
        const runtime = new Runtime();
        let origin = 'https://a.example';
        const load = async () => ({ ...instance, canonical_origin: origin });
        await runtime.getInstance(load, 0);
        origin = 'https://b.example';
        runtime.invalidateInstance();
        expect((await runtime.getInstance(load, 1))?.canonical_origin).toBe('https://b.example');
    });
});

describe('限额的解析', () => {
    const env = {} as Env;

    it('没有设置时全部取默认值', () => {
        expect(resolveLimits(null, env)).toMatchObject({ daily_requests: 80_000, allow_video_upload: true });
    });

    it('设置损坏时全部回到默认值，不抛错', () => {
        expect(resolveLimits('{not json', env).daily_requests).toBe(80_000);
        expect(resolveLimits('"a string"', env).daily_requests).toBe(80_000);
    });

    it('类型不对的值取默认值，超出范围的收回到范围内', () => {
        const limits = resolveLimits(
            JSON.stringify({
                limits: { daily_requests: 'many', daily_rows_written: 9_999_999, trash_retention_days: 0 },
            }),
            env,
        );
        expect(limits.daily_requests).toBe(80_000);
        expect(limits.daily_rows_written).toBe(100_000);
        expect(limits.trash_retention_days).toBe(1);
    });

    it('小数和非整数被拒绝', () => {
        expect(validateLimitPatch({ daily_requests: 50_000.5 }, env)).toHaveLength(1);
    });

    it('封顶值不是合法数字时当作没有封顶', () => {
        const limits = resolveLimits(null, { LIMIT_MAX_DAILY_REQUESTS: 'abc' } as Env);
        expect(limits.daily_requests).toBe(80_000);
    });
});
