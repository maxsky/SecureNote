// 把时间点写成界面上的说法。接口里的时间是 Unix 毫秒（和时区无关），换成「年-月-日 时:分」只在显示时进行：
// 默认按这台设备的时区；偏好 time_display 选了 utc 时按协调世界时，完整的时间后面带「UTC」（2026-12-14 定的）。
// 写进内容里的时间（冲突副本的标题、导出和备份的文件名）不走这里，照旧是本地时间。
import type { TimeDisplay } from '@securenote/api-contract';
import { ref } from 'vue';

const pad = (value: number): string => value.toString().padStart(2, '0');

/** 偏好 time_display，由偏好的仓库同步过来。是响应式的：切换之后，用到这里的界面跟着重画 */
const display = ref<TimeDisplay>('local');

export function setTimeDisplay(value: TimeDisplay): void {
    display.value = value;
}

interface Parts {
    year: number;
    month: number;
    day: number;
    hours: number;
    minutes: number;
}

function partsOf(timestamp: number): Parts {
    const date = new Date(timestamp);
    return display.value === 'utc'
        ? {
              year: date.getUTCFullYear(),
              month: date.getUTCMonth() + 1,
              day: date.getUTCDate(),
              hours: date.getUTCHours(),
              minutes: date.getUTCMinutes(),
          }
        : {
              year: date.getFullYear(),
              month: date.getMonth() + 1,
              day: date.getDate(),
              hours: date.getHours(),
              minutes: date.getMinutes(),
          };
}

/** 完整的时间：「年-月-日 时:分」，按 UTC 显示时后面带「UTC」 */
export function formatDateTime(timestamp: number): string {
    const p = partsOf(timestamp);
    const suffix = display.value === 'utc' ? ' UTC' : '';
    return `${p.year}-${pad(p.month)}-${pad(p.day)} ${pad(p.hours)}:${pad(p.minutes)}${suffix}`;
}

/**
 * 列表里的简短说法：今天的显示「时:分」，今年的显示「月-日」，更早的显示「年-月-日」。「今天」也按同样的时区算。
 * `now` 只为测试时固定「今天」。
 */
export function formatListTime(timestamp: number, now: number = Date.now()): string {
    const date = partsOf(timestamp);
    const today = partsOf(now);
    const sameYear = date.year === today.year;
    if (sameYear && date.month === today.month && date.day === today.day) {
        return `${pad(date.hours)}:${pad(date.minutes)}`;
    }
    const monthDay = `${pad(date.month)}-${pad(date.day)}`;
    return sameYear ? monthDay : `${date.year}-${monthDay}`;
}
