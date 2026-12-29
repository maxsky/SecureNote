// 邮件通知（docs/16-deployment.md 第 5.3 节）：什么时候发、一天发多少、邮件里写什么、关掉之后、发不出去时。
// 发信绑定换成了一个假的（helpers.ts 的 fakeMailer），发出去的邮件都记在它的 sent 里。
// 备份和分享熔断的通知分别在 backups.test.ts 和 share-breaker.test.ts，Passkey 登录的在 passkeys.test.ts。
import { env } from 'cloudflare:workers';
import { beforeEach, describe, expect, it } from 'vitest';
import { createServices } from '../src/container';
import type { Env } from '../src/env';
import { utcDay } from '../src/infra/clock';
import { Database } from '../src/infra/database';
import { NotifyRepository } from '../src/repositories/notify.repository';
import { runScheduled } from '../src/scheduled';
import {
    authValue,
    createClaimedApp,
    deployBindings,
    deviceCookie,
    fakeMailer,
    INSTANCE_SECRET,
    KDF,
    PASSWORD,
    resetDatabase,
    SETUP_TOKEN,
    withFiles,
} from './helpers';
import { apply, type Claimed, get, id, noteCreate } from './notes-helpers';
import { createVault, unlock, WRONG_VAULT_PASSWORD } from './vault-helpers';

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const RESET_TOKEN = 'test-reset-token-0123456789abcdef';
const db = (env as unknown as Env).DB;

interface NotificationJson {
    configured: boolean;
    from: string | null;
    to: string | null;
    events: Record<string, boolean>;
    daily_max: number;
    today: { sent: number; skipped: number };
    last_failure: { at: number; kind: string; error: string } | null;
}

let mail: ReturnType<typeof fakeMailer>;
let t: Claimed;

beforeEach(async () => {
    await resetDatabase();
    mail = fakeMailer();
    t = await createClaimedApp(mail.bindings);
});

/** 主密码登录。cookie 是带去的设备 cookie，默认不带：从一个没登录过的浏览器登录 */
const login = (ip = '203.0.113.45', auth = PASSWORD, device = '工作电脑', cookie = '') =>
    t.post(
        '/api/v1/auth/login',
        { login_auth: auth, device_name: device, client: 'web' },
        { 'CF-Connecting-IP': ip, ...(cookie ? { cookie } : {}) },
    );

/** App 的主密码登录：没有 cookie，设备令牌放在请求体里 */
const appLogin = (deviceToken?: string, cookie = '') =>
    t.post(
        '/api/v1/auth/login',
        {
            login_auth: PASSWORD,
            device_name: 'Pixel 9',
            client: 'app',
            ...(deviceToken === undefined ? {} : { device_token: deviceToken }),
        },
        { 'CF-Connecting-IP': '203.0.113.45', ...(cookie ? { cookie } : {}) },
    );

const notifications = async (): Promise<NotificationJson> =>
    (await (await get(t, '/api/v1/instance/notifications')).json()) as NotificationJson;
const patch = (body: unknown) => t.send('PATCH', '/api/v1/instance/notifications', body, { cookie: t.cookie });
const sendTest = () => t.post('/api/v1/instance/notifications/test', {}, { cookie: t.cookie });
const tick = () => runScheduled({ ...deployBindings(), ...mail.bindings }, t.runtime, t.clock);
const errorCode = async (res: Response): Promise<string> =>
    ((await res.json()) as { error: { code: string } }).error.code;

/** 第几封邮件的纯文本 */
const text = (index: number): string => mail.state.sent[index]?.text ?? '';

async function setUsage(columns: Record<string, number>, day = utcDay(t.clock.now())): Promise<void> {
    const names = Object.keys(columns);
    await db
        .prepare(
            `INSERT INTO usage_daily (day, ${names.join(', ')}) VALUES (?1, ${names.map((_, i) => `?${i + 2}`).join(', ')})
             ON CONFLICT (day) DO UPDATE SET ${names.map((name) => `${name} = excluded.${name}`).join(', ')}`,
        )
        .bind(day, ...Object.values(columns))
        .run();
}

describe('没有配置发信', () => {
    it('不发任何邮件；设置页说明没有配置；测试邮件返回 503', async () => {
        await resetDatabase();
        t = await createClaimedApp();
        expect((await login()).status).toBe(200);
        expect(await notifications()).toMatchObject({ configured: false, from: null, to: null });
        const res = await sendTest();
        expect(res.status).toBe(503);
        expect(await errorCode(res)).toBe('not_configured');
    });
});

describe('测试邮件', () => {
    it('发到部署里写的收件地址，带 HTML 和纯文本两个版本，计入今天的封数', async () => {
        expect((await sendTest()).status).toBe(204);
        expect(mail.state.sent).toHaveLength(1);
        const sent = mail.state.sent[0]!;
        expect(sent).toMatchObject({
            from: 'securenote@example.com',
            to: 'owner@example.com',
            subject: '测试邮件 · SecureNote',
        });
        expect(sent.html).toMatch(/^<!doctype html>/);
        expect(sent.html).toContain('<meta name="color-scheme" content="light dark">');
        expect(sent.html).toContain('prefers-color-scheme: dark');
        expect(sent.html).toContain('href="http://localhost/settings/notifications"');
        expect(sent.text).toContain('localhost');
        expect(await notifications()).toMatchObject({
            configured: true,
            from: 'securenote@example.com',
            to: 'owner@example.com',
            today: { sent: 1, skipped: 0 },
        });
    });
});

describe('新设备登录', () => {
    it('从没登录过的浏览器登录发一封：设备名、方式、IP 段和时间，没有完整的 IP；认领不发', async () => {
        expect(mail.state.sent).toHaveLength(0);
        expect((await login()).status).toBe(200);
        expect(mail.subjects()).toEqual(['新设备登录 · SecureNote']);
        for (const part of ['工作电脑', '主密码', '203.0.113.0/24', '2026-11-26 12:00 UTC']) {
            expect(text(0)).toContain(part);
            expect(mail.state.sent[0]!.html).toContain(part);
        }
        expect(JSON.stringify(mail.state.sent)).not.toContain('203.0.113.45');
    });

    it('带着认得的设备 cookie 登录不发：认领用的浏览器、登录过的浏览器都认得', async () => {
        expect((await login(undefined, PASSWORD, '工作电脑', t.device)).status).toBe(200);
        expect(mail.state.sent).toHaveLength(0);

        const first = await login('198.51.100.1');
        const device = deviceCookie(first);
        expect(device).toMatch(/^__Host-sn_device=[A-Za-z0-9_-]{43}$/);
        expect(first.headers.getSetCookie().find((value) => value.startsWith('__Host-sn_device='))).toMatch(
            /HttpOnly; Secure; SameSite=Strict$/,
        );
        expect(mail.state.sent).toHaveLength(1);
        // 同一个浏览器再登录：设备令牌不变，不再发
        const again = await login('198.51.100.1', PASSWORD, '工作电脑', device);
        expect(deviceCookie(again)).toBe(device);
        expect(mail.state.sent).toHaveLength(1);
        // 另一个没登录过的浏览器：同一类一天可以发多封
        await login('198.51.100.2');
        expect(mail.subjects()).toEqual(Array(2).fill('新设备登录 · SecureNote'));
    });

    it('认不出的设备 cookie（写法不对、数据库里没有）当作新设备', async () => {
        await login(undefined, PASSWORD, '工作电脑', '__Host-sn_device=not-a-token');
        await login(undefined, PASSWORD, '工作电脑', `__Host-sn_device=${'A'.repeat(43)}`);
        expect(mail.state.sent).toHaveLength(2);
    });

    it('App：设备令牌在响应体里，下次登录带回来就认得；写法不对、数据库里没有都当作新设备，登录照常成功', async () => {
        const first = await appLogin();
        expect(first.status).toBe(200);
        expect(first.headers.getSetCookie().some((value) => value.startsWith('__Host-sn_device='))).toBe(false);
        const grant = (await first.json()) as { token: string | null; device_token: string | null };
        expect(grant.token).toBeTruthy();
        expect(grant.device_token).toMatch(/^[A-Za-z0-9_-]{43}$/);
        expect(mail.state.sent).toHaveLength(1);

        // 带回来：认得，不发，令牌不变
        const again = await appLogin(grant.device_token!);
        expect(again.status).toBe(200);
        expect(((await again.json()) as { device_token: string }).device_token).toBe(grant.device_token);
        expect(mail.state.sent).toHaveLength(1);

        expect((await appLogin('not-a-token')).status).toBe(200);
        expect((await appLogin('A'.repeat(43))).status).toBe(200);
        expect(mail.state.sent).toHaveLength(3);
    });

    it('设备令牌各认各的：App 不认设备 cookie，Web 不认请求体里的设备令牌；Web 的响应里 device_token 是 null', async () => {
        // 带着认领用的浏览器的设备 cookie，App 仍是新设备
        expect((await appLogin(undefined, t.device)).status).toBe(200);
        expect(mail.state.sent).toHaveLength(1);
        const { device_token: appDevice } = (await (await appLogin()).json()) as { device_token: string };
        expect(mail.state.sent).toHaveLength(2);

        // Web 把 App 的设备令牌放进请求体：不算数
        const web = await t.post(
            '/api/v1/auth/login',
            { login_auth: PASSWORD, device_name: '工作电脑', client: 'web', device_token: appDevice },
            { 'CF-Connecting-IP': '203.0.113.45' },
        );
        expect(web.status).toBe(200);
        expect(((await web.json()) as { device_token: string | null }).device_token).toBeNull();
        expect(mail.state.sent).toHaveLength(3);
    });

    it('在「登录的设备」里移除会话之后，那台设备再登录算新设备；自己登出不算', async () => {
        const res = await login();
        const device = deviceCookie(res);
        const { session } = (await res.json()) as { session: { id: string } };
        expect((await t.send('DELETE', `/api/v1/sessions/${session.id}`, undefined, { cookie: t.cookie })).status).toBe(
            204,
        );
        await login(undefined, PASSWORD, '工作电脑', device);
        expect(mail.state.sent).toHaveLength(2);

        expect((await t.post('/api/v1/auth/logout', {}, { cookie: t.cookie })).status).toBe(204);
        await login(undefined, PASSWORD, '工作电脑', t.device);
        expect(mail.state.sent).toHaveLength(2);
    });

    it('用 RESET_TOKEN 重置之后，所有设备都算新设备', async () => {
        await t.post(
            '/api/v1/recover',
            { reset_token: RESET_TOKEN, salt: 'AAAAAAAAAAAAAAAAAAAAAA', kdf: KDF, login_auth: PASSWORD },
            {},
            { RESET_TOKEN },
        );
        expect(mail.subjects()).toEqual(['主密码已重置 · SecureNote']);
        await login(undefined, PASSWORD, '工作电脑', t.device);
        expect(mail.subjects()).toEqual(['主密码已重置 · SecureNote', '新设备登录 · SecureNote']);
    });

    it('很久没用来登录、也没有会话的设备，定时清理时忘掉', async () => {
        t.clock.advance(401 * DAY);
        await runScheduled(deployBindings(), t.runtime, t.clock, true);
        expect(await db.prepare(`SELECT COUNT(*) AS n FROM known_devices`).first('n')).toBe(0);
        await login(undefined, PASSWORD, '工作电脑', t.device);
        expect(mail.subjects()).toEqual(['新设备登录 · SecureNote']);
    });

    it('输错的登录不发', async () => {
        expect((await login(undefined, authValue(9))).status).toBe(401);
        expect(mail.state.sent).toHaveLength(0);
    });

    it('设备名里的 HTML 被转义', async () => {
        await login(undefined, PASSWORD, '<img src=x onerror=alert(1)>');
        const html = mail.state.sent[0]!.html;
        expect(html).not.toContain('<img src=x');
        expect(html).toContain('&lt;img src=x onerror=alert(1)&gt;');
    });

    it('语言跟着偏好：改成英文之后发英文的', async () => {
        expect((await t.send('PATCH', '/api/v1/preferences', { language: 'en' }, { cookie: t.cookie })).status).toBe(
            200,
        );
        await login();
        expect(mail.subjects()).toEqual(['New device signed in · SecureNote']);
        expect(mail.state.sent[0]!.html).toContain('<html lang="en">');
        expect(text(0)).toContain('Master password');
    });
});

describe('开关和上限', () => {
    it('关掉一类就不再发这一类；测试邮件不受开关影响', async () => {
        const res = await patch({ events: { new_device: false } });
        expect(res.status).toBe(200);
        expect(((await res.json()) as NotificationJson).events).toMatchObject({ new_device: false, security: true });
        await login();
        expect(mail.state.sent).toHaveLength(0);
        await sendTest();
        expect(mail.subjects()).toEqual(['测试邮件 · SecureNote']);
    });

    it('修改需要最近再次验证过；超出范围的上限被拒绝', async () => {
        expect((await patch({ daily_max: 0 })).status).toBe(400);
        expect((await patch({ daily_max: 101 })).status).toBe(400);
        t.clock.advance(6 * MINUTE);
        const res = await patch({ events: { security: false } });
        expect(res.status).toBe(403);
        expect(await errorCode(res)).toBe('reauth_required');
        expect((await notifications()).events.security).toBe(true);
    });

    it('合计到了上限：之后的不发、只计数；最后一封里写明', async () => {
        expect((await patch({ daily_max: 2 })).status).toBe(200);
        for (let n = 0; n < 4; n++) expect((await login()).status).toBe(200);
        expect(mail.state.sent).toHaveLength(2);
        expect(text(0)).not.toContain('每日上限');
        expect(text(1)).toContain('今天已经发了 2 封通知，到了每日上限');
        expect((await notifications()).today).toEqual({ sent: 2, skipped: 2 });
        // 第二天重新算
        t.clock.advance(DAY);
        await login();
        expect(mail.state.sent).toHaveLength(3);
    });

    it('几个请求同时占名额也不会超额', async () => {
        const repo = new NotifyRepository(new Database(db));
        const results = await Promise.all(Array.from({ length: 10 }, () => repo.claim('2026-12-01', 3)));
        expect(results.filter((sent) => sent !== null).sort()).toEqual([1, 2, 3]);
    });
});

describe('锁定不发', () => {
    it('登录、再次验证、私密笔记本解锁连续输错被锁定，都不发邮件', async () => {
        for (let n = 0; n < 5; n++) expect((await login('198.51.100.7', authValue(9))).status).toBe(401);
        expect((await login('198.51.100.7', authValue(9))).status).toBe(423);
        for (let n = 0; n < 5; n++) {
            const res = await t.post('/api/v1/auth/reauth', { login_auth: authValue(9) }, { cookie: t.cookie });
            expect(res.status).toBe(401);
        }
        await createVault(t);
        for (let n = 0; n < 5; n++) expect((await unlock(t, WRONG_VAULT_PASSWORD)).status).toBe(401);
        expect(mail.state.sent).toHaveLength(0);
        expect((await notifications()).today).toEqual({ sent: 0, skipped: 0 });
    });
});

describe('主密码', () => {
    it('修改主密码发一封，写明是哪台设备', async () => {
        const res = await t.send(
            'PUT',
            '/api/v1/auth/password',
            { current_login_auth: PASSWORD, salt: 'AAAAAAAAAAAAAAAAAAAAAA', kdf: KDF, login_auth: authValue(42) },
            { cookie: t.cookie },
        );
        expect(res.status).toBe(204);
        expect(mail.subjects()).toEqual(['主密码已修改 · SecureNote']);
        expect(text(0)).toContain('测试浏览器');
    });

    it('用 RESET_TOKEN 重置发一封，邮件里没有令牌', async () => {
        const res = await t.post(
            '/api/v1/recover',
            { reset_token: RESET_TOKEN, salt: 'AAAAAAAAAAAAAAAAAAAAAA', kdf: KDF, login_auth: authValue(42) },
            { 'CF-Connecting-IP': '192.0.2.10' },
            { RESET_TOKEN },
        );
        expect(res.status).toBe(204);
        expect(mail.subjects()).toEqual(['主密码已重置 · SecureNote']);
        expect(text(0)).toContain('192.0.2.0/24');
        expect(JSON.stringify(mail.state.sent)).not.toContain(RESET_TOKEN);
    });
});

describe('状态类：定时任务检查', () => {
    it('写保护：进入时发一封，之后的检查不再发；第二天回到正常，再进入再发', async () => {
        await setUsage({ rows_written: 100_000 });
        await tick();
        expect(mail.subjects()).toEqual(['今天的写入额度用完了 · SecureNote']);
        expect(text(0)).toContain('100,000 / 80,000');
        await tick();
        await tick();
        expect(mail.state.sent).toHaveLength(1);

        t.clock.advance(DAY);
        await tick();
        expect(mail.state.sent).toHaveLength(1);
        await setUsage({ rows_written: 100_000 });
        await tick();
        expect(mail.state.sent).toHaveLength(2);
    });

    it('请求预算用完', async () => {
        await setUsage({ requests: 90_000 });
        await tick();
        expect(mail.subjects()).toEqual(['今天的请求额度用完了 · SecureNote']);
    });

    it('数据库到预警线：发一封；降下来之后再到，再发', async () => {
        t.runtime.usage.databaseBytes = 420_000_000;
        await tick();
        expect(mail.subjects()).toEqual(['数据库快满了 · SecureNote']);
        expect(text(0)).toContain('420 MB');
        // 这一轮结束时，运行时记下的大小换成了刚查到的真实大小（很小）
        await tick();
        expect(mail.state.sent).toHaveLength(1);
        t.runtime.usage.databaseBytes = 420_000_000;
        await tick();
        expect(mail.state.sent).toHaveLength(2);
    });

    it('附件存储用到 80%：发一封', async () => {
        await resetDatabase();
        t = await createClaimedApp({ ...mail.bindings, ...withFiles() });
        await db.prepare(`UPDATE instance SET r2_bytes_used = r2_quota_bytes * 0.85`).run();
        await tick();
        expect(mail.subjects()).toEqual(['附件存储快满了 · SecureNote']);
        await tick();
        expect(mail.state.sent).toHaveLength(1);
    });

    it('这一类关着时不发也不记；打开之后还在这个状态里，下一次检查就发', async () => {
        expect((await patch({ events: { budget: false } })).status).toBe(200);
        await setUsage({ rows_written: 100_000 });
        await tick();
        expect(mail.state.sent).toHaveLength(0);
        expect((await patch({ events: { budget: true } })).status).toBe(200);
        await tick();
        expect(mail.subjects()).toEqual(['今天的写入额度用完了 · SecureNote']);
    });
});

describe('备份出错', () => {
    it('同一份备份出错到第三次发一封，之后不再为它发；换一份重新数', async () => {
        const services = createServices({ ...deployBindings(), ...mail.bindings }, t.runtime, t.clock);
        const started = t.clock.now();
        for (let n = 0; n < 5; n++) await services.notify.backupFailed('backup-1', started);
        expect(mail.subjects()).toEqual(['定期备份出错 · SecureNote']);
        expect(text(0)).toContain('已经出错 3 次');
        for (let n = 0; n < 3; n++) await services.notify.backupFailed('backup-2', started);
        expect(mail.state.sent).toHaveLength(2);
    });
});

describe('发不出去', () => {
    it('不影响登录；记下最近一次失败，邮箱地址被隐去；测试邮件返回 502；之后发成功就清掉', async () => {
        mail.state.failWith = 'E_SENDER_NOT_VERIFIED: email from securenote@example.com not allowed';
        expect((await login()).status).toBe(200);
        const failure = (await notifications()).last_failure!;
        expect(failure).toMatchObject({ kind: 'new_device', at: t.clock.now() });
        expect(failure.error).toContain('E_SENDER_NOT_VERIFIED');
        expect(failure.error).toContain('<address>');
        expect(failure.error).not.toContain('securenote@example.com');

        const res = await sendTest();
        expect(res.status).toBe(502);
        expect(await errorCode(res)).toBe('email_failed');

        mail.state.failWith = null;
        expect((await sendTest()).status).toBe(204);
        expect((await notifications()).last_failure).toBeNull();
    });
});

describe('邮件里没有不该有的东西', () => {
    it('走一遍登录、输错、改密码、重置：没有密码、令牌、机密、完整的 IP 和会话 cookie', async () => {
        const device = deviceCookie(await login()).split('=')[1]!;
        for (let n = 0; n < 5; n++) await login('198.51.100.7', authValue(9));
        await t.send(
            'PUT',
            '/api/v1/auth/password',
            { current_login_auth: PASSWORD, salt: 'AAAAAAAAAAAAAAAAAAAAAA', kdf: KDF, login_auth: authValue(42) },
            { cookie: t.cookie },
        );
        await t.post(
            '/api/v1/recover',
            { reset_token: RESET_TOKEN, salt: 'AAAAAAAAAAAAAAAAAAAAAA', kdf: KDF, login_auth: authValue(43) },
            { 'CF-Connecting-IP': '192.0.2.10' },
            { RESET_TOKEN },
        );
        expect(mail.subjects()).toEqual([
            '新设备登录 · SecureNote',
            '主密码已修改 · SecureNote',
            '主密码已重置 · SecureNote',
        ]);
        const all = JSON.stringify(mail.state.sent);
        const cookieValue = t.cookie.split('=')[1]!;
        for (const secret of [
            PASSWORD,
            authValue(9),
            authValue(42),
            RESET_TOKEN,
            SETUP_TOKEN,
            INSTANCE_SECRET,
            cookieValue,
            device,
            t.device.split('=')[1]!,
            '203.0.113.45',
            '198.51.100.7',
            '192.0.2.10',
        ]) {
            expect(all).not.toContain(secret);
        }
    });

    it('有笔记和分享的实例上把各类邮件都发一遍：没有笔记的标题、正文和分享链接', async () => {
        const title = '标题里的暗号 TitleMarker8F3A';
        const body = '正文里的暗号 BodyMarker71C2';
        await apply(t, noteCreate(10, { title, markdown: body, excerpt: body }));
        const share = await t.post(`/api/v1/notes/${id(10)}/shares`, { expires_in_hours: 24 }, { cookie: t.cookie });
        expect(share.status).toBe(200);
        const { token, share: created } = (await share.json()) as { token: string; share: { id: string } };

        expect((await sendTest()).status).toBe(204);
        await login();
        await t.send(
            'PUT',
            '/api/v1/auth/password',
            { current_login_auth: PASSWORD, salt: 'AAAAAAAAAAAAAAAAAAAAAA', kdf: KDF, login_auth: authValue(42) },
            { cookie: t.cookie },
        );
        await setUsage({ rows_written: 100_000, requests: 90_000 });
        t.runtime.usage.databaseBytes = 420_000_000;
        await tick();
        const services = createServices({ ...deployBindings(), ...mail.bindings }, t.runtime, t.clock);
        for (let n = 0; n < 3; n++) await services.notify.backupFailed('backup-1', t.clock.now());
        // 分享熔断的邮件只带请求数和阈值（触发它要调 Cloudflare 的接口，在 share-breaker.test.ts 里测）
        await services.notify.send({ kind: 'breaker_tripped', requests: 5000, threshold: 4000 });
        expect(mail.state.sent.length).toBeGreaterThanOrEqual(8);

        const all = JSON.stringify(mail.state.sent);
        for (const secret of ['TitleMarker8F3A', 'BodyMarker71C2', '暗号', token, created.id]) {
            expect(all).not.toContain(secret);
        }
    });
});
