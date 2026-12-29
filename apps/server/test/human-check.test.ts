// 人机验证（Turnstile）：主人在设置里开启；开启后主密码登录和重置主密码之前要先通过（docs/07-auth.md 第 8.5 节）。
// Cloudflare 的 siteverify 换成假的。
import { beforeEach, describe, expect, it } from 'vitest';
import { SESSION } from '../src/config';
import type { ErrorBody } from '../src/errors';
import { toBase64Url } from '../src/infra/crypto';
import { authValue, createClaimedApp, KDF, PASSWORD, resetDatabase } from './helpers';

const SITE_KEY = '0x4AAAAAAAtest-site-key';
const SECRET = '0x4AAAAAAAtest-secret-key';
const RESET_TOKEN = 'test-reset-token-0123456789abcdef';
const errorOf = async (res: Response) => ((await res.json()) as ErrorBody).error;

/** 假的 siteverify：按令牌决定结果。记下收到的请求 */
function fakeSiteverify() {
    const calls: { secret: string; response: string; remoteip: string | null }[] = [];
    const outbound = (async (_url: RequestInfo | URL, init?: RequestInit) => {
        const form = init?.body as FormData;
        const token = String(form.get('response'));
        calls.push({
            secret: String(form.get('secret')),
            response: token,
            remoteip: form.get('remoteip') as string | null,
        });
        if (token === 'down') throw new Error('网络断了');
        // 机密不对时 Cloudflare 一律说失败
        if (form.get('secret') !== SECRET)
            return Response.json({ success: false, 'error-codes': ['invalid-input-secret'] });
        const outcomes: Record<string, object> = {
            'settings-ok': { success: true, hostname: 'localhost', action: 'settings' },
            'login-ok': { success: true, hostname: 'localhost', action: 'login' },
            'recover-ok': { success: true, hostname: 'localhost', action: 'recover' },
            'other-host': { success: true, hostname: 'evil.example.com', action: 'login' },
        };
        return Response.json(outcomes[token] ?? { success: false, 'error-codes': ['invalid-input-response'] });
    }) as typeof fetch;
    return { outbound, calls };
}

type Claimed = Awaited<ReturnType<typeof createClaimedApp>>;
const enable = (t: Claimed, body: Record<string, unknown> = {}) =>
    t.send(
        'PUT',
        '/api/v1/instance/turnstile',
        { site_key: SITE_KEY, secret_key: SECRET, turnstile_token: 'settings-ok', ...body },
        { cookie: t.cookie },
    );
const login = (t: Claimed, token?: string, auth = PASSWORD) =>
    t.post(
        '/api/v1/auth/login',
        { login_auth: auth, device_name: 'x', client: 'web', ...(token ? { turnstile_token: token } : {}) },
        { 'CF-Connecting-IP': '203.0.113.9' },
    );
const siteKeyInMeta = async (t: Claimed) =>
    ((await (await t.request('/api/v1/meta')).json()) as { turnstile_site_key: string | null }).turnstile_site_key;

beforeEach(resetDatabase);

describe('人机验证的设置', () => {
    it('默认没开启：不校验，实例信息里没有站点密钥', async () => {
        const t = await createClaimedApp();
        expect(await siteKeyInMeta(t)).toBeNull();
        expect(await (await t.request('/api/v1/instance/turnstile', { headers: { cookie: t.cookie } })).json()).toEqual(
            {
                enabled: false,
                site_key: null,
            },
        );
        expect((await login(t)).status).toBe(200);
    });

    it('开启要当场通过一次挑战：令牌、机密、域名、action 有一样不对都不保存', async () => {
        const fake = fakeSiteverify();
        const t = await createClaimedApp({}, { outbound: fake.outbound });
        expect((await enable(t, { site_key: 'x' })).status).toBe(400);
        const wrongSecret = await enable(t, { secret_key: '0x4AAAAAAAwrong-secret' });
        expect(wrongSecret.status).toBe(400);
        expect(await errorOf(wrongSecret)).toMatchObject({ code: 'turnstile_failed', details: { reason: 'rejected' } });
        // 登录用的令牌不能拿来开启；域名不对也不行
        for (const token of ['login-ok', 'other-host']) {
            const res = await enable(t, { turnstile_token: token });
            expect(res.status, token).toBe(400);
            expect(await errorOf(res)).toMatchObject({ details: { reason: 'mismatch' } });
        }
        expect(await siteKeyInMeta(t)).toBeNull();

        const ok = await enable(t);
        expect(ok.status).toBe(200);
        expect(await ok.json()).toEqual({ enabled: true, site_key: SITE_KEY });
        // 实例信息里给出站点密钥；机密哪里都不返回
        const meta = await (await t.request('/api/v1/meta')).text();
        expect(JSON.parse(meta).turnstile_site_key).toBe(SITE_KEY);
        const status = await (await t.request('/api/v1/instance/turnstile', { headers: { cookie: t.cookie } })).text();
        const settings = await (await t.request('/api/v1/instance/settings', { headers: { cookie: t.cookie } })).text();
        for (const text of [meta, status, settings]) expect(text).not.toContain(SECRET);
    });

    it('开启、关闭都要最近再次验证过身份；关闭之后不再校验', async () => {
        const fake = fakeSiteverify();
        const t = await createClaimedApp({}, { outbound: fake.outbound });
        t.clock.advance(SESSION.reauthWindowMs + 1000);
        expect((await enable(t)).status).toBe(403);
        await t.post('/api/v1/auth/reauth', { login_auth: PASSWORD }, { cookie: t.cookie });
        expect((await enable(t)).status).toBe(200);
        expect((await login(t)).status).toBe(403);

        t.clock.advance(SESSION.reauthWindowMs + 1000);
        const denied = await t.send('DELETE', '/api/v1/instance/turnstile', {}, { cookie: t.cookie });
        expect(denied.status).toBe(403);
        await t.post('/api/v1/auth/reauth', { login_auth: PASSWORD }, { cookie: t.cookie });
        expect((await t.send('DELETE', '/api/v1/instance/turnstile', {}, { cookie: t.cookie })).status).toBe(204);
        expect(await siteKeyInMeta(t)).toBeNull();
        expect((await login(t)).status).toBe(200);
    });
});

describe('开启之后', () => {
    it('登录要带令牌，通过了才核对密码；送给 Cloudflare 的是这套机密和访问者的 IP', async () => {
        const fake = fakeSiteverify();
        const t = await createClaimedApp({}, { outbound: fake.outbound });
        await enable(t);
        const missing = await login(t);
        expect(missing.status).toBe(403);
        expect(await errorOf(missing)).toMatchObject({ code: 'turnstile_failed', details: { reason: 'missing' } });
        expect((await login(t, 'bad')).status).toBe(403);
        expect((await login(t, 'login-ok')).status).toBe(200);
        expect(fake.calls.at(-1)).toEqual({ secret: SECRET, response: 'login-ok', remoteip: '203.0.113.9' });
    });

    it('别的网站上拿到的令牌、重置用的令牌都不能拿来登录；没通过不计入密码的失败次数', async () => {
        const fake = fakeSiteverify();
        const t = await createClaimedApp({}, { outbound: fake.outbound });
        await enable(t);
        for (const token of ['other-host', 'recover-ok']) {
            const res = await login(t, token);
            expect(res.status, token).toBe(403);
            expect(await errorOf(res)).toMatchObject({ details: { reason: 'mismatch' } });
        }
        for (let i = 0; i < 8; i++) await login(t, 'bad', authValue(9));
        expect((await login(t, 'login-ok')).status).toBe(200);
    });

    it('问不到 Cloudflare 时拒绝（503 turnstile_unavailable），不放行', async () => {
        const fake = fakeSiteverify();
        const t = await createClaimedApp({}, { outbound: fake.outbound });
        await enable(t);
        const res = await login(t, 'down');
        expect(res.status).toBe(503);
        expect((await errorOf(res)).code).toBe('turnstile_unavailable');
    });

    it('重置主密码也要通过，令牌的 action 要是 recover', async () => {
        const fake = fakeSiteverify();
        const t = await createClaimedApp({}, { outbound: fake.outbound });
        await enable(t);
        const body = {
            reset_token: RESET_TOKEN,
            salt: toBase64Url(new Uint8Array(16).fill(5)),
            kdf: KDF,
            login_auth: authValue(33),
        };
        const recover = (extra: Record<string, unknown>) =>
            t.post('/api/v1/recover', { ...body, ...extra }, {}, { RESET_TOKEN });
        expect((await recover({})).status).toBe(403);
        expect((await recover({ turnstile_token: 'login-ok' })).status).toBe(403);
        expect((await recover({ turnstile_token: 'recover-ok' })).status).toBe(204);
    });
});
