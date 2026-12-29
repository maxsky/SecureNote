// Passkey：登记、登录、再次验证、解锁私密笔记本（docs/07-auth.md 第 5 节）。
//
// 认证器是 test/soft-authenticator.ts 里手写的软件认证器；真实浏览器在端到端测试里验证。
import { beforeEach, describe, expect, it } from 'vitest';
import { ENVELOPE_KIND, PASSKEYS, SESSION, THROTTLE, VAULT } from '../src/config';
import { CHALLENGE } from '../src/infra/webauthn-challenge';
import { toBase64Url } from '../src/infra/crypto';
import { authValue, createClaimedApp, fakeMailer, ORIGIN, PASSWORD, resetDatabase, SALT, KDF } from './helpers';
import { type Claimed, count, db, get, id, relogin, row } from './notes-helpers';
import { type CredentialJson, SoftAuthenticator, type SoftCredential } from './soft-authenticator';
import {
    createVault,
    lock,
    status,
    unlock,
    VAULT_PASSWORD,
    vaultChanges,
    VK_ID,
    wrappedKey,
    WRONG_VAULT_PASSWORD,
} from './vault-helpers';

const MINUTE = 60_000;

let t: Claimed;
let authenticator: SoftAuthenticator;

beforeEach(async () => {
    await resetDatabase();
    t = await createClaimedApp();
    authenticator = new SoftAuthenticator(ORIGIN);
});

const code = async (res: Response): Promise<string> => ((await res.json()) as { error: { code: string } }).error.code;

/** 响应里种下的某个 cookie，形如 `name=value`。没有、或者是在清除它，返回 null。 */
function cookieOf(res: Response, name: string): string | null {
    for (const header of res.headers.getSetCookie()) {
        const pair = header.split(';')[0] ?? '';
        if (pair.startsWith(`${name}=`) && pair.length > name.length + 1) return pair;
    }
    return null;
}

const challengeCookie = (res: Response): string => {
    const cookie = cookieOf(res, CHALLENGE.cookieName);
    if (!cookie) throw new Error('响应里没有 challenge cookie');
    return cookie;
};

interface OptionsJson {
    options: { challenge: string; rp: { id: string; name: string }; user: { id: string; name: string } } & Record<
        string,
        unknown
    >;
    expires_at: number;
}

interface PasskeyJson {
    id: string;
    credential_id: string;
    name: string;
    prf_capable: boolean;
    has_keyslot: boolean;
    created_at: number;
    last_used_at: number | null;
}

/** 带着会话和 challenge 两个 cookie 发请求。 */
const postWith = (path: string, body: unknown, cookies: (string | null)[]) =>
    t.post(path, body, { cookie: cookies.filter(Boolean).join('; ') });

/** 登记一个 Passkey，返回它在服务端的记录和认证器里的凭据。 */
async function registerPasskey(
    name = '我的电脑',
    as: Claimed = t,
): Promise<{ passkey: PasskeyJson; credential: SoftCredential }> {
    const start = await as.post('/api/v1/passkeys/options', {}, { cookie: as.cookie });
    if (start.status !== 200) throw new Error(`取登记参数失败：${start.status} ${await start.text()}`);
    const { options } = (await start.json()) as OptionsJson;
    const { credential, response } = await authenticator.create(options);
    const done = await postWith('/api/v1/passkeys', { response, name }, [as.cookie, challengeCookie(start)]);
    if (done.status !== 200) throw new Error(`登记失败：${done.status} ${await done.text()}`);
    return { passkey: (await done.json()) as PasskeyJson, credential };
}

/** 走一遍登录的两步，返回第二步的响应。 */
async function loginWith(credential: SoftCredential, tamper = false): Promise<Response> {
    const start = await t.post('/api/v1/auth/passkey/options', {});
    const { options } = (await start.json()) as OptionsJson;
    const response = await authenticator.get(options, credential, tamper);
    return postWith('/api/v1/auth/passkey/verify', { response, device_name: '测试浏览器', client: 'web' }, [
        challengeCookie(start),
    ]);
}

const listPasskeys = async (): Promise<PasskeyJson[]> =>
    ((await (await get(t, '/api/v1/passkeys')).json()) as { items: PasskeyJson[] }).items;

describe('邮件通知', () => {
    it('用 Passkey 从没登录过的浏览器登录，发一封「新设备登录」；带着认得的设备 cookie 不发', async () => {
        const mail = fakeMailer();
        await resetDatabase();
        t = await createClaimedApp(mail.bindings);
        const { credential } = await registerPasskey();
        expect((await loginWith(credential)).status).toBe(200);
        expect(mail.subjects()).toEqual(['新设备登录 · SecureNote']);
        expect(mail.state.sent[0]!.text).toContain('方式: Passkey');

        const start = await t.post('/api/v1/auth/passkey/options', {});
        const { options } = (await start.json()) as OptionsJson;
        const response = await authenticator.get(options, credential);
        const res = await postWith(
            '/api/v1/auth/passkey/verify',
            { response, device_name: '测试浏览器', client: 'web' },
            [challengeCookie(start), t.device],
        );
        expect(res.status).toBe(200);
        expect(mail.state.sent).toHaveLength(1);
    });
});

describe('登记', () => {
    it('参数里的 RP ID 是规范源的主机名，要求用户验证，声明了 PRF 扩展；challenge 在 cookie 里，不落库', async () => {
        const res = await t.post('/api/v1/passkeys/options', {}, { cookie: t.cookie });
        expect(res.status).toBe(200);
        const body = (await res.json()) as OptionsJson;
        expect(body.options.rp).toEqual({ id: 'localhost', name: 'SecureNote' });
        expect(body.options.user.name).toBe('localhost');
        expect(body.options.authenticatorSelection).toMatchObject({ userVerification: 'required' });
        expect(body.options.extensions).toMatchObject({ prf: {} });
        expect((body.options.pubKeyCredParams as { alg: number }[]).map((p) => p.alg)).toEqual([-35, -7]);
        expect(body.expires_at).toBe(t.clock.now() + CHALLENGE.ttlMs);

        const header = res.headers.getSetCookie().find((h) => h.startsWith(`${CHALLENGE.cookieName}=`))!;
        expect(header).toContain('HttpOnly');
        expect(header).toContain('Secure');
        expect(header).toContain('SameSite=Strict');
        expect(header).toContain('Path=/');
        expect(header).toContain(body.options.challenge);
        expect(await count('passkeys')).toBe(0);
    });

    it('登记成功：存下凭据 id 和公钥，出现在列表里；还没有确认 PRF，也没有密钥槽', async () => {
        const { passkey, credential } = await registerPasskey('办公室的电脑');
        expect(passkey).toMatchObject({
            name: '办公室的电脑',
            prf_capable: false,
            has_keyslot: false,
            last_used_at: null,
        });
        expect(await listPasskeys()).toEqual([passkey]);
        expect(passkey.credential_id).toBe(toBase64Url(credential.id));
        const stored = await row<{ credential_id: string; public_key: string; sign_count: number }>(
            `SELECT credential_id, public_key, sign_count FROM passkeys`,
        );
        expect(stored?.credential_id).toBe(toBase64Url(credential.id));
        expect(stored?.public_key.length).toBeGreaterThan(50);
        expect(stored?.sign_count).toBe(0);
    });

    it('需要最近再次验证过身份', async () => {
        t.clock.advance(SESSION.reauthWindowMs + 1000);
        const res = await t.post('/api/v1/passkeys/options', {}, { cookie: t.cookie });
        expect(res.status).toBe(403);
        expect(await code(res)).toBe('reauth_required');
    });

    it('challenge 只能用一次、两分钟内有效、不能挪作他用', async () => {
        const start = await t.post('/api/v1/passkeys/options', {}, { cookie: t.cookie });
        const { options } = (await start.json()) as OptionsJson;
        const cookie = challengeCookie(start);
        const { response } = await authenticator.create(options);

        // 没带 cookie
        expect((await postWith('/api/v1/passkeys', { response, name: 'a' }, [t.cookie])).status).toBe(400);
        // cookie 被改过
        // 改签名的第一个字符。不能改最后一个：base64url 的最后一个字符里有填充位，
        // 它是 A–D 时改成 A 或 B 解出来的字节不变，「改过的」cookie 照样通过（大约每 16 次一次）
        const dot = cookie.lastIndexOf('.');
        const forged = `${cookie.slice(0, dot + 1)}${cookie[dot + 1] === 'A' ? 'B' : 'A'}${cookie.slice(dot + 2)}`;
        expect((await postWith('/api/v1/passkeys', { response, name: 'a' }, [t.cookie, forged])).status).toBe(400);
        // 登记用的 challenge 不能拿去登录
        const asLogin = await postWith('/api/v1/auth/passkey/verify', { response, device_name: 'x', client: 'web' }, [
            cookie,
        ]);
        expect(asLogin.status).toBe(400);
        // 过期
        t.clock.advance(CHALLENGE.ttlMs + 1000);
        await t.post('/api/v1/auth/reauth', { login_auth: PASSWORD }, { cookie: t.cookie });
        expect((await postWith('/api/v1/passkeys', { response, name: 'a' }, [t.cookie, cookie])).status).toBe(400);
        expect(await count('passkeys')).toBe(0);

        // 用过之后服务端让浏览器清掉它
        const fresh = await t.post('/api/v1/passkeys/options', {}, { cookie: t.cookie });
        const second = await authenticator.create(((await fresh.json()) as OptionsJson).options);
        const done = await postWith('/api/v1/passkeys', { response: second.response, name: 'a' }, [
            t.cookie,
            challengeCookie(fresh),
        ]);
        expect(done.status).toBe(200);
        expect(cookieOf(done, CHALLENGE.cookieName)).toBeNull();
        expect(done.headers.getSetCookie().some((h) => h.startsWith(`${CHALLENGE.cookieName}=;`))).toBe(true);
    });

    it('认证器的回应不对：换了 challenge、来源不对、没有做用户验证，都被拒绝', async () => {
        const attempt = async (make: (options: OptionsJson['options']) => Promise<CredentialJson>) => {
            const start = await t.post('/api/v1/passkeys/options', {}, { cookie: t.cookie });
            const { options } = (await start.json()) as OptionsJson;
            return postWith('/api/v1/passkeys', { response: await make(options), name: 'a' }, [
                t.cookie,
                challengeCookie(start),
            ]);
        };
        const wrongChallenge = await attempt(
            async (options) => (await authenticator.create({ ...options, challenge: 'AAAA' })).response,
        );
        expect(wrongChallenge.status).toBe(400);
        const wrongOrigin = await attempt(
            async (options) => (await new SoftAuthenticator('https://evil.example.com').create(options)).response,
        );
        expect(wrongOrigin.status).toBe(400);
        const noVerification = await attempt(
            async (options) =>
                (await new SoftAuthenticator(ORIGIN, { skipUserVerification: true }).create(options)).response,
        );
        expect(noVerification.status).toBe(400);
        expect(await count('passkeys')).toBe(0);
    });

    it('支持 ES384 的认证器用 ES384 登记，之后能登录；只支持 ES256 的照样用 ES256', async () => {
        authenticator = new SoftAuthenticator(ORIGIN, { supports: ['ES256', 'ES384'] });
        const strong = await registerPasskey('安全密钥');
        expect(strong.credential.algorithm).toBe('ES384');
        expect((await loginWith(strong.credential)).status).toBe(200);
        expect((await loginWith(strong.credential, true)).status).toBe(401);

        authenticator = new SoftAuthenticator(ORIGIN);
        const plain = await registerPasskey('手机');
        expect(plain.credential.algorithm).toBe('ES256');
        expect((await loginWith(plain.credential)).status).toBe(200);
    });

    it('参数里没列的算法（EdDSA）登记不了；一个都不支持的认证器在浏览器那一步就失败', async () => {
        const start = await t.post('/api/v1/passkeys/options', {}, { cookie: t.cookie });
        const { options } = (await start.json()) as OptionsJson;
        const { response } = await new SoftAuthenticator(ORIGIN, { force: 'EdDSA' }).create(options);
        const done = await postWith('/api/v1/passkeys', { response, name: 'a' }, [t.cookie, challengeCookie(start)]);
        expect(done.status).toBe(400);
        await expect(new SoftAuthenticator(ORIGIN, { supports: ['EdDSA'] }).create(options)).rejects.toThrow(
            '没有支持的算法',
        );
        expect(await count('passkeys')).toBe(0);
    });

    it('同一个认证器不能登记两次；已登记的出现在 excludeCredentials 里', async () => {
        const { credential } = await registerPasskey();
        const start = await t.post('/api/v1/passkeys/options', {}, { cookie: t.cookie });
        const { options } = (await start.json()) as OptionsJson;
        expect((options.excludeCredentials as { id: string }[]).map((c) => c.id)).toEqual([toBase64Url(credential.id)]);
    });

    it('数量有上限', async () => {
        await db.batch(
            Array.from({ length: PASSKEYS.max }, (_, i) =>
                db
                    .prepare(
                        `INSERT INTO passkeys (id, credential_id, public_key, sign_count, name, created_at) VALUES (?, ?, 'x', 0, 'n', 0)`,
                    )
                    .bind(`p${i}`, `c${i}`),
            ),
        );
        const res = await t.post('/api/v1/passkeys/options', {}, { cookie: t.cookie });
        expect(res.status).toBe(409);
    });

    it('改名；删除需要再次验证', async () => {
        const { passkey } = await registerPasskey();
        const renamed = await t.send(
            'PATCH',
            `/api/v1/passkeys/${passkey.id}`,
            { name: '新名字' },
            { cookie: t.cookie },
        );
        expect(((await renamed.json()) as PasskeyJson).name).toBe('新名字');
        expect((await t.send('PATCH', `/api/v1/passkeys/nope`, { name: 'x' }, { cookie: t.cookie })).status).toBe(404);

        t.clock.advance(SESSION.reauthWindowMs + 1000);
        const denied = await t.send('DELETE', `/api/v1/passkeys/${passkey.id}`, {}, { cookie: t.cookie });
        expect(denied.status).toBe(403);
        await t.post('/api/v1/auth/reauth', { login_auth: PASSWORD }, { cookie: t.cookie });
        expect((await t.send('DELETE', `/api/v1/passkeys/${passkey.id}`, {}, { cookie: t.cookie })).status).toBe(204);
        expect((await t.send('DELETE', `/api/v1/passkeys/${passkey.id}`, {}, { cookie: t.cookie })).status).toBe(404);
        expect(await listPasskeys()).toEqual([]);
    });

    it('未登录不能登记、列出、改名、删除', async () => {
        expect((await t.post('/api/v1/passkeys/options', {})).status).toBe(401);
        expect((await t.post('/api/v1/passkeys', { response: { id: 'x' }, name: 'a' })).status).toBe(401);
        expect((await t.request('/api/v1/passkeys')).status).toBe(401);
        expect((await t.send('PATCH', '/api/v1/passkeys/x', { name: 'a' })).status).toBe(401);
        expect((await t.send('DELETE', '/api/v1/passkeys/x', {})).status).toBe(401);
    });

    it('能力列表里有 passkey', async () => {
        const meta = (await (await t.request('/api/v1/meta')).json()) as { capabilities: string[] };
        expect(meta.capabilities).toContain('passkey');
    });
});

describe('登录', () => {
    it('断言通过后得到一个新会话；签名计数和最近使用时间被记下', async () => {
        const { credential, passkey } = await registerPasskey();
        t.clock.advance(MINUTE);
        const res = await loginWith(credential);
        expect(res.status).toBe(200);
        const cookie = cookieOf(res, SESSION.cookieName);
        expect(cookie).not.toBeNull();
        expect(cookie).not.toBe(t.cookie);

        const session = await t.request('/api/v1/auth/session', { headers: { cookie: cookie! } });
        expect(session.status).toBe(200);
        expect(await count('sessions')).toBe(2);
        expect(await row(`SELECT sign_count, last_used_at FROM passkeys WHERE id = ?`, passkey.id)).toEqual({
            sign_count: 1,
            last_used_at: t.clock.now(),
        });
    });

    it('取 challenge 是匿名的，一行也不写', async () => {
        await registerPasskey();
        const sessions = await count('sessions');
        const res = await t.post('/api/v1/auth/passkey/options', {});
        expect(res.status).toBe(200);
        const { options } = (await res.json()) as OptionsJson;
        expect((options.allowCredentials as unknown[]).length).toBe(1);
        expect(options.userVerification).toBe('required');
        expect(await count('sessions')).toBe(sessions);
        expect(await count('auth_throttle')).toBe(0);
    });

    it('签名不对、没登记过的凭据、别的来源、没做用户验证：都是 401，不创建会话', async () => {
        const { credential } = await registerPasskey();
        expect((await loginWith(credential, true)).status).toBe(401);

        // 一个没有登记过的凭据
        const stranger = new SoftAuthenticator(ORIGIN);
        const made = await stranger.create({ challenge: 'AAAA', rp: { id: 'localhost' }, user: { id: 'AAAA' } });
        expect((await loginWith(made.credential)).status).toBe(401);

        const elsewhere = authenticator;
        authenticator = new SoftAuthenticator('https://evil.example.com');
        expect((await loginWith(credential)).status).toBe(401);
        authenticator = new SoftAuthenticator(ORIGIN, { skipUserVerification: true });
        expect((await loginWith(credential)).status).toBe(401);
        authenticator = elsewhere;

        expect(await count('sessions')).toBe(1);
        // 之后正常的登录不受影响
        expect((await loginWith(credential)).status).toBe(200);
    });

    it('签名计数回退（凭据被克隆）被拒绝', async () => {
        const { credential } = await registerPasskey();
        expect((await loginWith(credential)).status).toBe(200);
        expect((await loginWith(credential)).status).toBe(200);
        credential.signCount = 0;
        expect((await loginWith(credential)).status).toBe(401);
    });

    it('不受主密码失败锁定的影响', async () => {
        const { credential } = await registerPasskey();
        for (let i = 0; i < THROTTLE.threshold; i++) {
            await t.post('/api/v1/auth/login', { login_auth: authValue(77), device_name: 'x', client: 'web' });
        }
        const locked = await t.post('/api/v1/auth/login', { login_auth: PASSWORD, device_name: 'x', client: 'web' });
        expect(locked.status).toBe(423);
        expect((await loginWith(credential)).status).toBe(200);
    });

    it('锁屏之后用 Passkey 解锁', async () => {
        const { credential } = await registerPasskey();
        expect((await t.post('/api/v1/auth/lock', {}, { cookie: t.cookie })).status).toBe(204);
        expect((await t.request('/api/v1/folders', { headers: { cookie: t.cookie } })).status).toBe(423);
        const start = await t.post('/api/v1/auth/passkey/options', {});
        const { options } = (await start.json()) as OptionsJson;
        const response = await authenticator.get(options, credential);
        const res = await postWith('/api/v1/auth/passkey/reauth', { response }, [t.cookie, challengeCookie(start)]);
        expect(res.status).toBe(200);
        expect((await t.request('/api/v1/folders', { headers: { cookie: t.cookie } })).status).toBe(200);
    });

    it('用 Passkey 再次验证身份', async () => {
        const { credential } = await registerPasskey();
        t.clock.advance(SESSION.reauthWindowMs + 1000);
        expect((await t.post('/api/v1/passkeys/options', {}, { cookie: t.cookie })).status).toBe(403);

        const start = await t.post('/api/v1/auth/passkey/options', {});
        const { options } = (await start.json()) as OptionsJson;
        const response = await authenticator.get(options, credential);
        const res = await postWith('/api/v1/auth/passkey/reauth', { response }, [t.cookie, challengeCookie(start)]);
        expect(res.status).toBe(200);
        expect(await res.json()).toEqual({ reauth_at: t.clock.now() });
        expect((await t.post('/api/v1/passkeys/options', {}, { cookie: t.cookie })).status).toBe(200);

        // 没有会话不行；签名不对不行
        const again = await t.post('/api/v1/auth/passkey/options', {});
        const bad = await authenticator.get(((await again.json()) as OptionsJson).options, credential, true);
        expect(
            (await postWith('/api/v1/auth/passkey/reauth', { response: bad }, [challengeCookie(again)])).status,
        ).toBe(401);
        expect(
            (await postWith('/api/v1/auth/passkey/reauth', { response: bad }, [t.cookie, challengeCookie(again)]))
                .status,
        ).toBe(401);
    });

    it('用 RESET_TOKEN 重置主密码之后，所有 Passkey 和它们的密钥槽都被删除', async () => {
        const { credential, passkey } = await registerPasskey();
        await createVault(t);
        await t.send('PATCH', `/api/v1/passkeys/${passkey.id}`, { prf_capable: true }, { cookie: t.cookie });
        await putSlot(passkey.id);
        expect(await count('vault_keyslots')).toBe(3);

        const RESET_TOKEN = 'test-reset-token-0123456789abcdef';
        const res = await t.post(
            '/api/v1/recover',
            { reset_token: RESET_TOKEN, salt: SALT, kdf: KDF, login_auth: authValue(3) },
            {},
            { RESET_TOKEN },
        );
        expect(res.status).toBe(204);
        expect(await count('passkeys')).toBe(0);
        // 二级密码槽和恢复密钥槽还在
        expect(await count('vault_keyslots')).toBe(2);
        expect((await loginWith(credential)).status).toBe(401);
    });

    it('换规范源之后，所有 Passkey 失效', async () => {
        await registerPasskey();
        const res = await t.send(
            'PUT',
            '/api/v1/instance/origin',
            { origin: 'https://note.example.com' },
            { cookie: t.cookie },
        );
        expect(res.status).toBe(200);
        expect(await count('passkeys')).toBe(0);
    });
});

const PRF_SALT = toBase64Url(new Uint8Array(32).fill(6));
const PASSKEY_SLOT = { id: id(0xb021), wrapped_vk: wrappedKey(ENVELOPE_KIND.keyslot, 4) };

const putSlot = (passkeyId: string, fields: Record<string, unknown> = {}, as: Claimed = t) =>
    as.post(
        '/api/v1/vault/keyslots',
        { passkey_id: passkeyId, prf_salt: PRF_SALT, ...PASSKEY_SLOT, ...fields },
        { cookie: as.cookie },
    );

describe('用 Passkey 解锁私密笔记本', () => {
    let credential: SoftCredential;
    let passkey: PasskeyJson;

    beforeEach(async () => {
        ({ credential, passkey } = await registerPasskey());
        await createVault(t);
    });

    const markPrf = () =>
        t.send('PATCH', `/api/v1/passkeys/${passkey.id}`, { prf_capable: true }, { cookie: t.cookie });

    /** 走一遍解锁的两步，返回第二步的响应。 */
    async function unlockWith(as: Claimed, tamper = false): Promise<Response> {
        const start = await as.post('/api/v1/vault/unlock/passkey/options', {}, { cookie: as.cookie });
        if (start.status !== 200) return start;
        const { options } = (await start.json()) as OptionsJson;
        const response = await authenticator.get(options, credential, tamper);
        return postWith('/api/v1/vault/unlock/passkey', { response }, [as.cookie, challengeCookie(start)]);
    }

    async function anotherSession(): Promise<Claimed> {
        const other = { ...t };
        await relogin(other);
        return other;
    }

    it('建立密钥槽要求解锁态，而且这个 Passkey 确认过支持 PRF', async () => {
        // 还没有确认 PRF
        expect((await putSlot(passkey.id)).status).toBe(409);
        await markPrf();
        await lock(t);
        expect((await putSlot(passkey.id)).status).toBe(423);
        await unlock(t);
        expect((await putSlot('no-such-passkey')).status).toBe(409);
        expect((await putSlot(passkey.id, { prf_salt: 'AAAA' })).status).toBe(400);
        expect((await putSlot(passkey.id, { wrapped_vk: wrappedKey(ENVELOPE_KIND.wrappedDek) })).status).toBe(400);
        expect(await count('vault_keyslots')).toBe(2);

        expect((await putSlot(passkey.id)).status).toBe(204);
        expect((await listPasskeys())[0]).toMatchObject({ prf_capable: true, has_keyslot: true });
        expect((await status(t)).passkey_unlock).toBe(true);
        // 再建一次是替换，不是多一行
        expect((await putSlot(passkey.id, { id: id(0xb022) })).status).toBe(204);
        expect(await count('vault_keyslots')).toBe(3);
    });

    it('解锁：参数里只列有密钥槽的凭据和它们的 PRF 输入；断言通过后拿到这个 Passkey 的密钥槽', async () => {
        await markPrf();
        await putSlot(passkey.id);
        const other = await anotherSession();

        const start = await other.post('/api/v1/vault/unlock/passkey/options', {}, { cookie: other.cookie });
        const body = (await start.json()) as OptionsJson & { prf_salts: unknown[] };
        expect(body.prf_salts).toEqual([{ credential_id: toBase64Url(credential.id), prf_salt: PRF_SALT }]);
        expect((body.options.allowCredentials as { id: string }[]).map((c) => c.id)).toEqual([
            toBase64Url(credential.id),
        ]);

        const res = await unlockWith(other);
        expect(res.status).toBe(200);
        expect(await res.json()).toEqual({
            unlocked_until: other.clock.now() + VAULT.unlockTtlMs,
            vk_id: VK_ID,
            keyslot: { ...PASSKEY_SLOT, kind: 'passkey' },
        });
        expect((await status(other)).unlocked).toBe(true);
        await vaultChanges(other);
    });

    it('没有可用的 Passkey 时取不到解锁参数', async () => {
        const res = await t.post('/api/v1/vault/unlock/passkey/options', {}, { cookie: t.cookie });
        expect(res.status).toBe(404);
    });

    it('签名不对：401，不进入解锁态；登录用的 challenge 不能拿来解锁', async () => {
        await markPrf();
        await putSlot(passkey.id);
        const other = await anotherSession();
        const bad = await unlockWith(other, true);
        expect(bad.status).toBe(401);
        expect(await bad.text()).not.toContain(PASSKEY_SLOT.wrapped_vk);

        const start = await t.post('/api/v1/auth/passkey/options', {});
        const response = await authenticator.get(((await start.json()) as OptionsJson).options, credential);
        const crossed = await postWith('/api/v1/vault/unlock/passkey', { response }, [
            other.cookie,
            challengeCookie(start),
        ]);
        expect(crossed.status).toBe(400);
        expect((await status(other)).unlocked).toBe(false);
    });

    it('不受二级密码失败锁定的影响，也不计入它', async () => {
        await markPrf();
        await putSlot(passkey.id);
        const other = await anotherSession();
        for (let i = 0; i < THROTTLE.threshold; i++) await unlock(other, WRONG_VAULT_PASSWORD);
        expect((await unlock(other, VAULT_PASSWORD)).status).toBe(423);
        expect((await unlockWith(other)).status).toBe(200);
        // Passkey 解锁失败不增加二级密码的失败次数
        const before = await row<{ fail_count: number }>(
            `SELECT fail_count FROM auth_throttle WHERE bucket = 'unlock:global'`,
        );
        await unlockWith(other, true);
        expect(
            await row<{ fail_count: number }>(`SELECT fail_count FROM auth_throttle WHERE bucket = 'unlock:global'`),
        ).toEqual(before);
    });

    it('删除 Passkey 时它的密钥槽一起删除；二级密码槽和恢复密钥槽不动', async () => {
        await markPrf();
        await putSlot(passkey.id);
        expect((await t.send('DELETE', `/api/v1/passkeys/${passkey.id}`, {}, { cookie: t.cookie })).status).toBe(204);
        expect(await count('vault_keyslots')).toBe(2);
        expect((await status(t)).passkey_unlock).toBe(false);
        expect((await unlock(await anotherSession(), VAULT_PASSWORD)).status).toBe(200);
    });

    it('未登录不能用 Passkey 解锁', async () => {
        expect((await t.post('/api/v1/vault/unlock/passkey/options', {})).status).toBe(401);
        expect((await t.post('/api/v1/vault/unlock/passkey', { response: { id: 'x' } })).status).toBe(401);
    });
});
