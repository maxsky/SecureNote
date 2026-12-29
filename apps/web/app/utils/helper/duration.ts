// 把秒数写成给人看的时长，例如「1 分 5 秒」「约 3 小时」/「1 min 5 s」「about 3 h」，跟着界面语言。
// 用在「还要等多久」这类提示里，所以向上取整，宁可多说也不少说。
import { pickLocale } from './locale';

const MINUTE = 60;
const HOUR = 60 * MINUTE;

const UNITS = pickLocale({
    'zh-CN': {
        seconds: (s: number) => `${s} 秒`,
        minutes: (m: number) => `${m} 分钟`,
        minutesSeconds: (m: number, s: number) => `${m} 分 ${s} 秒`,
        hours: (h: number) => `约 ${h} 小时`,
        hoursMinutes: (h: number, m: number) => `约 ${h} 小时 ${m} 分钟`,
    },
    en: {
        seconds: (s: number) => `${s} s`,
        minutes: (m: number) => `${m} min`,
        minutesSeconds: (m: number, s: number) => `${m} min ${s} s`,
        hours: (h: number) => `about ${h} h`,
        hoursMinutes: (h: number, m: number) => `about ${h} h ${m} min`,
    },
});

export function formatWaitDuration(totalSeconds: number): string {
    const seconds = Math.max(1, Math.ceil(totalSeconds));
    if (seconds < MINUTE) return UNITS.seconds(seconds);
    if (seconds < HOUR) {
        const minutes = Math.floor(seconds / MINUTE);
        const rest = seconds % MINUTE;
        return rest === 0 ? UNITS.minutes(minutes) : UNITS.minutesSeconds(minutes, rest);
    }
    // 一小时以上不需要精确到秒
    const hours = Math.floor(seconds / HOUR);
    const minutes = Math.ceil((seconds % HOUR) / MINUTE);
    if (minutes === 0) return UNITS.hours(hours);
    if (minutes === 60) return UNITS.hours(hours + 1);
    return UNITS.hoursMinutes(hours, minutes);
}

const DAY_MS = 24 * 60 * 60 * 1000;

/** 下一个 UTC 零点（Unix 毫秒）。每日预算在这个时刻重置。 */
export function nextUtcMidnight(now: number): number {
    return (Math.floor(now / DAY_MS) + 1) * DAY_MS;
}
