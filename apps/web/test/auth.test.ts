// 认领与登录的流程、表单校验和错误提示。接口和口令派生都用假的实现替换。
import type { AuthParams, SessionGrant } from '@securenote/api-contract';
import { DEFAULT_KDF_PARAMS, fromBase64Url, WeakKdfParamsError } from '@securenote/crypto/lite';
import { describe, expect, it, vi } from 'vitest';
import {
    type AuthDeps,
    type AuthGateway,
    type AuthStage,
    claimInstance,
    loginWithPassword,
    resetMasterPassword,
} from '../app/features/auth/core/auth.service';
import { KdfFailedError } from '../app/features/auth/core/kdf.protocol';
import { describeAuthError } from '../app/features/auth/core/texts';
import { validateLoginForm, validateRecoverForm, validateSetupForm } from '../app/features/auth/core/validation';
import { ApiError, CLIENT_ERROR } from '../app/features/shell/core/api';

const GRANT: SessionGrant = {
    token: null,
    device_token: null,
    session: {
        id: 'session-1',
        kind: 'web',
        device_name: 'Chrome · Windows',
        created_at: 1,
        last_seen_at: 1,
        expires_at: 2,
        current: true,
        locked: false,
    },
};

function fakeDeps(overrides: Pick<Partial<AuthGateway>, 'getParams' | 'login'> = {}) {
    const stages: AuthStage[] = [];
    const gateway = {
        setup: vi.fn<AuthGateway['setup']>(async () => GRANT),
        getParams: vi.fn<AuthGateway['getParams']>(async () => ({
            salt: 'AAECAwQFBgcICQoLDA0ODw',
            kdf: { ...DEFAULT_KDF_PARAMS },
        })),
        login: vi.fn<AuthGateway['login']>(async () => GRANT),
        getSession: vi.fn<AuthGateway['getSession']>(async () => GRANT.session),
        reauth: vi.fn<AuthGateway['reauth']>(async () => undefined),
        logout: vi.fn<AuthGateway['logout']>(async () => undefined),
        recover: vi.fn<AuthGateway['recover']>(async () => undefined),
    };
    if (overrides.getParams) gateway.getParams.mockImplementation(overrides.getParams);
    if (overrides.login) gateway.login.mockImplementation(overrides.login);
    const deriveLoginAuth = vi.fn<AuthDeps['deriveLoginAuth']>(async (password, salt) => `auth(${password},${salt})`);
    const deps: AuthDeps = { gateway, deriveLoginAuth, onStage: (stage) => stages.push(stage) };
    return { deps, gateway, deriveLoginAuth, stages };
}

describe('claimInstance', () => {
    it('本地生成盐，用默认参数派生，以 web 客户端的身份提交；带上选好的语言', async () => {
        const { deps, gateway, deriveLoginAuth, stages } = fakeDeps();
        const session = await claimInstance(deps, {
            setupToken: 'token',
            password: '主密码',
            deviceName: 'Chrome · Windows',
            language: 'en',
        });

        expect(session).toEqual(GRANT.session);
        const body = gateway.setup.mock.calls[0]![0];
        expect(fromBase64Url(body.salt)).toHaveLength(16);
        expect(body).toEqual({
            setup_token: 'token',
            salt: body.salt,
            kdf: { alg: 'argon2id', memory_kib: 65536, iterations: 3, parallelism: 1 },
            login_auth: `auth(主密码,${body.salt})`,
            device_name: 'Chrome · Windows',
            client: 'web',
            language: 'en',
        });
        expect(deriveLoginAuth).toHaveBeenCalledWith('主密码', body.salt, body.kdf);
        expect(stages).toEqual(['deriving', 'requesting']);
    });

    it('每次认领用新的盐', async () => {
        const { deps, gateway } = fakeDeps();
        const input = { setupToken: 'token', password: 'password', deviceName: 'd', language: 'zh-CN' as const };
        await claimInstance(deps, input);
        await claimInstance(deps, input);
        expect(gateway.setup.mock.calls[0]![0].salt).not.toBe(gateway.setup.mock.calls[1]![0].salt);
    });

    it('主密码不出现在请求里', async () => {
        const { deps, gateway } = fakeDeps();
        deps.deriveLoginAuth = async () => 'derived';
        await claimInstance(deps, {
            setupToken: 'token',
            password: 'my-master-password',
            deviceName: 'd',
            language: 'zh-CN',
        });
        expect(JSON.stringify(gateway.setup.mock.calls[0]![0])).not.toContain('my-master-password');
    });
});

describe('loginWithPassword', () => {
    it('先取参数，再派生，再登录', async () => {
        const { deps, gateway, deriveLoginAuth, stages } = fakeDeps();
        const session = await loginWithPassword(deps, { password: '主密码', deviceName: 'Chrome · Windows' });

        expect(session).toEqual(GRANT.session);
        expect(deriveLoginAuth).toHaveBeenCalledWith('主密码', 'AAECAwQFBgcICQoLDA0ODw', DEFAULT_KDF_PARAMS);
        expect(gateway.login).toHaveBeenCalledWith({
            login_auth: 'auth(主密码,AAECAwQFBgcICQoLDA0ODw)',
            device_name: 'Chrome · Windows',
            client: 'web',
        });
        expect(stages).toEqual(['requesting', 'deriving', 'requesting']);
    });

    it.each<[string, AuthParams['kdf']]>([
        ['内存低于下限', { ...DEFAULT_KDF_PARAMS, memory_kib: 1024 }],
        ['迭代次数低于下限', { ...DEFAULT_KDF_PARAMS, iterations: 1 }],
    ])('服务端下发的参数过弱（%s）时拒绝：不派生，也不发登录请求', async (_name, kdf) => {
        const { deps, gateway, deriveLoginAuth } = fakeDeps({
            getParams: async () => ({ salt: 'AAECAwQFBgcICQoLDA0ODw', kdf }),
        });
        await expect(loginWithPassword(deps, { password: 'password', deviceName: 'd' })).rejects.toThrow(
            WeakKdfParamsError,
        );
        expect(deriveLoginAuth).not.toHaveBeenCalled();
        expect(gateway.login).not.toHaveBeenCalled();
    });

    it('接口的错误原样抛出，由界面按错误码处理', async () => {
        const error = new ApiError('invalid_credentials', 401, '密码不正确');
        const { deps } = fakeDeps({ login: async () => Promise.reject(error) });
        await expect(loginWithPassword(deps, { password: 'password', deviceName: 'd' })).rejects.toBe(error);
    });
});

describe('resetMasterPassword', () => {
    it('本地生成新的盐，用默认参数派生，连同重置密钥一起提交', async () => {
        const { deps, gateway, deriveLoginAuth, stages } = fakeDeps();
        await resetMasterPassword(deps, { resetToken: 'reset-token', password: '新主密码' });

        const body = gateway.recover.mock.calls[0]![0];
        expect(fromBase64Url(body.salt)).toHaveLength(16);
        expect(body).toEqual({
            reset_token: 'reset-token',
            salt: body.salt,
            kdf: { alg: 'argon2id', memory_kib: 65536, iterations: 3, parallelism: 1 },
            login_auth: `auth(新主密码,${body.salt})`,
        });
        expect(deriveLoginAuth).toHaveBeenCalledWith('新主密码', body.salt, body.kdf);
        expect(stages).toEqual(['deriving', 'requesting']);
    });

    it('新主密码不出现在请求里', async () => {
        const { deps, gateway } = fakeDeps();
        deps.deriveLoginAuth = async () => 'derived';
        await resetMasterPassword(deps, { resetToken: 'reset-token', password: 'my-new-master-password' });
        expect(JSON.stringify(gateway.recover.mock.calls[0]![0])).not.toContain('my-new-master-password');
    });

    it.each([
        ['重置密钥不对', new ApiError('invalid_credentials', 401, ''), '重置密钥不正确'],
        ['重置密钥已经用过', new ApiError('conflict', 409, ''), '已用过'],
        ['服务端没有配置重置密钥', new ApiError('not_configured', 503, ''), 'RESET_TOKEN 未配置'],
        ['实例还没有认领', new ApiError('not_found', 404, ''), '还没有被认领'],
    ])('%s时给出对应的说明', (_name, error, expected) => {
        expect(describeAuthError(error, 'recover')).toContain(expected);
    });
});

describe('重置表单的校验', () => {
    const valid = { resetToken: 'reset-token', password: '12345678', passwordConfirm: '12345678' };

    it('填写完整时没有问题', () => {
        expect(validateRecoverForm(valid)).toEqual({});
    });

    it('重置密钥不能为空，只有空白也不行', () => {
        expect(validateRecoverForm({ ...valid, resetToken: '  ' }).resetToken).toBe('请输入重置密钥');
    });

    it('新主密码的规则与认领时相同', () => {
        expect(validateRecoverForm({ ...valid, password: '1234567', passwordConfirm: '1234567' }).password).toContain(
            '至少',
        );
        expect(validateRecoverForm({ ...valid, passwordConfirm: '87654321' }).passwordConfirm).toBe(
            '两次输入的主密码不一致',
        );
    });
});

describe('表单校验', () => {
    const valid = { setupToken: 'token', password: '12345678', passwordConfirm: '12345678' };

    it('填写完整时没有问题', () => {
        expect(validateSetupForm(valid)).toEqual({});
        expect(validateLoginForm({ password: 'x' })).toEqual({});
    });

    it('认领密钥不能为空，只有空白也不行', () => {
        expect(validateSetupForm({ ...valid, setupToken: '   ' }).setupToken).toBe('请输入认领密钥');
    });

    it('主密码至少 8 个字符，按字符而不是按编码单元计', () => {
        expect(validateSetupForm({ ...valid, password: '1234567', passwordConfirm: '1234567' }).password).toContain(
            '至少',
        );
        expect(
            validateSetupForm({ ...valid, password: '一二三四五六七八', passwordConfirm: '一二三四五六七八' }),
        ).toEqual({});
        // 四个表情符号是 8 个 UTF-16 编码单元，但只有 4 个字符
        expect(validateSetupForm({ ...valid, password: '🔐🔐🔐🔐', passwordConfirm: '🔐🔐🔐🔐' }).password).toContain(
            '至少',
        );
    });

    it('两次输入要一致', () => {
        expect(validateSetupForm({ ...valid, passwordConfirm: '12345679' }).passwordConfirm).toBe(
            '两次输入的主密码不一致',
        );
        expect(validateSetupForm({ ...valid, passwordConfirm: '' }).passwordConfirm).toBe('请再输入一遍主密码');
    });

    it('登录时主密码不能为空', () => {
        expect(validateLoginForm({ password: '' }).password).toBe('请输入主密码');
    });
});

describe('错误提示', () => {
    const api = (code: string, status = 400, details: Record<string, unknown> = {}) =>
        new ApiError(code, status, '仅用于调试的说明', details);

    it('凭据不对：认领时说认领密钥，登录时说主密码', () => {
        expect(describeAuthError(api('invalid_credentials', 401), 'setup')).toBe('认领密钥不正确。');
        expect(describeAuthError(api('invalid_credentials', 401), 'login')).toBe('主密码不正确。');
    });

    it('锁定时说明还要等多久', () => {
        expect(describeAuthError(api('locked_out', 423, { retry_after: 65 }), 'login')).toBe(
            '失败次数过多，请1 分 5 秒后再试。',
        );
        expect(describeAuthError(api('locked_out', 423), 'login')).toBe('失败次数过多，请稍后再试。');
    });

    it.each([
        ['rate_limited', '操作太频繁'],
        ['login_disabled', '今日的密码登录已暂停'],
        ['already_claimed', '已被认领'],
        ['not_configured', 'INSTANCE_SECRET'],
        [CLIENT_ERROR.network, '连接服务器失败'],
        [CLIENT_ERROR.unexpected, '响应异常'],
        ['wrong_origin', '规范地址'],
    ])('%s', (code, expected) => {
        expect(describeAuthError(api(code), 'setup')).toContain(expected);
    });

    it('认领时机密没配置：说清哪几种情况、去哪里改；登录时是通用的说法', () => {
        const message = describeAuthError(api('not_configured', 503), 'setup');
        for (const part of ['SETUP_TOKEN', '占位文字', '设置 → 运行时变量和密钥', '刷新'])
            expect(message).toContain(part);
        expect(describeAuthError(api('not_configured', 503), 'login')).not.toContain('占位文字');
    });

    it('登录时的 not_found 表示实例还没有认领', () => {
        expect(describeAuthError(api('not_found', 404), 'login')).toBe('这个实例还没有被认领。');
    });

    it('不认识的错误码也有提示，并带上错误码', () => {
        expect(describeAuthError(api('some_future_code'), 'login')).toBe('操作失败（some_future_code），请稍后重试。');
    });

    it('从不显示服务端的调试信息', () => {
        for (const code of ['invalid_credentials', 'locked_out', 'rate_limited', 'some_future_code']) {
            expect(describeAuthError(api(code), 'login')).not.toContain('仅用于调试的说明');
        }
    });

    it('口令派生相关的错误', () => {
        expect(describeAuthError(new WeakKdfParamsError({ ...DEFAULT_KDF_PARAMS, memory_kib: 8 }), 'login')).toContain(
            '低于安全下限',
        );
        expect(describeAuthError(new KdfFailedError('out of memory'), 'login')).toContain('密钥派生失败');
    });

    it('其它异常给出通用的提示', () => {
        expect(describeAuthError(new Error('boom'), 'login')).toBe('发生意外错误，请刷新页面后重试。');
    });
});
