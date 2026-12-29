/**
 * 当前时间的来源。业务代码不直接调用 Date.now()，而是通过它取时间，测试时可以替换。
 * 返回值一律是 UTC 的 Unix 毫秒（docs/08-data-model.md 第 1.1 节）。
 */
export interface Clock {
    now(): number;
}

export const systemClock: Clock = {
    now: () => Date.now(),
};

/** UTC 日期，格式 YYYY-MM-DD。每日用量按它分桶。 */
export const utcDay = (ms: number): string => new Date(ms).toISOString().slice(0, 10);

/** 距离下一个 UTC 零点还有多少秒（向上取整）。每日的额度、预算都在这个时刻重置 */
export function secondsUntilNextUtcDay(now: number): number {
    const day = 24 * 60 * 60 * 1000;
    return Math.ceil((Math.floor(now / day) * day + day - now) / 1000);
}
