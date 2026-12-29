import { env } from 'cloudflare:workers';
import { beforeEach, describe, expect, it } from 'vitest';
import { SESSION, THROTTLE } from '../src/config';
import type { Env } from '../src/env';
import type { ErrorBody } from '../src/errors';
import { toBase64Url } from '../src/infra/crypto';
import { authValue, createClaimedApp, KDF, PASSWORD, resetDatabase } from './helpers';

const db = (env as unknown as Env).DB;
const errorCode = async (res: Response) => ((await res.json()) as ErrorBody).error.code;

const NEW_PASSWORD = authValue(42);
const NEW_SALT = toBase64Url(new Uint8Array(16).fill(9));
const RESET_TOKEN = 'test-reset-token-0123456789abcdef';

const newPassword = (over: Record<string, unknown> = {}) => ({
    current_login_auth: PASSWORD,
    salt: NEW_SALT,
    kdf: KDF,
    login_auth: NEW_PASSWORD,
    ...over,
});
const loginBody = (loginAuth: string, client = 'web') => ({ login_auth: loginAuth, device_name: 'x', client });

type Claimed = Awaited<ReturnType<typeof createClaimedApp>>;
const login = (t: Claimed, loginAuth: string) => t.post('/api/v1/auth/login', loginBody(loginAuth));

beforeEach(resetDatabase);

describe('修改主密码', () => {
    const change = (t: Claimed, body: unknown) => t.send('PUT', '/api/v1/auth/password', body, { cookie: t.cookie });

    it('改完之后新密码可用，旧密码不可用，盐也换了', async () => {
        const t = await createClaimedApp();
        expect((await change(t, newPassword())).status).toBe(204);
        expect((await login(t, PASSWORD)).status).toBe(401);
        expect((await login(t, NEW_PASSWORD)).status).toBe(200);
        const params = (await (await t.request('/api/v1/auth/params')).json()) as { salt: string };
        expect(params.salt).toBe(NEW_SALT);
    });

    it('别的会话被吊销，当前会话保留', async () => {
        const t = await createClaimedApp();
        const other = await t.post('/api/v1/auth/login', loginBody(PASSWORD, 'app'));
        const { token } = (await other.json()) as { token: string };
        await change(t, newPassword());
        expect(
            (await t.request('/api/v1/auth/session', { headers: { authorization: `Bearer ${token}` } })).status,
        ).toBe(401);
        expect((await t.request('/api/v1/auth/session', { headers: { cookie: t.cookie } })).status).toBe(200);
    });

    it('每次都要当前的主密码：只有登录态（哪怕刚刚再次验证过）不够', async () => {
        const t = await createClaimedApp();
        const { current_login_auth: _current, ...withoutCurrent } = newPassword();
        expect((await change(t, withoutCurrent)).status).toBe(400);
        const wrong = await change(t, newPassword({ current_login_auth: authValue(7) }));
        expect(wrong.status).toBe(401);
        expect(await errorCode(wrong)).toBe('invalid_credentials');
        expect((await login(t, PASSWORD)).status).toBe(200);
        expect((await login(t, NEW_PASSWORD)).status).toBe(401);
    });

    it('不要求最近再次验证过：当前密码本身就是验证', async () => {
        const t = await createClaimedApp();
        t.clock.advance(SESSION.reauthWindowMs + 1000);
        expect((await change(t, newPassword())).status).toBe(204);
        expect((await login(t, NEW_PASSWORD)).status).toBe(200);
    });

    it('当前密码试错次数过多时锁定（和再次验证共用计数），对了也要等', async () => {
        const t = await createClaimedApp();
        for (let i = 0; i < THROTTLE.threshold; i++) {
            await change(t, newPassword({ current_login_auth: authValue(7) }));
        }
        const locked = await change(t, newPassword());
        expect(locked.status).toBe(423);
        expect(await errorCode(locked)).toBe('locked_out');
        expect((await login(t, NEW_PASSWORD)).status).toBe(401);
    });

    it('未登录不能改', async () => {
        const t = await createClaimedApp();
        const res = await t.send('PUT', '/api/v1/auth/password', newPassword());
        expect(res.status).toBe(401);
    });

    it('KDF 参数低于下限时拒绝', async () => {
        const t = await createClaimedApp();
        const res = await change(t, newPassword({ kdf: { ...KDF, iterations: 1 } }));
        expect(res.status).toBe(400);
        expect((await login(t, PASSWORD)).status).toBe(200);
    });

    // 客户端对参数有上限，超过的它自己会拒绝计算。这样的参数一旦存进来，主人就再也登录不了
    it.each([
        ['内存超过 1 GiB', { memory_kib: 1024 * 1024 + 1 }],
        ['迭代超过 64 次', { iterations: 65 }],
        ['并行度不是 1', { parallelism: 2 }],
    ])('KDF 参数%s时拒绝', async (_label, over) => {
        const t = await createClaimedApp();
        const res = await change(t, newPassword({ kdf: { ...KDF, ...over } }));
        expect(res.status).toBe(400);
        expect((await login(t, PASSWORD)).status).toBe(200);
    });

    it('KDF 参数正好在上限时接受', async () => {
        const t = await createClaimedApp();
        const res = await change(t, newPassword({ kdf: { ...KDF, memory_kib: 1024 * 1024, iterations: 64 } }));
        expect(res.status).toBe(204);
    });
});

describe('用 RESET_TOKEN 重置主密码', () => {
    const recover = (t: Claimed, body: unknown, bindings: Partial<Env> = { RESET_TOKEN }) =>
        t.post('/api/v1/recover', body, {}, bindings);

    it('重置后新密码可用，所有会话作废', async () => {
        const t = await createClaimedApp();
        const res = await recover(t, { reset_token: RESET_TOKEN, ...newPassword() });
        expect(res.status).toBe(204);
        expect((await t.request('/api/v1/auth/session', { headers: { cookie: t.cookie } })).status).toBe(401);
        expect((await login(t, PASSWORD)).status).toBe(401);
        expect((await login(t, NEW_PASSWORD)).status).toBe(200);
    });

    it('重置密钥不对时拒绝，原密码和会话不受影响', async () => {
        const t = await createClaimedApp();
        const res = await recover(t, { reset_token: 'wrong-reset-token-0123456789abc', ...newPassword() });
        expect(res.status).toBe(401);
        expect(await errorCode(res)).toBe('invalid_credentials');
        expect((await t.request('/api/v1/auth/session', { headers: { cookie: t.cookie } })).status).toBe(200);
        expect((await login(t, PASSWORD)).status).toBe(200);
    });

    it.each([
        ['没有配置', undefined],
        ['太短', 'short'],
        ['仍是占位值', 'replace-with-a-random-reset-token'],
    ])('RESET_TOKEN %s时一律拒绝', async (_label, value) => {
        const t = await createClaimedApp();
        const res = await recover(t, { reset_token: value || 'x', ...newPassword() }, { RESET_TOKEN: value });
        expect(res.status).toBe(503);
        expect(await errorCode(res)).toBe('not_configured');
        expect((await login(t, PASSWORD)).status).toBe(200);
    });

    it('同一个 RESET_TOKEN 只能用一次', async () => {
        const t = await createClaimedApp();
        expect((await recover(t, { reset_token: RESET_TOKEN, ...newPassword() })).status).toBe(204);
        // 有人拿着同一个令牌想再改一次
        const again = await recover(t, { reset_token: RESET_TOKEN, ...newPassword({ login_auth: authValue(77) }) });
        expect(again.status).toBe(409);
        expect((await login(t, NEW_PASSWORD)).status).toBe(200);
        expect((await login(t, authValue(77))).status).toBe(401);
    });

    it('用过的 RESET_TOKEN 再次提交时什么也不改：会话和登录锁定都保持原样', async () => {
        const t = await createClaimedApp();
        await recover(t, { reset_token: RESET_TOKEN, ...newPassword() });
        const again = await login(t, NEW_PASSWORD);
        const cookie = (again.headers.get('set-cookie') ?? '').split(';')[0] ?? '';
        for (let i = 0; i < THROTTLE.threshold; i++) await login(t, authValue(9));
        expect((await login(t, NEW_PASSWORD)).status).toBe(423);

        const reused = await recover(t, { reset_token: RESET_TOKEN, ...newPassword() });
        expect(reused.status).toBe(409);
        // 重置之后登录得到的会话还在，登录锁定也没有被解除
        expect((await t.request('/api/v1/auth/session', { headers: { cookie } })).status).toBe(200);
        expect((await login(t, NEW_PASSWORD)).status).toBe(423);
    });

    it('没有任何会话时，重置同样会解除登录锁定', async () => {
        const t = await createClaimedApp();
        await t.post('/api/v1/auth/logout', {}, { cookie: t.cookie });
        for (let i = 0; i < THROTTLE.threshold; i++) await login(t, authValue(9));
        expect((await login(t, PASSWORD)).status).toBe(423);
        expect((await recover(t, { reset_token: RESET_TOKEN, ...newPassword() })).status).toBe(204);
        expect((await login(t, NEW_PASSWORD)).status).toBe(200);
    });

    it('换一个新的 RESET_TOKEN 可以再次重置', async () => {
        const t = await createClaimedApp();
        await recover(t, { reset_token: RESET_TOKEN, ...newPassword() });
        const second = 'another-reset-token-0123456789abcd';
        const res = await recover(
            t,
            { reset_token: second, ...newPassword({ login_auth: authValue(77) }) },
            { RESET_TOKEN: second },
        );
        expect(res.status).toBe(204);
        expect((await login(t, authValue(77))).status).toBe(200);
    });

    it('重置会解除登录的失败锁定', async () => {
        const t = await createClaimedApp();
        for (let i = 0; i < THROTTLE.threshold; i++) await login(t, authValue(9));
        expect((await login(t, PASSWORD)).status).toBe(423);
        await recover(t, { reset_token: RESET_TOKEN, ...newPassword() });
        expect((await login(t, NEW_PASSWORD)).status).toBe(200);
    });

    it('数据库里不保存 RESET_TOKEN 本身', async () => {
        const t = await createClaimedApp();
        await recover(t, { reset_token: RESET_TOKEN, ...newPassword() });
        const row = await db.prepare(`SELECT reset_token_used FROM instance`).first<{ reset_token_used: string }>();
        expect(row?.reset_token_used).toBeTruthy();
        expect(row?.reset_token_used).not.toBe(RESET_TOKEN);
    });

    it('实例未认领时返回 404', async () => {
        const { createTestApp } = await import('./helpers');
        const t = createTestApp({ RESET_TOKEN });
        const res = await t.post('/api/v1/recover', { reset_token: RESET_TOKEN, ...newPassword() });
        expect(res.status).toBe(404);
    });

    it('写保护期间仍然可以重置', async () => {
        const t = await createClaimedApp();
        const day = new Date(t.clock.now()).toISOString().slice(0, 10);
        await db
            .prepare(
                `INSERT INTO usage_daily (day, rows_written) VALUES (?1, 80000) ON CONFLICT (day) DO UPDATE SET rows_written = 80000`,
            )
            .bind(day)
            .run();
        expect((await recover(t, { reset_token: RESET_TOKEN, ...newPassword() })).status).toBe(204);
    });
});
