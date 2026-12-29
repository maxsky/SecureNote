import { env } from 'cloudflare:workers';
import { beforeEach, describe, expect, it } from 'vitest';
import { SESSION } from '../src/config';
import type { Env } from '../src/env';
import type { ErrorBody } from '../src/errors';
import { NUMERIC_LIMITS } from '../src/settings';
import { authValue, createClaimedApp, createTestApp, ORIGIN, PASSWORD, resetDatabase } from './helpers';

const db = (env as unknown as Env).DB;
const errorCode = async (res: Response) => ((await res.json()) as ErrorBody).error.code;

type Claimed = Awaited<ReturnType<typeof createClaimedApp>>;
const get = (t: Claimed, path: string) => t.request(path, { headers: { cookie: t.cookie } });
const patchSettings = (t: Claimed, body: unknown) =>
    t.send('PATCH', '/api/v1/instance/settings', body, { cookie: t.cookie });

interface SettingsBody {
    limits: Record<string, number | boolean>;
    storage_quota_bytes: number;
    ranges: Record<string, { min: number; max: number; default: number }>;
}

/** 直接把当天的用量改成指定的值，模拟「今天已经用了这么多」。 */
async function setUsage(t: Claimed, fields: Record<string, number>): Promise<void> {
    const day = new Date(t.clock.now()).toISOString().slice(0, 10);
    const cols = Object.keys(fields);
    await db
        .prepare(
            `INSERT INTO usage_daily (day, ${cols.join(', ')}) VALUES (?1, ${cols.map((_, i) => `?${i + 2}`).join(', ')})
             ON CONFLICT (day) DO UPDATE SET ${cols.map((c) => `${c} = excluded.${c}`).join(', ')}`,
        )
        .bind(day, ...Object.values(fields))
        .run();
}

beforeEach(resetDatabase);

describe('接口的安全响应头', () => {
    it('每个接口响应都带安全响应头', async () => {
        const res = await createTestApp().request('/api/v1/meta');
        expect(res.headers.get('X-Content-Type-Options')).toBe('nosniff');
        expect(res.headers.get('Referrer-Policy')).toBe('no-referrer');
        expect(res.headers.get('X-Frame-Options')).toBe('DENY');
        expect(res.headers.get('Content-Security-Policy')).toContain("default-src 'none'");
        expect(res.headers.get('Cross-Origin-Resource-Policy')).toBe('same-origin');
    });

    it('错误响应同样带安全响应头', async () => {
        const res = await createTestApp().request('/api/v1/nope');
        expect(res.status).toBe(404);
        expect(res.headers.get('X-Content-Type-Options')).toBe('nosniff');
    });
});

describe('规范源', () => {
    const OTHER = 'http://other.example';

    it('认领之前，任何入口都可以访问', async () => {
        const t = createTestApp();
        expect((await t.request('/api/v1/auth/params', {}, {}, OTHER)).status).toBe(404);
    });

    it('认领之后，别的入口被拒绝，并告知规范源', async () => {
        const t = await createClaimedApp();
        const res = await t.request('/api/v1/auth/params', {}, {}, OTHER);
        expect(res.status).toBe(421);
        const body = (await res.json()) as ErrorBody;
        expect(body.error.code).toBe('wrong_origin');
        expect(body.error.details).toEqual({ canonical_origin: ORIGIN });
    });

    it('meta 接口不受限制，前端靠它得知该跳到哪里', async () => {
        const t = await createClaimedApp();
        const res = await t.request('/api/v1/meta', {}, {}, OTHER);
        expect(res.status).toBe(200);
        expect(((await res.json()) as { canonical_origin: string }).canonical_origin).toBe(ORIGIN);
    });

    it('别的入口带着有效的会话也不行', async () => {
        const t = await createClaimedApp();
        const res = await t.request('/api/v1/auth/session', { headers: { cookie: t.cookie } }, {}, OTHER);
        expect(res.status).toBe(421);
    });

    it('可以修改规范源；修改后旧入口被拒绝', async () => {
        const t = await createClaimedApp();
        const res = await t.send(
            'PUT',
            '/api/v1/instance/origin',
            { origin: 'https://note.example.com' },
            { cookie: t.cookie },
        );
        expect(res.status).toBe(200);
        expect(await res.json()).toEqual({ canonical_origin: 'https://note.example.com' });
        expect((await t.request('/api/v1/auth/params')).status).toBe(421);
        expect((await t.request('/api/v1/auth/params', {}, {}, 'https://note.example.com')).status).toBe(200);
    });

    it.each([
        ['不是 https', 'http://note.example.com'],
        ['带路径', 'https://note.example.com/app'],
        ['不是地址', 'not a url'],
    ])('规范源%s时拒绝', async (_label, origin) => {
        const t = await createClaimedApp();
        const res = await t.send('PUT', '/api/v1/instance/origin', { origin }, { cookie: t.cookie });
        expect(res.status).toBe(400);
    });

    it('修改规范源需要再次验证', async () => {
        const t = await createClaimedApp();
        t.clock.advance(SESSION.reauthWindowMs + 1000);
        const res = await t.send(
            'PUT',
            '/api/v1/instance/origin',
            { origin: 'https://note.example.com' },
            { cookie: t.cookie },
        );
        expect(res.status).toBe(403);
        expect(await errorCode(res)).toBe('reauth_required');
    });
});

describe('可配置的限额', () => {
    it('未登录不能读取', async () => {
        const t = await createClaimedApp();
        expect((await t.request('/api/v1/instance/settings')).status).toBe(401);
        expect((await t.request('/api/v1/usage')).status).toBe(401);
    });

    it('默认值和可设范围', async () => {
        const t = await createClaimedApp();
        const body = (await (await get(t, '/api/v1/instance/settings')).json()) as SettingsBody;
        expect(body.limits).toMatchObject({
            daily_requests: 80_000,
            daily_rows_written: 80_000,
            daily_rows_read: 4_000_000,
            daily_anon_writes: 2_000,
            daily_share_requests: 5_000,
            autosave_max_interval_sec: 30,
            sync_poll_interval_sec: 60,
            trash_retention_days: 30,
            allow_video_upload: true,
        });
        expect(body.storage_quota_bytes).toBe(5 * 1024 ** 3);
        expect(body.ranges.daily_requests).toEqual({ min: 1_000, max: 100_000, default: 80_000 });
        // 每一项数值限额都给出了范围
        for (const key of Object.keys(NUMERIC_LIMITS)) expect(body.ranges[key]).toBeDefined();
    });

    it('可以只改其中几项，其余保持不变', async () => {
        const t = await createClaimedApp();
        const res = await patchSettings(t, { limits: { daily_requests: 50_000, allow_video_upload: false } });
        expect(res.status).toBe(200);
        const body = (await (await get(t, '/api/v1/instance/settings')).json()) as SettingsBody;
        expect(body.limits).toMatchObject({
            daily_requests: 50_000,
            allow_video_upload: false,
            daily_rows_written: 80_000,
        });
    });

    it('任何一项超出范围，整个请求被拒绝，一项也不保存', async () => {
        const t = await createClaimedApp();
        const res = await patchSettings(t, { limits: { daily_requests: 50_000, daily_rows_written: 500_000 } });
        expect(res.status).toBe(400);
        const body = (await res.json()) as ErrorBody;
        expect(body.error.details).toEqual({ violations: [{ key: 'daily_rows_written', min: 1_000, max: 100_000 }] });
        const after = (await (await get(t, '/api/v1/instance/settings')).json()) as SettingsBody;
        expect(after.limits.daily_requests).toBe(80_000);
    });

    it('不认识的限额项被忽略，不会写进设置', async () => {
        const t = await createClaimedApp();
        const res = await patchSettings(t, { limits: { no_such_limit: 1 } });
        expect(res.status).toBe(200);
        const row = await db.prepare(`SELECT settings FROM instance`).first<{ settings: string }>();
        expect(row?.settings).not.toContain('no_such_limit');
    });

    it('数据库容量预警线不能高于上限', async () => {
        const t = await createClaimedApp();
        const res = await patchSettings(t, { limits: { db_warn_bytes: 480_000_000, db_max_bytes: 100_000_000 } });
        expect(res.status).toBe(400);
    });

    it('修改限额需要再次验证', async () => {
        const t = await createClaimedApp();
        t.clock.advance(SESSION.reauthWindowMs + 1000);
        const res = await patchSettings(t, { limits: { daily_requests: 50_000 } });
        expect(res.status).toBe(403);
        expect(await errorCode(res)).toBe('reauth_required');
    });

    it('附件总容量可以调整，并受范围约束', async () => {
        const t = await createClaimedApp();
        expect((await patchSettings(t, { storage_quota_bytes: 1_000_000_000 })).status).toBe(200);
        expect((await patchSettings(t, { storage_quota_bytes: 1_000 })).status).toBe(400);
        const body = (await (await get(t, '/api/v1/instance/settings')).json()) as SettingsBody;
        expect(body.storage_quota_bytes).toBe(1_000_000_000);
    });

    describe('部署级封顶', () => {
        const CEILINGS = {
            LIMIT_MAX_DAILY_REQUESTS: '60000',
            LIMIT_MAX_DAILY_ROWS_WRITTEN: '50000',
            LIMIT_MAX_STORAGE_BYTES: '5000000000',
        };

        it('封顶之后，可设范围的上限和默认值随之降低', async () => {
            const t = await createClaimedApp(CEILINGS);
            const body = (await (await get(t, '/api/v1/instance/settings')).json()) as SettingsBody;
            expect(body.ranges.daily_requests).toEqual({ min: 1_000, max: 60_000, default: 60_000 });
            expect(body.limits.daily_requests).toBe(60_000);
            expect(body.limits.daily_rows_written).toBe(50_000);
            // 认领时写入的容量上限也不超过封顶
            expect(body.storage_quota_bytes).toBe(5_000_000_000);
        });

        it('应用内调不到封顶值之上', async () => {
            const t = await createClaimedApp(CEILINGS);
            expect((await patchSettings(t, { limits: { daily_requests: 60_001 } })).status).toBe(400);
            expect((await patchSettings(t, { storage_quota_bytes: 5_000_000_001 })).status).toBe(400);
            expect((await patchSettings(t, { limits: { daily_requests: 60_000 } })).status).toBe(200);
        });

        it('之前存下的值高于后来加的封顶时，读取时以封顶为准', async () => {
            const t = await createClaimedApp();
            await patchSettings(t, { limits: { daily_requests: 95_000 } });
            const res = await t.request('/api/v1/instance/settings', { headers: { cookie: t.cookie } }, CEILINGS);
            expect(((await res.json()) as SettingsBody).limits.daily_requests).toBe(60_000);
        });
    });

    it('匿名写入预算可以调整，并立即对登录生效', async () => {
        const t = await createClaimedApp();
        await patchSettings(t, { limits: { daily_anon_writes: 4 } });
        const wrong = () => t.post('/api/v1/auth/login', { login_auth: authValue(9), device_name: 'x', client: 'web' });
        // 每次失败记 2 行，两次之后预算用完
        expect((await wrong()).status).toBe(401);
        expect((await wrong()).status).toBe(401);
        const disabled = await t.post('/api/v1/auth/login', { login_auth: PASSWORD, device_name: 'x', client: 'web' });
        expect(disabled.status).toBe(503);
        expect(await errorCode(disabled)).toBe('login_disabled');
    });

    it('匿名写入预算设为 0：登录失败完全不写数据库，也不会关闭登录', async () => {
        const t = await createClaimedApp();
        await patchSettings(t, { limits: { daily_anon_writes: 0 } });
        for (let i = 0; i < 8; i++) {
            const res = await t.post('/api/v1/auth/login', {
                login_auth: authValue(9),
                device_name: 'x',
                client: 'web',
            });
            expect(res.status).toBe(401);
        }
        const counts = await db
            .prepare(
                `SELECT (SELECT COUNT(*) FROM auth_throttle) AS throttle, (SELECT COALESCE(SUM(anon_writes), 0) FROM usage_daily) AS anon`,
            )
            .first<{ throttle: number; anon: number }>();
        expect(counts).toEqual({ throttle: 0, anon: 0 });
        expect(
            (await t.post('/api/v1/auth/login', { login_auth: PASSWORD, device_name: 'x', client: 'web' })).status,
        ).toBe(200);
    });
});

describe('每日预算的状态', () => {
    const meta = async (t: Claimed) =>
        (await (await t.request('/api/v1/meta')).json()) as {
            state: string;
            client_hints: { autosave_max_interval_sec: number; sync_poll_interval_sec: number };
        };

    it('用量低时是正常状态，节奏取主人的设置', async () => {
        const t = await createClaimedApp();
        await patchSettings(t, { limits: { autosave_max_interval_sec: 45, sync_poll_interval_sec: 90 } });
        expect(await meta(t)).toMatchObject({
            state: 'normal',
            client_hints: { autosave_max_interval_sec: 45, sync_poll_interval_sec: 90 },
        });
    });

    it('写入行达到预算的 80% 时进入节流，下发更长的间隔', async () => {
        const t = await createClaimedApp();
        await setUsage(t, { rows_written: 64_000 });
        expect(await meta(t)).toMatchObject({
            state: 'throttled',
            client_hints: { autosave_max_interval_sec: 120, sync_poll_interval_sec: 600 },
        });
    });

    it('请求数达到预算的 80% 时同样进入节流', async () => {
        const t = await createClaimedApp();
        await setUsage(t, { requests: 64_000 });
        expect((await meta(t)).state).toBe('throttled');
    });

    it('节流时不会把间隔调得比主人设的更短', async () => {
        const t = await createClaimedApp();
        await patchSettings(t, { limits: { autosave_max_interval_sec: 300 } });
        await setUsage(t, { rows_written: 64_000 });
        expect((await meta(t)).client_hints.autosave_max_interval_sec).toBe(300);
    });

    it('写入行达到预算时进入写保护', async () => {
        const t = await createClaimedApp();
        await setUsage(t, { rows_written: 80_000 });
        expect((await meta(t)).state).toBe('write_protected');
    });

    describe('写保护', () => {
        /** 加一个只在测试里存在的数据写入接口，代表以后的笔记、文件夹等接口。 */
        async function protectedApp() {
            const t = await createClaimedApp(
                {},
                {
                    extend: (app) => {
                        app.post('/api/v1/notes-placeholder', (c) => c.json({ written: true }));
                        app.get('/api/v1/notes-placeholder', (c) => c.json({ read: true }));
                    },
                },
            );
            await setUsage(t, { rows_written: 80_000 });
            return t;
        }

        it('数据写入被拒绝，并告知何时恢复', async () => {
            const t = await protectedApp();
            const res = await t.post('/api/v1/notes-placeholder', {}, { cookie: t.cookie });
            expect(res.status).toBe(503);
            expect(await errorCode(res)).toBe('write_protected');
            // 测试里的时钟是 UTC 正午，离零点 12 小时
            expect(Number(res.headers.get('Retry-After'))).toBe(12 * 60 * 60);
        });

        it('读取不受影响', async () => {
            const t = await protectedApp();
            expect((await get(t, '/api/v1/notes-placeholder')).status).toBe(200);
            expect((await get(t, '/api/v1/auth/session')).status).toBe(200);
        });

        it('登录、再次验证、登出仍然可用', async () => {
            const t = await protectedApp();
            const body = { login_auth: PASSWORD, device_name: 'x', client: 'web' };
            expect((await t.post('/api/v1/auth/login', body)).status).toBe(200);
            expect((await t.post('/api/v1/auth/reauth', { login_auth: PASSWORD }, { cookie: t.cookie })).status).toBe(
                200,
            );
            expect((await t.post('/api/v1/auth/logout', {}, { cookie: t.cookie })).status).toBe(204);
        });

        it('主人可以临时调高预算来解除写保护', async () => {
            const t = await protectedApp();
            expect((await patchSettings(t, { limits: { daily_rows_written: 100_000 } })).status).toBe(200);
            expect((await t.post('/api/v1/notes-placeholder', {}, { cookie: t.cookie })).status).toBe(200);
        });

        it('次日自动恢复', async () => {
            const t = await protectedApp();
            t.clock.advance(24 * 60 * 60 * 1000);
            expect((await t.post('/api/v1/notes-placeholder', {}, { cookie: t.cookie })).status).toBe(200);
        });
    });

    describe('预算用完后暂停的功能（docs/03-quota-budget.md 第 7.3 节）', () => {
        const SOME_ID = '0192f0e0-0000-7000-8000-000000000000';
        const search = (t: Claimed) => get(t, '/api/v1/search?q=abc');
        const budgetOf = async (res: Response) =>
            ((await res.json()) as { error: { code: string; details: { budget?: string } } }).error;

        it('请求预算用完：搜索、同步探测、缩略图返回 budget_exhausted，并告知何时恢复', async () => {
            const t = await createClaimedApp();
            await setUsage(t, { requests: 80_000 });
            const res = await search(t);
            expect(res.status).toBe(503);
            expect(Number(res.headers.get('Retry-After'))).toBe(12 * 60 * 60);
            expect(await budgetOf(res)).toMatchObject({ code: 'budget_exhausted', details: { budget: 'requests' } });
            for (const path of ['/api/v1/sync/head', `/api/v1/files/${SOME_ID}/thumb`]) {
                const blocked = await get(t, path);
                expect(blocked.status, path).toBe(503);
                expect(await errorCode(blocked)).toBe('budget_exhausted');
            }
        });

        it('请求预算用完：打开、保存笔记这些核心功能不受影响', async () => {
            const t = await createClaimedApp();
            await setUsage(t, { requests: 80_000 });
            expect((await get(t, '/api/v1/folders')).status).toBe(200);
            const put = await t.send(
                'PUT',
                `/api/v1/folders/${SOME_ID}`,
                { mutation_id: SOME_ID, name: '还能新建', parent_id: null, sort_key: 'a' },
                { cookie: t.cookie },
            );
            expect(put.status).toBe(200);
        });

        it('读取行预算用完：搜索暂停，同步探测照常', async () => {
            const t = await createClaimedApp();
            await setUsage(t, { rows_read: 4_000_000 });
            const res = await search(t);
            expect(res.status).toBe(503);
            expect(await budgetOf(res)).toMatchObject({ code: 'budget_exhausted', details: { budget: 'rows_read' } });
            expect((await get(t, '/api/v1/sync/head')).status).toBe(200);
        });

        it('没登录的请求先得到 401，不暴露预算状态', async () => {
            const t = await createClaimedApp();
            await setUsage(t, { requests: 80_000 });
            expect((await t.request('/api/v1/search?q=abc')).status).toBe(401);
        });

        it('次日自动恢复', async () => {
            const t = await createClaimedApp();
            await setUsage(t, { requests: 80_000, rows_read: 4_000_000 });
            t.clock.advance(24 * 60 * 60 * 1000);
            expect((await search(t)).status).toBe(200);
            expect((await get(t, '/api/v1/sync/head')).status).toBe(200);
        });
    });
});

describe('用量面板', () => {
    it('返回当日用量、预算、存储和历史', async () => {
        const t = await createClaimedApp();
        const body = (await (await get(t, '/api/v1/usage')).json()) as {
            day: string;
            state: string;
            resets_at: number;
            today: { requests: number; rows_read: number; rows_written: number };
            budgets: Record<string, number>;
            cloudflare_limits: Record<string, number>;
            storage: { enabled: boolean; quota_bytes: number };
            history: { day: string }[];
        };
        expect(body.day).toBe('2026-11-26');
        expect(body.state).toBe('normal');
        expect(body.resets_at).toBe(Date.UTC(2026, 10, 27));
        expect(body.budgets.daily_rows_written).toBe(80_000);
        expect(body.cloudflare_limits).toEqual({ requests: 100_000, rows_read: 5_000_000, rows_written: 100_000 });
        // 默认部署没有 R2
        expect(body.storage.enabled).toBe(false);
        expect(body.history[0]?.day).toBe('2026-11-26');
        // 认领那一次请求已经被统计进来
        expect(body.today.requests).toBeGreaterThanOrEqual(1);
        expect(body.today.rows_written).toBeGreaterThan(0);
    });

    it('请求数和读写行数随请求累加', async () => {
        const t = await createClaimedApp();
        const read = async () =>
            ((await (await get(t, '/api/v1/usage')).json()) as { today: { requests: number; rows_read: number } })
                .today;
        const first = await read();
        await get(t, '/api/v1/auth/session');
        await get(t, '/api/v1/auth/session');
        const second = await read();
        // 中间两次请求，加上第一次读用量的那一次
        expect(second.requests - first.requests).toBe(3);
        expect(second.rows_read).toBeGreaterThan(first.rows_read);
    });
});

describe('粗粒度限流', () => {
    /** 一个假的限流绑定：同一个 key 放行前 3 次。 */
    function fakeLimiter() {
        const counts = new Map<string, number>();
        const keys: string[] = [];
        const binding = {
            limit: async ({ key }: { key: string }) => {
                keys.push(key);
                const n = (counts.get(key) ?? 0) + 1;
                counts.set(key, n);
                return { success: n <= 3 };
            },
        } as unknown as RateLimit;
        return { binding, keys };
    }

    it('超过限额后返回 429，而且不再触达登录逻辑', async () => {
        const { binding } = fakeLimiter();
        const t = await createClaimedApp();
        const wrong = () =>
            t.post(
                '/api/v1/auth/login',
                { login_auth: authValue(9), device_name: 'x', client: 'web' },
                {},
                { RL_AUTH: binding },
            );
        for (let i = 0; i < 3; i++) expect((await wrong()).status).toBe(401);
        const limited = await wrong();
        expect(limited.status).toBe(429);
        expect(await errorCode(limited)).toBe('rate_limited');
        // 被限流挡下的请求没有再写失败计数
        const row = await db.prepare(`SELECT fail_count FROM auth_throttle`).first<{ fail_count: number }>();
        expect(row?.fail_count).toBe(3);
    });

    it('按 IP 分别计数', async () => {
        const { binding, keys } = fakeLimiter();
        const t = await createClaimedApp();
        const from = (ip: string) =>
            t.post(
                '/api/v1/auth/login',
                { login_auth: PASSWORD, device_name: 'x', client: 'web' },
                { 'CF-Connecting-IP': ip },
                { RL_AUTH: binding },
            );
        for (let i = 0; i < 3; i++) await from('203.0.113.1');
        expect((await from('203.0.113.1')).status).toBe(429);
        expect((await from('198.51.100.1')).status).toBe(200);
        expect(new Set(keys).size).toBe(2);
    });

    it('没有配置限流绑定时不限流', async () => {
        const t = await createClaimedApp();
        for (let i = 0; i < 8; i++) {
            const res = await t.post('/api/v1/auth/login', { login_auth: PASSWORD, device_name: 'x', client: 'web' });
            expect(res.status).toBe(200);
        }
    });
});
