// 锁屏（docs/07-auth.md 第 6.1 节）：锁住当前会话；锁着时只能看自己的会话、解锁、登出。
import { env } from 'cloudflare:workers';
import { beforeEach, describe, expect, it } from 'vitest';
import { SESSION, THROTTLE } from '../src/config';
import type { Env } from '../src/env';
import type { ErrorBody } from '../src/errors';
import { authValue, createClaimedApp, PASSWORD, resetDatabase, sessionCookie } from './helpers';

const db = (env as unknown as Env).DB;
const errorCode = async (res: Response) => ((await res.json()) as ErrorBody).error.code;

type Claimed = Awaited<ReturnType<typeof createClaimedApp>>;
let t: Claimed;
const get = (path: string, cookie = t.cookie) => t.request(path, { headers: { cookie } });
const lock = (cookie = t.cookie) => t.post('/api/v1/auth/lock', {}, { cookie });
const unlock = (loginAuth = PASSWORD, cookie = t.cookie) =>
    t.post('/api/v1/auth/reauth', { login_auth: loginAuth }, { cookie });
const session = async (cookie = t.cookie) =>
    (await (await get('/api/v1/auth/session', cookie)).json()) as { locked: boolean };

beforeEach(async () => {
    await resetDatabase();
    t = await createClaimedApp();
});

describe('锁屏', () => {
    it('锁着时需要登录的接口一律 423 session_locked；能看自己的会话（locked 为真）、能登出', async () => {
        expect((await get('/api/v1/folders')).status).toBe(200);
        expect(await session()).toMatchObject({ locked: false });

        expect((await lock()).status).toBe(204);
        for (const path of ['/api/v1/folders', '/api/v1/notes', '/api/v1/preferences', '/api/v1/sessions']) {
            const res = await get(path);
            expect(res.status, path).toBe(423);
            expect(await errorCode(res)).toBe('session_locked');
        }
        const write = await t.post('/api/v1/sync/push?scope=normal', { mutations: [] }, { cookie: t.cookie });
        expect(write.status).toBe(423);
        expect(await session()).toMatchObject({ locked: true });
        // 再锁一次没有关系
        expect((await lock()).status).toBe(204);

        expect((await t.post('/api/v1/auth/logout', {}, { cookie: t.cookie })).status).toBe(204);
        expect((await get('/api/v1/auth/session')).status).toBe(401);
    });

    it('匿名可读的接口照常；锁着时实例信息里的标题是默认的', async () => {
        await t.send('PATCH', '/api/v1/preferences', { app_title: '老王的笔记本' }, { cookie: t.cookie });
        const title = async () => ((await (await get('/api/v1/meta')).json()) as { title: string }).title;
        expect(await title()).toBe('老王的笔记本');
        await lock();
        const meta = await get('/api/v1/meta');
        expect(meta.status).toBe(200);
        expect(await title()).toBe('SecureNote');
        expect((await get('/api/v1/auth/params')).status).toBe(200);
    });

    it('用主密码解锁（就是一次再次验证）：之后一切照常；密码不对不解锁，试错次数过多时锁定', async () => {
        await lock();
        const wrong = await unlock(authValue(9));
        expect(wrong.status).toBe(401);
        expect(await session()).toMatchObject({ locked: true });

        expect((await unlock()).status).toBe(200);
        expect(await session()).toMatchObject({ locked: false });
        expect((await get('/api/v1/folders')).status).toBe(200);

        await lock();
        for (let i = 0; i < THROTTLE.threshold; i++) await unlock(authValue(9));
        const locked = await unlock();
        expect(locked.status).toBe(423);
        expect(await errorCode(locked)).toBe('locked_out');
        expect(await session()).toMatchObject({ locked: true });
    });

    it('锁屏让私密笔记本上锁，「最近再次验证过」也作废', async () => {
        const id = (await (await get('/api/v1/auth/session')).json()) as { id: string };
        await db
            .prepare(`UPDATE sessions SET vault_unlocked_until = ?2, vault_unlock_started = ?3 WHERE id = ?1`)
            .bind(id.id, t.clock.now() + 60_000, t.clock.now())
            .run();
        await lock();
        const row = await db
            .prepare(`SELECT reauth_at, vault_unlocked_until, locked_at FROM sessions WHERE id = ?1`)
            .bind(id.id)
            .first<{ reauth_at: number | null; vault_unlocked_until: number | null; locked_at: number | null }>();
        expect(row).toEqual({ reauth_at: null, vault_unlocked_until: null, locked_at: t.clock.now() });
        await unlock();
        // 解锁就是刚刚再次验证过：敏感操作可以直接做；私密笔记本仍然要自己解锁
        expect((await t.post('/api/v1/passkeys/options', {}, { cookie: t.cookie })).status).not.toBe(403);
        expect((await get('/api/v1/sync/changes?scope=vault&cursor=0')).status).toBe(423);
    });

    it('只锁这一个会话：别的设备不受影响；在锁着的设备上重新登录得到的是新会话', async () => {
        const other = await t.post('/api/v1/auth/login', { login_auth: PASSWORD, device_name: 'x', client: 'web' });
        const otherCookie = sessionCookie(other);
        await lock();
        expect((await get('/api/v1/folders', otherCookie)).status).toBe(200);
        expect((await get('/api/v1/folders')).status).toBe(423);
        // 锁着的会话到期照样作废
        t.clock.advance(SESSION.webIdleMs + 1000);
        expect((await get('/api/v1/auth/session')).status).toBe(401);
    });
});

describe('服务端判断闲置（D39）', () => {
    const MINUTE = 60_000;
    const setAutoLock = (value: string, cookie = t.cookie) =>
        t.send('PATCH', '/api/v1/preferences', { auto_lock: value }, { cookie });
    const report = (cookie = t.cookie) => t.post('/api/v1/auth/activity', {}, { cookie });
    /** 5 分钟的设置下，服务端锁屏的界线：锁屏时长加 3 分钟的宽限 */
    const LIMIT = 5 * MINUTE + SESSION.activityGraceMs;

    it('关着自动锁屏（默认）：网页会话只有后台请求、很久没有操作也不锁', async () => {
        for (let i = 0; i < 4; i++) {
            t.clock.advance(30 * MINUTE);
            expect((await get('/api/v1/folders')).status).toBe(200);
        }
        expect(await session()).toMatchObject({ locked: false });
    });

    it('开着自动锁屏：只有后台请求、没有操作，超过锁屏时长加 3 分钟后，下一个请求把会话锁上（423），私密笔记本随之上锁', async () => {
        expect((await setAutoLock('5m')).status).toBe(200);
        // 后台同步不算操作，但没到界线时照常
        t.clock.advance(LIMIT - MINUTE);
        expect((await get('/api/v1/folders')).status).toBe(200);
        t.clock.advance(MINUTE);
        expect((await get('/api/v1/folders')).status).toBe(200);

        t.clock.advance(1);
        const res = await get('/api/v1/folders');
        expect(res.status).toBe(423);
        expect(await errorCode(res)).toBe('session_locked');
        expect(await session()).toMatchObject({ locked: true });
        const row = await db
            .prepare(`SELECT locked_at, reauth_at, vault_unlocked_until FROM sessions`)
            .first<{ locked_at: number | null; reauth_at: number | null; vault_unlocked_until: number | null }>();
        expect(row).toEqual({ locked_at: t.clock.now(), reauth_at: null, vault_unlocked_until: null });
    });

    it('页面关着时第一个请求就锁：先看会话（刷新页面）得到 locked 为真；附件的文件也一样拿不到', async () => {
        await setAutoLock('5m');
        t.clock.advance(LIMIT + 1);
        expect(await session()).toMatchObject({ locked: true });
        expect((await get('/api/v1/files/a1b2c3')).status).toBe(423);
    });

    it('报告操作就从那时重新计时：每 6 分钟报一次，一直不锁；锁屏时长内只有后台请求也不锁', async () => {
        await setAutoLock('5m');
        for (let i = 0; i < 6; i++) {
            t.clock.advance(6 * MINUTE);
            expect((await report()).status, `第 ${i + 1} 次`).toBe(204);
            t.clock.advance(MINUTE);
            expect((await get('/api/v1/folders')).status).toBe(200);
        }
        expect(await session()).toMatchObject({ locked: false });
    });

    it('已经超时再报告操作也没用：报告本身就被锁上（423）；解锁算一次操作，从解锁时重新计时', async () => {
        await setAutoLock('5m');
        t.clock.advance(LIMIT + 1);
        const late = await report();
        expect(late.status).toBe(423);
        expect(await errorCode(late)).toBe('session_locked');
        expect(await session()).toMatchObject({ locked: true });

        expect((await unlock()).status).toBe(200);
        t.clock.advance(LIMIT);
        expect((await get('/api/v1/folders')).status).toBe(200);
        t.clock.advance(1);
        expect((await get('/api/v1/folders')).status).toBe(423);
    });

    it('锁着时报告操作不算（423），解锁之后才算', async () => {
        await setAutoLock('5m');
        const before = t.clock.now();
        await lock();
        t.clock.advance(MINUTE);
        expect((await report()).status).toBe(423);
        const row = await db.prepare(`SELECT active_at FROM sessions`).first<{ active_at: number }>();
        expect(row?.active_at).toBe(before);
        expect((await unlock()).status).toBe(200);
        const after = await db.prepare(`SELECT active_at FROM sessions`).first<{ active_at: number }>();
        expect(after?.active_at).toBe(t.clock.now());
    });

    it('改了自动锁屏的设置，没锁着的网页会话都从现在起算：关着时不报操作，打开的这一刻不会按很久以前算', async () => {
        const other = await t.post('/api/v1/auth/login', { login_auth: PASSWORD, device_name: 'x', client: 'web' });
        const otherCookie = sessionCookie(other);
        t.clock.advance(3 * 60 * MINUTE);
        expect((await setAutoLock('1m')).status).toBe(200);
        expect((await get('/api/v1/folders')).status).toBe(200);
        expect((await get('/api/v1/folders', otherCookie)).status).toBe(200);
        // 之后照常按 1 分钟加 3 分钟算：两个会话都没报过操作，一起锁上
        t.clock.advance(MINUTE + SESSION.activityGraceMs + 1);
        expect((await get('/api/v1/folders')).status).toBe(423);
        expect((await get('/api/v1/folders', otherCookie)).status).toBe(423);
    });

    it('只锁闲置的那个会话：另一个一直在报操作的照常', async () => {
        const other = await t.post('/api/v1/auth/login', { login_auth: PASSWORD, device_name: 'x', client: 'web' });
        const otherCookie = sessionCookie(other);
        await setAutoLock('5m');
        for (let i = 0; i < 4; i++) {
            t.clock.advance(3 * MINUTE);
            expect((await report(otherCookie)).status).toBe(204);
        }
        expect((await get('/api/v1/folders')).status).toBe(423);
        expect((await get('/api/v1/folders', otherCookie)).status).toBe(200);
    });

    it('App 的会话不按这个锁（靠应用锁）', async () => {
        await setAutoLock('1m');
        const login = await t.post('/api/v1/auth/login', {
            login_auth: PASSWORD,
            device_name: 'Pixel',
            client: 'app',
        });
        const { token } = (await login.json()) as { token: string };
        t.clock.advance(60 * MINUTE);
        const res = await t.request('/api/v1/folders', { headers: { authorization: `Bearer ${token}` } });
        expect(res.status).toBe(200);
    });

    it('这一列加上之前登录的会话（没有操作记录）按最后一次请求算', async () => {
        await setAutoLock('5m');
        await db.prepare(`UPDATE sessions SET active_at = NULL`).run();
        t.clock.advance(LIMIT);
        expect((await get('/api/v1/folders')).status).toBe(200);
        t.clock.advance(1);
        expect((await get('/api/v1/folders')).status).toBe(423);
    });
});
