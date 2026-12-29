// 色调（core/tone.ts）换成 Vant 的写法：标签的 type 里 error 叫 danger、info 叫 primary；进度条要的是颜色。
import type { Tone } from '../core/tone';

export type VantTagType = 'default' | 'primary' | 'success' | 'warning' | 'danger';

const TAG_TYPE: Record<Tone, VantTagType> = {
    default: 'default',
    info: 'primary',
    success: 'success',
    warning: 'warning',
    error: 'danger',
};

const COLOR: Record<Tone, string> = {
    default: 'var(--van-text-color-2)',
    info: 'var(--van-primary-color)',
    success: 'var(--van-success-color)',
    warning: 'var(--van-warning-color)',
    error: 'var(--van-danger-color)',
};

export const tagType = (tone: Tone): VantTagType => TAG_TYPE[tone];
export const toneColor = (tone: Tone): string => COLOR[tone];
