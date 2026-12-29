// 设置页的纯逻辑：再次验证的流程、用量的进度条。
import type { Usage } from '@securenote/api-contract';
import { describe, expect, it, vi } from 'vitest';
import { createReauth, ReauthCancelledError, withReauth } from '../app/features/settings/core/reauth';
import {
    attachmentReleaseDays,
    formatBytes,
    formatFileSize,
    usageMeters,
} from '../app/features/settings/core/useSettingsSections';
import { SETTINGS_TEXT } from '../app/features/settings/core/texts';
import { ApiError, isWrongSecret } from '../app/features/shell/core/api';

const reauthRequired = () => new ApiError('reauth_required', 403, '');

describe('再次验证', () => {
    it('不需要再次验证时直接完成，不打扰用户', async () => {
        const prompt = vi.fn(async () => undefined);
        expect(await withReauth(async () => 'done', prompt)).toBe('done');
        expect(prompt).not.toHaveBeenCalled();
    });

    it('服务端要求再次验证：先验证，再把操作重做一次', async () => {
        const action = vi.fn().mockRejectedValueOnce(reauthRequired()).mockResolvedValueOnce('done');
        const prompt = vi.fn(async () => undefined);
        expect(await withReauth(action, prompt)).toBe('done');
        expect(prompt).toHaveBeenCalledOnce();
        expect(action).toHaveBeenCalledTimes(2);
    });

    it('别的错误原样抛出，不弹验证', async () => {
        const error = new ApiError('invalid_request', 400, '');
        const prompt = vi.fn(async () => undefined);
        await expect(withReauth(() => Promise.reject(error), prompt)).rejects.toBe(error);
        expect(prompt).not.toHaveBeenCalled();
    });

    it('用户取消验证：操作不重做', async () => {
        const action = vi.fn().mockRejectedValue(reauthRequired());
        await expect(withReauth(action, () => Promise.reject(new ReauthCancelledError()))).rejects.toBeInstanceOf(
            ReauthCancelledError,
        );
        expect(action).toHaveBeenCalledOnce();
    });

    describe('对话框', () => {
        const setup = (verify: (password: string) => Promise<void>) =>
            createReauth({ verify, describeError: () => '主密码不正确。' });

        it('验证成功后关闭，等着的操作继续', async () => {
            const verify = vi.fn(async () => undefined);
            const reauth = setup(verify);
            const action = vi.fn().mockRejectedValueOnce(reauthRequired()).mockResolvedValueOnce('done');
            const result = reauth.guard(action);
            await vi.waitFor(() => expect(reauth.dialog.show).toBe(true));

            reauth.dialog.password = '我的主密码';
            await reauth.submit();
            expect(verify).toHaveBeenCalledWith('我的主密码');
            expect(reauth.dialog.show).toBe(false);
            // 密码用完就清掉，不留在界面的状态里
            expect(reauth.dialog.password).toBe('');
            expect(await result).toBe('done');
        });

        it('空着不提交：不派生、不发请求（不会记一次失败），提示要输入', async () => {
            const verify = vi.fn(async () => undefined);
            const reauth = setup(verify);
            void reauth.guard(vi.fn().mockRejectedValueOnce(reauthRequired()).mockResolvedValueOnce('done'));
            await vi.waitFor(() => expect(reauth.dialog.show).toBe(true));

            await reauth.submit();
            expect(verify).not.toHaveBeenCalled();
            expect(reauth.dialog).toMatchObject({ show: true, error: SETTINGS_TEXT.reauth.passwordRequired });
            // 空白也是口令的一部分，不裁剪：只有空格时照常提交
            reauth.dialog.password = ' ';
            await reauth.submit();
            expect(verify).toHaveBeenCalledWith(' ');
        });

        it('密码不对：对话框留着，显示原因，可以再试', async () => {
            const verify = vi
                .fn()
                .mockRejectedValueOnce(new ApiError('invalid_credentials', 401, ''))
                .mockResolvedValue(undefined);
            const reauth = setup(verify);
            const result = reauth.guard(vi.fn().mockRejectedValueOnce(reauthRequired()).mockResolvedValueOnce('done'));
            await vi.waitFor(() => expect(reauth.dialog.show).toBe(true));

            reauth.dialog.password = '错的';
            await reauth.submit();
            expect(reauth.dialog).toMatchObject({ show: true, error: '主密码不正确。', password: '' });

            reauth.dialog.password = '对的';
            await reauth.submit();
            expect(await result).toBe('done');
        });

        it('断网、服务器出错：输入的密码留着，联网后直接再点（D44）；被锁定时清空', async () => {
            const verify = vi
                .fn()
                .mockRejectedValueOnce(new ApiError('network_error', 0, ''))
                .mockRejectedValueOnce(new ApiError('internal_error', 500, ''))
                .mockRejectedValueOnce(new ApiError('locked_out', 423, ''))
                .mockResolvedValue(undefined);
            const reauth = setup(verify);
            const result = reauth.guard(vi.fn().mockRejectedValueOnce(reauthRequired()).mockResolvedValueOnce('done'));
            await vi.waitFor(() => expect(reauth.dialog.show).toBe(true));

            reauth.dialog.password = '我的主密码';
            await reauth.submit();
            expect(reauth.dialog).toMatchObject({ show: true, password: '我的主密码' });
            await reauth.submit();
            expect(reauth.dialog).toMatchObject({ show: true, password: '我的主密码' });
            await reauth.submit();
            expect(reauth.dialog).toMatchObject({ show: true, password: '' });

            reauth.dialog.password = '我的主密码';
            await reauth.submit();
            expect(await result).toBe('done');
        });

        it('取消：等着的操作以「已取消」结束', async () => {
            const reauth = setup(async () => undefined);
            const result = reauth.guard(() => Promise.reject(reauthRequired()));
            await vi.waitFor(() => expect(reauth.dialog.show).toBe(true));
            reauth.cancel();
            await expect(result).rejects.toBeInstanceOf(ReauthCancelledError);
            expect(reauth.dialog.show).toBe(false);
        });
    });
});

describe('输密码失败之后清不清空输入框（isWrongSecret，D44）', () => {
    it('密码不对、被锁定时清空；断网、服务器出错、限流和其它错误时留着', () => {
        expect(isWrongSecret(new ApiError('invalid_credentials', 401, ''))).toBe(true);
        expect(isWrongSecret(new ApiError('locked_out', 423, ''))).toBe(true);
        for (const error of [
            new ApiError('network_error', 0, ''),
            new ApiError('internal_error', 500, ''),
            new ApiError('rate_limited', 429, ''),
            new Error('其它'),
        ]) {
            expect(isWrongSecret(error)).toBe(false);
        }
    });
});

describe('用量的进度条', () => {
    const usage = (today: Partial<Usage['today']>): Usage => ({
        day: '2026-11-26',
        state: 'normal',
        resets_at: 0,
        today: { requests: 0, share_requests: 0, rows_read: 0, rows_written: 0, anon_writes: 0, ...today },
        budgets: {
            daily_requests: 80_000,
            daily_rows_written: 80_000,
            daily_rows_read: 4_000_000,
            daily_anon_writes: 2_000,
            daily_share_requests: 5_000,
        },
        cloudflare_limits: { requests: 100_000, rows_read: 5_000_000, rows_written: 100_000 },
        database: { bytes: null, warn_bytes: 400_000_000, max_bytes: 480_000_000 },
        storage: { enabled: false, used_bytes: 0, reserved_bytes: 0, quota_bytes: 0 },
        shares: { active: 0, max_active: 50 },
        history: [],
    });

    it('按预算算百分比，并同时写出 Cloudflare 的上限', () => {
        const [requests, written, read] = usageMeters(
            usage({ requests: 20_000, rows_written: 8_000, rows_read: 400_000 }),
        );
        expect(requests).toMatchObject({ percentage: 25, status: 'success' });
        expect(requests!.detail).toBe('20,000 / 预算 80,000（Cloudflare 上限 100,000）');
        expect(written).toMatchObject({ percentage: 10, status: 'success' });
        expect(read).toMatchObject({ percentage: 10, status: 'success' });
    });

    it('达到预算的 80% 是警告，用完是错误，百分比不超过 100', () => {
        const [requests, written] = usageMeters(usage({ requests: 64_000, rows_written: 95_000 }));
        expect(requests).toMatchObject({ percentage: 80, status: 'warning' });
        expect(written).toMatchObject({ percentage: 100, status: 'error' });
    });

    it('字节数写成给人看的大小', () => {
        expect(formatBytes(1_500)).toBe('1.5 KB');
        expect(formatBytes(127_000)).toBe('127 KB');
        expect(formatBytes(480_000_000)).toBe('480.0 MB');
        expect(formatBytes(9_500_000_000)).toBe('9.50 GB');
        // 附件按 1024 进位
        expect(formatFileSize(5 * 1024 ** 3)).toBe('5.00 GB');
        expect(formatFileSize(1536 * 1024)).toBe('1.5 MB');
        expect(formatFileSize(512)).toBe('0.5 KB');
    });
});

describe('删掉的附件多久才腾出空间', () => {
    it('默认（附件随备份保留，每 7 天一份，保留 3 份）：最长约三周', () => {
        expect(attachmentReleaseDays({ interval_days: 7, keep: 3, retain_attachments: true })).toEqual({
            days: 21,
            retained: true,
        });
    });

    it('备份的周期和份数变了，跟着变', () => {
        expect(attachmentReleaseDays({ interval_days: 1, keep: 30, retain_attachments: true }).days).toBe(30);
        // 再短也不会短于「一天宽限 + 七天恢复窗口」
        expect(attachmentReleaseDays({ interval_days: 1, keep: 1, retain_attachments: true }).days).toBe(8);
    });

    it('关掉「附件随备份保留」：约 8 天', () => {
        expect(attachmentReleaseDays({ interval_days: 7, keep: 3, retain_attachments: false })).toEqual({
            days: 8,
            retained: false,
        });
    });
});
