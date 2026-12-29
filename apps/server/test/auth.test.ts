import { env } from 'cloudflare:workers';
import { beforeEach, describe, expect, it } from 'vitest';
import { SESSION, THROTTLE } from '../src/config';
import type { Env } from '../src/env';
import type { ErrorBody } from '../src/errors';
import {
    authValue,
    createTestApp,
    KDF,
    ORIGIN,
    resetDatabase,
    SALT,
    sessionCookie,
    SETUP_TOKEN,
    withFiles,
} from './helpers';

const db = (env as unknown as Env).DB;
const PASSWORD = authValue(1);
const WRONG = authValue(2);

const setupBody = (over: Record<string, unknown> = {}) => ({
    setup_token: SETUP_TOKEN,
    salt: SALT,
    kdf: KDF,
    login_auth: PASSWORD,
    device_name: '测试浏览器',
    client: 'web',
    ...over,
});

const loginBody = (over: Record<string, unknown> = {}) => ({
    login_auth: PASSWORD,
    device_name: '测试浏览器',
    client: 'web',
    ...over,
});

const errorCode = async (res: Response) => ((await res.json()) as ErrorBody).error.code;

/** 一个已经认领好的实例，返回应用和认领时得到的会话 cookie。 */
async function claimed(bindings: Partial<Env> = {}) {
    const t = createTestApp(bindings);
    const res = await t.post('/api/v1/setup', setupBody());
    expect(res.status).toBe(200);
    return { ...t, cookie: sessionCookie(res) };
}

beforeEach(resetDatabase);

describe('认领', () => {
    it('认领成功：写入实例、记下规范源、发会话 cookie', async () => {
        const t = createTestApp();
        const res = await t.post('/api/v1/setup', setupBody());
        expect(res.status).toBe(200);
        const body = (await res.json()) as { token: string | null; session: { kind: string; current: boolean } };
        // web 的令牌在 cookie 里，响应体里不出现
        expect(body.token).toBeNull();
        expect(body.session).toMatchObject({ kind: 'web', current: true });

        const cookie = res.headers.get('set-cookie') ?? '';
        expect(cookie).toContain(`${SESSION.cookieName}=`);
        expect(cookie).toContain('HttpOnly');
        expect(cookie).toContain('Secure');
        expect(cookie).toContain('SameSite=Strict');

        const meta = (await (await t.request('/api/v1/meta')).json()) as { claimed: boolean; canonical_origin: string };
        expect(meta).toMatchObject({ claimed: true, canonical_origin: ORIGIN });

        const seq = await db.prepare(`SELECT scope FROM sync_meta ORDER BY scope`).all<{ scope: string }>();
        // 每条同步流一行，验证码器的 otp 也在（M13）
        expect(seq.results.map((r) => r.scope)).toEqual(['normal', 'otp', 'vault']);
    });

    it('数据库里不保存认证值和令牌本身', async () => {
        const t = createTestApp();
        const res = await t.post('/api/v1/setup', setupBody({ client: 'app' }));
        const { token } = (await res.json()) as { token: string };
        const instance = await db.prepare(`SELECT login_verifier FROM instance`).first<{ login_verifier: string }>();
        const session = await db.prepare(`SELECT token_hash FROM sessions`).first<{ token_hash: string }>();
        expect(instance?.login_verifier).not.toBe(PASSWORD);
        expect(session?.token_hash).not.toBe(token);
    });

    it('认领时选的语言存进偏好；不带时按中文；不认识的语言被拒绝', async () => {
        const t = createTestApp();
        const res = await t.post('/api/v1/setup', setupBody({ language: 'en' }));
        expect(res.status).toBe(200);
        const cookie = sessionCookie(res);
        const prefs = await t.request('/api/v1/preferences', { headers: { cookie } });
        expect(await prefs.json()).toMatchObject({ language: 'en' });

        await resetDatabase();
        const plain = await t.post('/api/v1/setup', setupBody());
        const prefsDefault = await t.request('/api/v1/preferences', { headers: { cookie: sessionCookie(plain) } });
        expect(await prefsDefault.json()).toMatchObject({ language: 'zh-CN' });

        await resetDatabase();
        expect((await t.post('/api/v1/setup', setupBody({ language: 'ja' }))).status).toBe(400);
    });

    it('认领密钥不对：拒绝，且不留下任何数据', async () => {
        const t = createTestApp();
        const res = await t.post('/api/v1/setup', setupBody({ setup_token: 'wrong-token-wrong-token-wrong' }));
        expect(res.status).toBe(401);
        expect(await errorCode(res)).toBe('invalid_credentials');
        const count = await db
            .prepare(`SELECT (SELECT COUNT(*) FROM instance) + (SELECT COUNT(*) FROM sessions) AS n`)
            .first<{ n: number }>();
        expect(count?.n).toBe(0);
    });

    it.each([
        ['没有配置', undefined],
        ['太短', 'short'],
        ['仍是示例文件里的占位值', 'replace-with-a-random-setup-token'],
    ])('SETUP_TOKEN %s 时一律拒绝', async (_label, value) => {
        const t = createTestApp({ SETUP_TOKEN: value });
        // 即使提交的值与配置的完全相同，也不能认领
        const res = await t.post('/api/v1/setup', setupBody({ setup_token: value || 'x' }));
        expect(res.status).toBe(503);
        expect(await errorCode(res)).toBe('not_configured');
    });

    it('INSTANCE_SECRET 不合格时拒绝', async () => {
        const t = createTestApp({ INSTANCE_SECRET: 'too-short' });
        const res = await t.post('/api/v1/setup', setupBody());
        expect(res.status).toBe(503);
        expect(await errorCode(res)).toBe('not_configured');
    });

    it('已经认领过：再次认领返回 409，原来的主密码不变', async () => {
        const t = await claimed();
        const again = await t.post('/api/v1/setup', setupBody({ login_auth: WRONG }));
        expect(again.status).toBe(409);
        expect(await errorCode(again)).toBe('already_claimed');
        // 第二次认领失败时不应该留下会话
        const sessions = await db.prepare(`SELECT COUNT(*) AS n FROM sessions`).first<{ n: number }>();
        expect(sessions?.n).toBe(1);
        expect((await t.post('/api/v1/auth/login', loginBody())).status).toBe(200);
        expect((await t.post('/api/v1/auth/login', loginBody({ login_auth: WRONG }))).status).toBe(401);
    });

    it('并发认领：只有一个成功', async () => {
        const t = createTestApp();
        const results = await Promise.all(
            Array.from({ length: 6 }, (_, i) => t.post('/api/v1/setup', setupBody({ login_auth: authValue(10 + i) }))),
        );
        const statuses = results.map((r) => r.status).sort();
        expect(statuses.filter((s) => s === 200)).toHaveLength(1);
        expect(statuses.filter((s) => s === 409)).toHaveLength(5);
        const counts = await db
            .prepare(`SELECT (SELECT COUNT(*) FROM instance) AS instances, (SELECT COUNT(*) FROM sessions) AS sessions`)
            .first<{ instances: number; sessions: number }>();
        expect(counts).toEqual({ instances: 1, sessions: 1 });
    });

    it('认领之后删掉 SETUP_TOKEN：照常登录、读写，已有的会话也有效；不能再认领', async () => {
        const t = await claimed();
        const removed: Partial<Env> = { SETUP_TOKEN: undefined };

        const meta = await t.request('/api/v1/meta', {}, removed);
        expect(meta.status).toBe(200);
        expect(await meta.json()).toMatchObject({ claimed: true, state: 'normal' });
        // 认领时的会话照旧有效
        expect((await t.request('/api/v1/auth/session', { headers: { cookie: t.cookie } }, removed)).status).toBe(200);

        const login = await t.send('POST', '/api/v1/auth/login', loginBody(), {}, removed);
        expect(login.status).toBe(200);
        const cookie = sessionCookie(login);
        const pushed = await t.send(
            'POST',
            '/api/v1/sync/push',
            {
                scope: 'normal',
                mutations: [
                    {
                        mutation_id: 'mutation-setup-token-removed',
                        type: 'note.create',
                        id: '00000000-0000-7000-8000-00000000000a',
                        title: '删掉认领密钥之后写的',
                        format: 'markdown',
                        markdown: '正文',
                        excerpt: '正文',
                        schema_version: 0,
                    },
                ],
            },
            { cookie },
            removed,
        );
        expect(pushed.status).toBe(200);
        const notes = await t.request('/api/v1/notes', { headers: { cookie } }, removed);
        expect(JSON.stringify(await notes.json())).toContain('删掉认领密钥之后写的');

        // 认领的入口仍然关着
        const again = await t.send('POST', '/api/v1/setup', setupBody({ login_auth: WRONG }), {}, removed);
        expect(again.status).not.toBe(200);
        expect((await t.send('POST', '/api/v1/auth/login', loginBody(), {}, removed)).status).toBe(200);
    });

    it('KDF 参数低于下限时拒绝', async () => {
        const t = createTestApp();
        const res = await t.post('/api/v1/setup', setupBody({ kdf: { ...KDF, memory_kib: 1024 } }));
        expect(res.status).toBe(400);
        expect(await errorCode(res)).toBe('invalid_request');
    });

    it('参数形状不对时返回统一的错误格式', async () => {
        const t = createTestApp();
        const res = await t.post('/api/v1/setup', { setup_token: SETUP_TOKEN });
        expect(res.status).toBe(400);
        const body = (await res.json()) as ErrorBody;
        expect(body.error.code).toBe('invalid_request');
        expect(body.error.details).toHaveProperty('issues');
    });
});

describe('登录', () => {
    it('未认领时取参数和登录都返回 404', async () => {
        const t = createTestApp();
        expect((await t.request('/api/v1/auth/params')).status).toBe(404);
        expect((await t.post('/api/v1/auth/login', loginBody())).status).toBe(404);
    });

    it('可以取到盐和 KDF 参数', async () => {
        const t = await claimed();
        const res = await t.request('/api/v1/auth/params');
        expect(await res.json()).toEqual({ salt: SALT, kdf: KDF });
    });

    it('密码正确：web 得到 cookie，app 得到令牌', async () => {
        const t = await claimed();
        const web = await t.post('/api/v1/auth/login', loginBody());
        expect(web.status).toBe(200);
        expect(sessionCookie(web)).toContain(SESSION.cookieName);
        expect(((await web.json()) as { token: string | null }).token).toBeNull();

        const app = await t.post('/api/v1/auth/login', loginBody({ client: 'app', device_name: '手机' }));
        expect(app.headers.get('set-cookie')).toBeNull();
        const { token } = (await app.json()) as { token: string };
        expect(token.length).toBeGreaterThan(40);

        const me = await t.request('/api/v1/auth/session', { headers: { authorization: `Bearer ${token}` } });
        expect(me.status).toBe(200);
        expect(await me.json()).toMatchObject({ kind: 'app', device_name: '手机', current: true });
    });

    it('密码错误返回 401', async () => {
        const t = await claimed();
        const res = await t.post('/api/v1/auth/login', loginBody({ login_auth: WRONG }));
        expect(res.status).toBe(401);
        expect(await errorCode(res)).toBe('invalid_credentials');
    });

    it('连续失败达到阈值后锁定，锁定期间正确的密码也被拒绝，到期后恢复', async () => {
        const t = await claimed();
        for (let i = 0; i < THROTTLE.threshold; i++) {
            expect((await t.post('/api/v1/auth/login', loginBody({ login_auth: WRONG }))).status).toBe(401);
        }
        const locked = await t.post('/api/v1/auth/login', loginBody());
        expect(locked.status).toBe(423);
        expect(await errorCode(locked)).toBe('locked_out');
        expect(Number(locked.headers.get('Retry-After'))).toBeGreaterThan(0);

        t.clock.advance(THROTTLE.baseLockMs + 1000);
        expect((await t.post('/api/v1/auth/login', loginBody())).status).toBe(200);
        // 成功后计数清零
        const left = await db.prepare(`SELECT COUNT(*) AS n FROM auth_throttle`).first<{ n: number }>();
        expect(left?.n).toBe(0);
    });

    it('锁定时间逐次翻倍，直到上限', async () => {
        const t = await claimed();
        const lockSeconds: number[] = [];
        for (let i = 0; i < THROTTLE.threshold + 8; i++) {
            const res = await t.post('/api/v1/auth/login', loginBody({ login_auth: WRONG }));
            if (res.status === 423) {
                // 走到锁定期结束，再失败一次
                t.clock.advance(Number(res.headers.get('Retry-After')) * 1000 + 1);
                i--;
                continue;
            }
            const row = await db
                .prepare(`SELECT locked_until FROM auth_throttle`)
                .first<{ locked_until: number | null }>();
            if (row?.locked_until) lockSeconds.push(Math.round((row.locked_until - t.clock.now()) / 1000));
        }
        expect(lockSeconds.slice(0, 4)).toEqual([60, 120, 240, 480]);
        expect(Math.max(...lockSeconds)).toBe(THROTTLE.maxLockMs / 1000);
    });

    it('失败锁定按网段分桶：一个网段被锁，另一个网段不受影响', async () => {
        const t = await claimed();
        const from = (ip: string) => ({ 'CF-Connecting-IP': ip });
        for (let i = 0; i < THROTTLE.threshold; i++) {
            await t.post('/api/v1/auth/login', loginBody({ login_auth: WRONG }), from('203.0.113.9'));
        }
        // 同一个 /24 网段的另一个地址也被锁
        expect((await t.post('/api/v1/auth/login', loginBody(), from('203.0.113.200'))).status).toBe(423);
        // 别的网段照常登录。攻击者不能靠输错密码把主人锁在门外
        expect((await t.post('/api/v1/auth/login', loginBody(), from('198.51.100.7'))).status).toBe(200);
    });

    it('匿名写入的日预算用完后，当天关闭密码登录；已有的会话不受影响；次日恢复', async () => {
        const t = await claimed();
        const day = new Date(t.clock.now()).toISOString().slice(0, 10);
        // 认领那一次请求已经让当天的用量行存在了，所以用「有则更新」
        await db
            .prepare(
                `INSERT INTO usage_daily (day, anon_writes) VALUES (?1, 2000) ON CONFLICT (day) DO UPDATE SET anon_writes = 2000`,
            )
            .bind(day)
            .run();

        const res = await t.post('/api/v1/auth/login', loginBody());
        expect(res.status).toBe(503);
        expect(await errorCode(res)).toBe('login_disabled');
        expect(Number(res.headers.get('Retry-After'))).toBeGreaterThan(0);

        expect((await t.request('/api/v1/auth/session', { headers: { cookie: t.cookie } })).status).toBe(200);

        t.clock.advance(24 * 60 * 60 * 1000);
        expect((await t.post('/api/v1/auth/login', loginBody())).status).toBe(200);
    });

    it('登录失败会计入当天的匿名写入量', async () => {
        const t = await claimed();
        await t.post('/api/v1/auth/login', loginBody({ login_auth: WRONG }));
        const row = await db.prepare(`SELECT anon_writes FROM usage_daily`).first<{ anon_writes: number }>();
        expect(row?.anon_writes).toBe(2);
    });
});

describe('会话', () => {
    it('没有会话时需要登录的接口返回 401', async () => {
        const t = await claimed();
        for (const path of ['/api/v1/auth/session', '/api/v1/sessions']) {
            const res = await t.request(path);
            expect(res.status).toBe(401);
            expect(await errorCode(res)).toBe('unauthenticated');
        }
    });

    it('伪造的令牌无效', async () => {
        const t = await claimed();
        const res = await t.request('/api/v1/auth/session', { headers: { authorization: 'Bearer not-a-real-token' } });
        expect(res.status).toBe(401);
    });

    it('登出后会话立即失效', async () => {
        const t = await claimed();
        const out = await t.post('/api/v1/auth/logout', {}, { cookie: t.cookie });
        expect(out.status).toBe(204);
        expect((await t.request('/api/v1/auth/session', { headers: { cookie: t.cookie } })).status).toBe(401);
    });

    it('用 cookie 认证的写请求，Origin 不是本站时被拒绝', async () => {
        const t = await claimed();
        const cross = await t.post('/api/v1/auth/logout', {}, { cookie: t.cookie, origin: 'https://evil.example' });
        expect(cross.status).toBe(403);
        // 没带 Origin 也拒绝
        const none = await t.request('/api/v1/auth/logout', { method: 'POST', headers: { cookie: t.cookie } });
        expect(none.status).toBe(403);
        // 会话仍然有效，没有被跨站请求登出
        expect((await t.request('/api/v1/auth/session', { headers: { cookie: t.cookie } })).status).toBe(200);
    });

    it('用 Authorization 请求头认证的写请求不要求 Origin', async () => {
        const t = await claimed();
        const login = await t.post('/api/v1/auth/login', loginBody({ client: 'app' }));
        const { token } = (await login.json()) as { token: string };
        const out = await t.request('/api/v1/auth/logout', {
            method: 'POST',
            headers: { authorization: `Bearer ${token}` },
        });
        expect(out.status).toBe(204);
    });

    const HOUR = 3_600_000;
    const DAY = 24 * HOUR;
    const whoami = (t: { request: ReturnType<typeof createTestApp>['request'] }, headers: Record<string, string>) =>
        t.request('/api/v1/auth/session', { headers });
    const setIdle = (t: Awaited<ReturnType<typeof claimed>>, value: string) =>
        t.send('PATCH', '/api/v1/preferences', { web_session_idle: value }, { cookie: t.cookie });

    it('web 会话默认闲置 1 天后过期，期间有请求就顺延', async () => {
        const t = await claimed();
        const me = { cookie: t.cookie };
        t.clock.advance(DAY - 60_000);
        // 快到期时还有效，而且这次访问会把过期时间顺延
        expect((await whoami(t, me)).status).toBe(200);
        t.clock.advance(DAY - 60_000);
        expect((await whoami(t, me)).status).toBe(200);
        t.clock.advance(DAY + 1);
        expect((await whoami(t, me)).status).toBe(401);
        // 过期的会话行被清掉
        const left = await db.prepare(`SELECT COUNT(*) AS n FROM sessions`).first<{ n: number }>();
        expect(left?.n).toBe(0);
    });

    it('闲置时长改短，对已经登录的网页会话立即生效', async () => {
        const t = await claimed();
        // 登录时按默认的 1 天算好了到期时间；改成 1 小时之后，过了 1 小时没有请求就失效
        expect((await setIdle(t, '1h')).status).toBe(200);
        t.clock.advance(HOUR + 1);
        expect((await whoami(t, { cookie: t.cookie })).status).toBe(401);
    });

    it('闲置时长改长，也对已经登录的网页会话立即生效（到期时间重算，定时清理也按新的算）', async () => {
        const t = await claimed();
        expect((await setIdle(t, '3d')).status).toBe(200);
        t.clock.advance(2 * DAY);
        expect((await whoami(t, { cookie: t.cookie })).status).toBe(200);
        const row = await db
            .prepare(`SELECT expires_at - last_seen_at AS idle FROM sessions`)
            .first<{ idle: number }>();
        expect(row?.idle).toBe(3 * DAY);
    });

    it('1 小时的设置：每半小时有一次请求就一直有效（顺延的间隔跟着缩短），停下来 1 小时就失效', async () => {
        const t = await claimed();
        expect((await setIdle(t, '1h')).status).toBe(200);
        for (let i = 0; i < 8; i++) {
            t.clock.advance(30 * 60_000);
            expect((await whoami(t, { cookie: t.cookie })).status, `第 ${i + 1} 次`).toBe(200);
        }
        t.clock.advance(HOUR + 1);
        expect((await whoami(t, { cookie: t.cookie })).status).toBe(401);
    });

    it('锁屏期间的请求不顺延：锁着放过了闲置时长，就要重新登录', async () => {
        const t = await claimed();
        expect((await setIdle(t, '6h')).status).toBe(200);
        expect((await t.post('/api/v1/auth/lock', {}, { cookie: t.cookie })).status).toBe(204);
        // 锁屏页面隔一会儿看一眼会话（锁着时也放行），但不算操作
        for (let i = 0; i < 5; i++) {
            t.clock.advance(HOUR);
            expect((await whoami(t, { cookie: t.cookie })).status, `第 ${i + 1} 小时`).toBe(200);
        }
        t.clock.advance(HOUR + 1);
        expect((await whoami(t, { cookie: t.cookie })).status).toBe(401);
    });

    it('App 的会话不受网页的闲置时长管，仍然 90 天', async () => {
        const t = await claimed();
        expect((await setIdle(t, '1h')).status).toBe(200);
        const login = await t.post('/api/v1/auth/login', loginBody({ client: 'app', device_name: '手机' }));
        const { token } = (await login.json()) as { token: string };
        t.clock.advance(30 * DAY);
        expect((await whoami(t, { authorization: `Bearer ${token}` })).status).toBe(200);
    });

    it('地址栏直接打开接口：cookie 不带网页自己的请求头就不算数，需要登录的接口返回 403；附件的文件照常认 cookie，App 的令牌不受影响', async () => {
        const t = await claimed(withFiles());
        // 地址栏、书签打开的请求不带 X-Requested-With
        const direct = { cookie: t.cookie, 'x-requested-with': '' };
        const folders = await t.request('/api/v1/folders', { headers: direct });
        expect(folders.status).toBe(403);
        expect(await errorCode(folders)).toBe('invalid_request');
        expect((await t.request('/api/v1/folders', { headers: { cookie: t.cookie } })).status).toBe(200);
        // 公开的接口照常，只是当作匿名
        expect((await t.request('/api/v1/meta', { headers: direct })).status).toBe(200);
        // 附件的文件和缩略图：页面里的图片、视频、下载链接带不了请求头，照常认 cookie（这里没有这个附件，所以是 404）
        const missing = '/api/v1/files/0192f3a4-0000-7000-8000-000000000001';
        expect((await t.request(missing, { headers: direct })).status).toBe(404);
        expect((await t.request(`${missing}/thumb`, { headers: direct })).status).toBe(404);
        expect((await t.request(missing, { headers: { 'x-requested-with': '' } })).status).toBe(401);
        // 写请求也一样，会话不受影响
        const write = await t.request('/api/v1/auth/logout', {
            method: 'POST',
            headers: { ...direct, origin: ORIGIN },
        });
        expect(write.status).toBe(403);
        expect((await whoami(t, { cookie: t.cookie })).status).toBe(200);
        // App 用 Authorization 请求头，不需要这个头
        const login = await t.post('/api/v1/auth/login', loginBody({ client: 'app', device_name: '手机' }));
        const { token } = (await login.json()) as { token: string };
        expect((await whoami(t, { authorization: `Bearer ${token}`, 'x-requested-with': '' })).status).toBe(200);
    });

    it('一小时内的多次请求不会反复写会话行', async () => {
        const t = await claimed();
        const before = await db.prepare(`SELECT last_seen_at FROM sessions`).first<{ last_seen_at: number }>();
        t.clock.advance(SESSION.touchIntervalMs - 1000);
        await t.request('/api/v1/auth/session', { headers: { cookie: t.cookie } });
        const same = await db.prepare(`SELECT last_seen_at FROM sessions`).first<{ last_seen_at: number }>();
        expect(same?.last_seen_at).toBe(before?.last_seen_at);
        t.clock.advance(2000);
        await t.request('/api/v1/auth/session', { headers: { cookie: t.cookie } });
        const touched = await db.prepare(`SELECT last_seen_at FROM sessions`).first<{ last_seen_at: number }>();
        expect(touched?.last_seen_at).toBe(t.clock.now());
    });

    it('列出会话，并标出当前这一个', async () => {
        const t = await claimed();
        await t.post('/api/v1/auth/login', loginBody({ client: 'app', device_name: '手机' }));
        const res = await t.request('/api/v1/sessions', { headers: { cookie: t.cookie } });
        const { items } = (await res.json()) as { items: { device_name: string; current: boolean }[] };
        expect(items).toHaveLength(2);
        expect(items.filter((s) => s.current).map((s) => s.device_name)).toEqual(['测试浏览器']);
    });
});

describe('再次验证与吊销会话', () => {
    async function withSecondSession() {
        const t = await claimed();
        const other = await t.post('/api/v1/auth/login', loginBody({ client: 'app', device_name: '手机' }));
        const { token, session } = (await other.json()) as { token: string; session: { id: string } };
        return { ...t, otherToken: token, otherId: session.id };
    }
    const del = (t: Awaited<ReturnType<typeof withSecondSession>>, id: string) =>
        t.request(`/api/v1/sessions/${id}`, { method: 'DELETE', headers: { cookie: t.cookie, origin: ORIGIN } });

    it('刚登录时算作已验证，可以吊销别的会话；被吊销的会话立即失效', async () => {
        const t = await withSecondSession();
        expect((await del(t, t.otherId)).status).toBe(204);
        const me = await t.request('/api/v1/auth/session', { headers: { authorization: `Bearer ${t.otherToken}` } });
        expect(me.status).toBe(401);
    });

    it('超过 5 分钟后需要再次验证；验证通过后可以操作', async () => {
        const t = await withSecondSession();
        t.clock.advance(SESSION.reauthWindowMs + 1000);
        const denied = await del(t, t.otherId);
        expect(denied.status).toBe(403);
        expect(await errorCode(denied)).toBe('reauth_required');

        const wrong = await t.post('/api/v1/auth/reauth', { login_auth: WRONG }, { cookie: t.cookie });
        expect(wrong.status).toBe(401);
        expect((await del(t, t.otherId)).status).toBe(403);

        const ok = await t.post('/api/v1/auth/reauth', { login_auth: PASSWORD }, { cookie: t.cookie });
        expect(ok.status).toBe(200);
        expect((await del(t, t.otherId)).status).toBe(204);
    });

    it('再次验证的失败不占用匿名写入预算', async () => {
        const t = await withSecondSession();
        await t.post('/api/v1/auth/reauth', { login_auth: WRONG }, { cookie: t.cookie });
        const row = await db
            .prepare(`SELECT COALESCE(SUM(anon_writes), 0) AS n FROM usage_daily`)
            .first<{ n: number }>();
        expect(row?.n).toBe(0);
    });

    it('吊销不存在的会话返回 404', async () => {
        const t = await withSecondSession();
        expect((await del(t, 'no-such-session')).status).toBe(404);
    });
});
