// 闲置自动锁屏的规则（app/features/lock/core/idle-lock.ts，docs/07-auth.md 第 6.1 节）：
// 离开很久回来时先锁、不把计时清零；同一个浏览器的标签页共用最后操作时间；开着自动锁屏时有操作告诉服务端（D39）。
import { describe, expect, it } from 'vitest';
import { IdleLock, REPORT_EVERY_MS, SHARE_EVERY_MS } from '../app/features/lock/core/idle-lock';

const MINUTE = 60_000;

/** 一个浏览器：几个标签页共用同一份 localStorage 和时钟 */
function browser() {
    let now = 1_000_000;
    let shared: number | null = null;
    const writes: number[] = [];
    return {
        advance: (ms: number) => (now += ms),
        writes,
        tab(options: { limit?: number } = {}) {
            const locks: number[] = [];
            /** 告诉服务端的时间；delivered 为假时是断网，没送到 */
            const reports: number[] = [];
            const network = { delivered: true };
            let locked = false;
            const idle = new IdleLock({
                now: () => now,
                limit: () => options.limit ?? 5 * MINUTE,
                active: () => !locked,
                lock: () => {
                    locked = true;
                    locks.push(now);
                },
                readShared: () => shared,
                writeShared: (at) => {
                    shared = at;
                    writes.push(at);
                },
                report: () => {
                    reports.push(now);
                    return Promise.resolve(network.delivered);
                },
            });
            // 插件里读到偏好之后调用
            idle.opened();
            return { idle, locks, reports, network, unlock: () => (locked = false) };
        },
    };
}

describe('闲置自动锁屏', () => {
    it('页面开着、一直没有操作：到点的那次检查锁上；之前的检查不锁', () => {
        const b = browser();
        const { idle, locks } = b.tab();
        b.advance(4 * MINUTE);
        expect(idle.check()).toBe(false);
        b.advance(MINUTE);
        expect(idle.check()).toBe(true);
        expect(locks).toHaveLength(1);
    });

    it('有操作就从那时重新计时', () => {
        const b = browser();
        const { idle, locks } = b.tab();
        b.advance(4 * MINUTE);
        idle.activity();
        b.advance(4 * MINUTE);
        expect(idle.check()).toBe(false);
        b.advance(MINUTE);
        expect(idle.check()).toBe(true);
        expect(locks).toHaveLength(1);
    });

    it('页面在后台、定时检查一直没跑（手机切走、标签页被冻结、电脑休眠）：回来后的第一下操作先锁，不算操作', () => {
        const b = browser();
        const { idle, locks } = b.tab();
        b.advance(60 * MINUTE);
        idle.activity();
        expect(locks).toHaveLength(1);
        // 锁着时的操作（输入主密码）照常记下，解锁之后从那时算
        idle.activity();
        expect(locks).toHaveLength(1);
        expect(idle.lastActivity()).toBe(1_000_000 + 60 * MINUTE);
    });

    it('回到前台时按实际过去的时间判断：超时就锁，没超时不锁、也不算操作', () => {
        const b = browser();
        const { idle, locks } = b.tab();
        b.advance(3 * MINUTE);
        expect(idle.check()).toBe(false);
        const before = idle.lastActivity();
        b.advance(3 * MINUTE);
        expect(idle.check()).toBe(true);
        expect(locks).toHaveLength(1);
        expect(idle.lastActivity()).toBe(before);
    });

    it('几个标签页共用最后操作时间：一直在 A 里操作，放在后台的 B 不会到点锁屏', () => {
        const b = browser();
        const a = b.tab();
        const background = b.tab();
        for (let i = 0; i < 20; i++) {
            b.advance(MINUTE);
            a.idle.activity();
            expect(background.idle.check()).toBe(false);
        }
        expect(background.locks).toHaveLength(0);
        // 两边都没人动了：满 5 分钟后，先检查到的那个锁上
        b.advance(5 * MINUTE);
        expect(background.idle.check()).toBe(true);
    });

    it('B 被冻结了很久，期间一直在 A 里操作：回到 B 时不锁', () => {
        const b = browser();
        const a = b.tab();
        const frozen = b.tab();
        for (let i = 0; i < 30; i++) {
            b.advance(MINUTE);
            a.idle.activity();
        }
        b.advance(10_000);
        expect(frozen.idle.check()).toBe(false);
        frozen.idle.activity();
        expect(frozen.locks).toHaveLength(0);
    });

    it('解锁算一次操作，马上告诉别的标签页：锁屏期间没有记下操作（Passkey、密码管理器填好就点）也不会一解锁又被锁上', () => {
        const b = browser();
        const page = b.tab();
        b.advance(6 * MINUTE);
        expect(page.idle.check()).toBe(true);
        b.advance(1_000);
        page.unlock();
        page.idle.unlocked();
        expect(page.idle.check()).toBe(false);
        expect(b.writes.at(-1)).toBe(1_000_000 + 6 * MINUTE + 1_000);
        // 别的标签页收到解锁后重新载入：接着这个时间算，不锁
        expect(b.tab().locks).toHaveLength(0);
    });

    it('没开自动锁、已经锁着时什么都不做', () => {
        const b = browser();
        const off = b.tab({ limit: 0 });
        b.advance(24 * 60 * MINUTE);
        expect(off.idle.check()).toBe(false);
        off.idle.activity();
        expect(off.locks).toHaveLength(0);

        const once = b.tab();
        b.advance(10 * MINUTE);
        expect(once.idle.check()).toBe(true);
        expect(once.idle.check()).toBe(false);
        expect(once.locks).toHaveLength(1);
    });

    it('打开页面（刷新、重新进入、新开标签页）也算一次操作，但先判断：锁屏 10 分钟时每 5 分钟刷新一次不锁，闲置超过 10 分钟再刷新就锁', () => {
        const b = browser();
        const limit = 10 * MINUTE;
        b.tab({ limit });
        for (let i = 0; i < 6; i++) {
            b.advance(5 * MINUTE);
            expect(b.tab({ limit }).locks).toHaveLength(0);
        }
        // 闲置 11 分钟后刷新（手机浏览器把回收了的标签页重新载入、离开后新开标签页都是这样）
        b.advance(11 * MINUTE);
        const reloaded = b.tab({ limit });
        expect(reloaded.locks).toHaveLength(1);
        // 在锁屏上输入主密码（锁着时的操作照常记下），解锁；之后新开标签页不锁
        reloaded.idle.activity();
        reloaded.unlock();
        expect(reloaded.idle.check()).toBe(false);
        b.advance(MINUTE);
        expect(b.tab({ limit }).locks).toHaveLength(0);
    });

    it('本机没有记下过（第一次用、清过网站数据）：从打开时算起；共用的时间最多每几秒写一次', () => {
        const b = browser();
        const { idle } = b.tab();
        expect(b.writes).toEqual([1_000_000]);
        for (let i = 0; i < 10; i++) {
            b.advance(500);
            idle.activity();
        }
        // 5 秒里操作了 10 次，只在满 5 秒时写了一次
        expect(b.writes).toEqual([1_000_000, 1_000_000 + SHARE_EVERY_MS]);
        expect(idle.lastActivity()).toBe(1_000_000 + 5_000);
    });
});

describe('告诉服务端有操作（D39）', () => {
    /** 等报告的结果回来（断网时把「已经报过」撤回） */
    const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

    it('开着自动锁屏：打开页面报一次，之后有操作时最多每 2 分钟报一次，操作很密也一样', () => {
        const b = browser();
        const { idle, reports } = b.tab();
        expect(reports).toEqual([1_000_000]);
        for (let i = 0; i < 30; i++) {
            b.advance(10_000);
            idle.activity();
        }
        // 5 分钟里操作了 30 次：只在满 2 分钟、4 分钟时各报一次
        expect(reports).toEqual([1_000_000, 1_000_000 + REPORT_EVERY_MS, 1_000_000 + 2 * REPORT_EVERY_MS]);
    });

    it('定时检查、回到前台的判断不算操作，不报；没开自动锁屏时一次都不报', () => {
        const b = browser();
        const { idle, reports } = b.tab();
        b.advance(3 * MINUTE);
        expect(idle.check()).toBe(false);
        expect(reports).toHaveLength(1);

        const off = b.tab({ limit: 0 });
        b.advance(3 * MINUTE);
        off.idle.activity();
        expect(off.reports).toHaveLength(0);
    });

    it('没送到（断网）：下一下操作再报，不用等 2 分钟', async () => {
        const b = browser();
        const { idle, reports, network } = b.tab();
        b.advance(3 * MINUTE);
        network.delivered = false;
        idle.activity();
        await settle();
        network.delivered = true;
        b.advance(10_000);
        idle.activity();
        expect(reports).toEqual([1_000_000, 1_000_000 + 3 * MINUTE, 1_000_000 + 3 * MINUTE + 10_000]);
    });

    it('锁着时的操作（输入主密码）不报；解锁由服务端记为一次操作，之后从解锁时起算 2 分钟', () => {
        const b = browser();
        const page = b.tab();
        b.advance(6 * MINUTE);
        expect(page.idle.check()).toBe(true);
        page.idle.activity();
        expect(page.reports).toEqual([1_000_000]);

        page.unlock();
        page.idle.unlocked();
        b.advance(MINUTE);
        page.idle.activity();
        expect(page.reports).toEqual([1_000_000]);
        b.advance(MINUTE);
        page.idle.activity();
        expect(page.reports).toEqual([1_000_000, 1_000_000 + 8 * MINUTE]);
    });
});
