// 失败锁定的规则（docs/07-auth.md 第 8.2 节）：连续失败达到阈值后开始锁定，之后每次失败锁定时间翻倍，直到上限。
import { AppError } from '../errors';
import type { ThrottleRow } from '../repositories/throttle.repository';

export interface LockoutRule {
    threshold: number;
    baseLockMs: number;
    maxLockMs: number;
}

/** 这个桶此刻被锁着：抛出 423。 */
export function assertNotLocked(attempts: ThrottleRow | null, now: number, details: Record<string, unknown> = {}) {
    if (attempts?.locked_until && attempts.locked_until > now) {
        throw new AppError(423, 'locked_out', 'Too many failed attempts; try again later', {
            ...details,
            retry_after: Math.ceil((attempts.locked_until - now) / 1000),
        });
    }
}

/** 又失败了一次：新的失败次数，以及锁到什么时候（还没到阈值时为 null）。 */
export function afterFailure(
    attempts: ThrottleRow | null,
    rule: LockoutRule,
    now: number,
): { failCount: number; lockedUntil: number | null } {
    const failCount = (attempts?.fail_count ?? 0) + 1;
    const over = failCount - rule.threshold;
    const lockedUntil = over >= 0 ? now + Math.min(rule.baseLockMs * 2 ** over, rule.maxLockMs) : null;
    return { failCount, lockedUntil };
}
