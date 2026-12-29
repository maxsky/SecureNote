// 创建分享的表单：有效期的换算和校验。纯函数，不碰界面。
import type { CreateShareRequest } from '@securenote/api-contract';
import { SHARE_TEXT } from './texts';
import { pickLocale } from '../../../utils/helper/locale';

export type TtlPreset = '1h' | '24h' | '7d' | '30d' | 'custom';
export type TtlUnit = 'hours' | 'days';

/** 界面上的快捷选项（docs/12-sharing.md 第 2 节）。 */
export const TTL_PRESETS: readonly { key: Exclude<TtlPreset, 'custom'>; hours: number }[] = [
    { key: '1h', hours: 1 },
    { key: '24h', hours: 24 },
    { key: '7d', hours: 7 * 24 },
    { key: '30d', hours: 30 * 24 },
];

export const PASSWORD_MIN_LENGTH = 4;

export interface ShareForm {
    preset: TtlPreset;
    /** 选了「自定义」时的数值和单位 */
    customValue: number | null;
    customUnit: TtlUnit;
    /** 空字符串表示不设密码 */
    password: string;
    /** null 表示不限 */
    maxViews: number | null;
}

export const defaultShareForm = (): ShareForm => ({
    preset: '7d',
    customValue: 3,
    customUnit: 'days',
    password: '',
    maxViews: null,
});

/** 表单选的有效期是多少小时。「自定义」没填时返回 null。 */
export function ttlHours(form: Pick<ShareForm, 'preset' | 'customValue' | 'customUnit'>): number | null {
    if (form.preset !== 'custom') return TTL_PRESETS.find((preset) => preset.key === form.preset)?.hours ?? null;
    if (form.customValue === null || !Number.isFinite(form.customValue) || form.customValue < 1) return null;
    return Math.round(form.customValue) * (form.customUnit === 'days' ? 24 : 1);
}

const HOURS_TEXT = pickLocale({
    'zh-CN': { days: (n: number) => `${n} 天`, hours: (n: number) => `${n} 小时` },
    en: {
        days: (n: number) => `${n} day${n === 1 ? '' : 's'}`,
        hours: (n: number) => `${n} hour${n === 1 ? '' : 's'}`,
    },
});

/** 把小时数写成人话：整天的写成天，其余写成小时。 */
export function describeHours(hours: number): string {
    return hours % 24 === 0 ? HOURS_TEXT.days(hours / 24) : HOURS_TEXT.hours(hours);
}

/**
 * 校验表单，得到要提交的内容。maxTtlHours 是设置里的「分享最长有效期」，还没读到时传 null（由服务端把关）。
 */
export function toShareRequest(
    form: ShareForm,
    maxTtlHours: number | null,
): { ok: true; body: CreateShareRequest } | { ok: false; message: string } {
    const text = SHARE_TEXT.errors;
    const hours = ttlHours(form);
    if (hours === null) return { ok: false, message: text.ttlRequired };
    if (maxTtlHours !== null && hours > maxTtlHours) {
        return { ok: false, message: text.ttlTooLong(describeHours(maxTtlHours)) };
    }
    if (form.password !== '' && [...form.password].length < PASSWORD_MIN_LENGTH) {
        return { ok: false, message: text.passwordTooShort };
    }
    return {
        ok: true,
        body: {
            expires_in_hours: hours,
            ...(form.password !== '' ? { password: form.password } : {}),
            ...(form.maxViews !== null && form.maxViews >= 1 ? { max_views: Math.round(form.maxViews) } : {}),
        },
    };
}
