// 主人侧的分享：创建表单的换算和校验、列表里的说明、熔断状态的说明（docs/12-sharing.md 第 2、8 节）。
import type { Share, ShareBreaker } from '@securenote/api-contract';
import { describe, expect, it } from 'vitest';
import { ApiError } from '../app/features/shell/core/api';
import {
    defaultShareForm,
    describeHours,
    type ShareForm,
    toShareRequest,
    ttlHours,
} from '../app/features/shares/core/share-form';
import { SHARE_TEXT } from '../app/features/shares/core/texts';
import { describeShare, describeShareError } from '../app/features/shares/core/useShareDialog';
import {
    changedShareLimits,
    describeBreaker,
    toShareLimitInput,
    toShareRow,
} from '../app/features/shares/core/useSharesSection';
import { formatDateTime } from '../app/utils/helper/time';

const form = (fields: Partial<ShareForm> = {}): ShareForm => ({ ...defaultShareForm(), ...fields });

const share = (fields: Partial<Share> = {}): Share => ({
    id: 'AbCdEfGhIjKlMnOp',
    note_id: '0192f3a4-5b6c-7d8e-9f01-23456789abcd',
    note_title: '周报',
    has_password: false,
    expires_at: Date.UTC(2026, 11, 1, 4, 0),
    max_views: null,
    view_count: 3,
    requests_today: 7,
    exhausted: false,
    created_at: Date.UTC(2026, 10, 26, 4, 0),
    ...fields,
});

describe('有效期', () => {
    it('快捷选项：1 小时、24 小时、7 天、30 天', () => {
        expect(ttlHours(form({ preset: '1h' }))).toBe(1);
        expect(ttlHours(form({ preset: '24h' }))).toBe(24);
        expect(ttlHours(form({ preset: '7d' }))).toBe(168);
        expect(ttlHours(form({ preset: '30d' }))).toBe(720);
    });

    it('自定义：单位是小时或天，按整数算；没填或者小于 1 时不算数', () => {
        expect(ttlHours(form({ preset: 'custom', customValue: 5, customUnit: 'hours' }))).toBe(5);
        expect(ttlHours(form({ preset: 'custom', customValue: 3, customUnit: 'days' }))).toBe(72);
        expect(ttlHours(form({ preset: 'custom', customValue: 2.4, customUnit: 'days' }))).toBe(48);
        expect(ttlHours(form({ preset: 'custom', customValue: null }))).toBeNull();
        expect(ttlHours(form({ preset: 'custom', customValue: 0 }))).toBeNull();
    });

    it('小时数写成人话：整天的写成天', () => {
        expect(describeHours(2160)).toBe('90 天');
        expect(describeHours(24)).toBe('1 天');
        expect(describeHours(36)).toBe('36 小时');
        expect(describeHours(1)).toBe('1 小时');
    });
});

describe('创建分享的表单', () => {
    it('默认是 7 天、不设密码、不限次数', () => {
        expect(toShareRequest(defaultShareForm(), 2160)).toEqual({ ok: true, body: { expires_in_hours: 168 } });
    });

    it('密码和访问次数上限填了才提交', () => {
        const result = toShareRequest(form({ preset: '1h', password: '口令 12', maxViews: 20 }), null);
        expect(result).toEqual({ ok: true, body: { expires_in_hours: 1, password: '口令 12', max_views: 20 } });
    });

    it('有效期没填、超过最长有效期、密码太短：不提交，说明原因', () => {
        expect(toShareRequest(form({ preset: 'custom', customValue: null }), 2160)).toEqual({
            ok: false,
            message: SHARE_TEXT.errors.ttlRequired,
        });
        expect(toShareRequest(form({ preset: '30d' }), 48)).toEqual({ ok: false, message: '有效期最长 2 天。' });
        expect(toShareRequest(form({ password: 'abc' }), 2160)).toEqual({
            ok: false,
            message: SHARE_TEXT.errors.passwordTooShort,
        });
        // 密码的长度按字符算，不按字节算
        expect(toShareRequest(form({ password: '四个汉字' }), 2160).ok).toBe(true);
    });

    it('最长有效期还没读到时不拦，由服务端把关', () => {
        expect(toShareRequest(form({ preset: 'custom', customValue: 400, customUnit: 'days' }), null).ok).toBe(true);
    });
});

describe('创建失败的说明', () => {
    it('有效的分享数到了上限、分享已停用、有效期超出、笔记在回收站里', () => {
        expect(describeShareError(new ApiError('too_many_shares', 409, '', { max: 50 }))).toContain('50 个');
        expect(describeShareError(new ApiError('shares_disabled', 403, ''))).toBe(SHARE_TEXT.errors.disabled);
        expect(describeShareError(new ApiError('invalid_request', 400, '', { max_hours: 48 }))).toBe(
            '有效期最长 2 天。',
        );
        expect(describeShareError(new ApiError('invalid_request', 400, ''))).toBe(SHARE_TEXT.errors.inTrash);
    });

    it('别的错误用通用的说法', () => {
        const message = describeShareError(new ApiError('network_error', 0, ''));
        expect(message).not.toBe(SHARE_TEXT.errors.inTrash);
        expect(message.length).toBeGreaterThan(0);
    });
});

describe('列表里的一条分享', () => {
    it('笔记的分享面板：到期时间、有没有密码、访问次数', () => {
        const expires = formatDateTime(share().expires_at);
        expect(describeShare(share())).toBe(`${expires} 到期 · 无密码 · 已访问约 3 次`);
        expect(describeShare(share({ has_password: true, max_views: 10 }))).toBe(
            `${expires} 到期 · 有访问密码 · 已访问约 3 / 10 次`,
        );
        expect(describeShare(share({ max_views: 3, exhausted: true }))).toBe(
            `${expires} 到期 · 无密码 · 访问次数已到上限`,
        );
    });

    it('设置里的列表', () => {
        expect(toShareRow(share({ note_title: '', max_views: 10 }))).toEqual({
            id: 'AbCdEfGhIjKlMnOp',
            noteId: '0192f3a4-5b6c-7d8e-9f01-23456789abcd',
            title: '无标题',
            created: formatDateTime(share().created_at),
            expires: formatDateTime(share().expires_at),
            hasPassword: false,
            passwordLabel: '无',
            views: '3 / 10',
            exhausted: false,
            requestsToday: 7,
        });
        expect(toShareRow(share()).views).toBe('3');
    });
});

describe('熔断的状态', () => {
    const breaker = (fields: Partial<ShareBreaker> = {}): ShareBreaker => ({
        configured: true,
        ready: true,
        active: false,
        host: 'note.example.com',
        tripped_at: null,
        held_today: false,
        last_error: null,
        last_error_at: null,
        threshold: 5000,
        share_requests_today: 1234,
        ...fields,
    });

    it('没有配置 API 令牌', () => {
        expect(describeBreaker(breaker({ configured: false, ready: false }))).toEqual({ state: 'not_configured' });
    });

    it('配置了但规则还没建', () => {
        expect(describeBreaker(breaker({ ready: false }))).toEqual({ state: 'not_ready' });
    });

    it('已就绪：写明保护的域名、今天的请求数和阈值', () => {
        expect(describeBreaker(breaker())).toEqual({
            state: 'ready',
            summary: '已就绪：保护 note.example.com',
            threshold: '今日分享请求 1,234，达到 5,000 时触发',
            held: false,
        });
        expect(describeBreaker(breaker({ held_today: true }))).toMatchObject({ state: 'ready', held: true });
    });

    it('封禁中：写明什么时候触发的', () => {
        const trippedAt = Date.UTC(2026, 10, 26, 9, 30);
        const view = describeBreaker(breaker({ active: true, tripped_at: trippedAt }));
        expect(view.state).toBe('active');
        expect(view).toMatchObject({ summary: expect.stringContaining(formatDateTime(trippedAt)) });
    });
});

describe('分享的限额：最长有效期按天填，接口存小时', () => {
    const current = {
        daily_share_requests: 5_000,
        daily_requests_per_share: 500,
        max_active_shares: 50,
        share_max_ttl_hours: 90 * 24,
        share_breaker_threshold: 0,
    };
    const shown = { ...current, share_max_ttl_hours: 90 };

    it('显示成天，不是整天的进到整天', () => {
        expect(toShareLimitInput('share_max_ttl_hours', 90 * 24)).toBe(90);
        expect(toShareLimitInput('share_max_ttl_hours', 1)).toBe(1);
        expect(toShareLimitInput('share_max_ttl_hours', 36)).toBe(2);
        expect(toShareLimitInput('max_active_shares', 50)).toBe(50);
    });

    it('改过的才提交，换回小时', () => {
        expect(changedShareLimits(shown, current)).toEqual({});
        expect(changedShareLimits({ ...shown, share_max_ttl_hours: 30 }, current)).toEqual({
            share_max_ttl_hours: 720,
        });
        expect(changedShareLimits({ ...shown, max_active_shares: 10 }, current)).toEqual({ max_active_shares: 10 });
        expect(changedShareLimits({ ...shown, share_max_ttl_hours: null }, current)).toEqual({});
    });

    it('原值不是整天、没动过时不会被改掉', () => {
        const odd = { ...current, share_max_ttl_hours: 36 };
        expect(changedShareLimits({ ...shown, share_max_ttl_hours: 2 }, odd)).toEqual({});
    });
});
