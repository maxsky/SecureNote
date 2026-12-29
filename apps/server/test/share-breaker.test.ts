// 分享熔断：初始化规则、到达阈值时启用、次日停用、手动解除、接口失败时的表现
//（docs/12-sharing.md 第 2.4 节，docs/17-testing.md）。Cloudflare 的接口换成了一个假的。
import { env } from 'cloudflare:workers';
import { beforeEach, describe, expect, it } from 'vitest';
import type { Env } from '../src/env';
import { runScheduled } from '../src/scheduled';
import {
    createClaimedApp,
    fakeMailer,
    INSTANCE_SECRET,
    PASSWORD,
    resetDatabase,
    sessionCookie,
    SETUP_TOKEN,
} from './helpers';
import { type Claimed, id, mid } from './notes-helpers';

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const HOST = 'note.example.com';
const SITE = `https://${HOST}`;
const TOKEN = 'cf-api-token-for-tests';
const PHASE = '/rulesets/phases/http_request_firewall_custom/entrypoint';
const db = (env as unknown as Env).DB;

interface FakeRule {
    id: string;
    description: string;
    expression: string;
    action: string;
    enabled: boolean;
}

/** 一个假的 Cloudflare 接口：一个区域，里面最多一个自定义规则集。只实现熔断用到的那几个接口。 */
function fakeCloudflare() {
    const state = {
        zones: { 'example.com': 'zone-1' } as Record<string, string>,
        ruleset: null as { id: string; rules: FakeRule[] } | null,
        /** 每次调用记一条：方法和路径 */
        calls: [] as string[],
        /** 调用时带的 Authorization */
        authorizations: new Set<string>(),
        /** 为真时所有调用都失败 */
        failing: false,
    };
    let nextId = 1;
    const reply = (result: unknown, status = 200) =>
        new Response(JSON.stringify({ success: status < 400, errors: [], result }), { status });
    const failure = (status: number, code: number, message: string) =>
        new Response(JSON.stringify({ success: false, errors: [{ code, message }], result: null }), { status });

    const fetcher = (async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = new URL(String(input));
        const method = init?.method ?? 'GET';
        const path = url.pathname.replace('/client/v4', '');
        state.calls.push(`${method} ${path}${url.search}`);
        state.authorizations.add(new Headers(init?.headers).get('authorization') ?? '');
        if (state.failing) return failure(403, 10000, 'Authentication error');
        const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {};

        if (method === 'GET' && path === '/zones') {
            const zone = state.zones[url.searchParams.get('name') ?? ''];
            return reply(zone ? [{ id: zone }] : []);
        }
        const entry = /^\/zones\/([^/]+)\/rulesets\/phases\/http_request_firewall_custom\/entrypoint$/.exec(path);
        if (entry && method === 'GET') {
            return state.ruleset ? reply(state.ruleset) : failure(404, 10003, 'could not find entrypoint ruleset');
        }
        if (entry && method === 'PUT') {
            state.ruleset = {
                id: 'ruleset-1',
                rules: (body.rules as Omit<FakeRule, 'id'>[]).map((rule) => ({ ...rule, id: `rule-${nextId++}` })),
            };
            return reply(state.ruleset);
        }
        const rules = /^\/zones\/([^/]+)\/rulesets\/([^/]+)\/rules(?:\/([^/]+))?$/.exec(path);
        if (rules && state.ruleset && rules[2] === state.ruleset.id) {
            if (method === 'POST') {
                state.ruleset.rules.push({ ...(body as Omit<FakeRule, 'id'>), id: `rule-${nextId++}` });
                return reply(state.ruleset);
            }
            const rule = state.ruleset.rules.find((item) => item.id === rules[3]);
            if (method === 'PATCH' && rule) {
                Object.assign(rule, body);
                return reply(state.ruleset);
            }
        }
        return failure(404, 10007, 'not found');
    }) as typeof fetch;

    const mine = () => state.ruleset?.rules.find((rule) => rule.description.includes('SecureNote')) ?? null;
    return { state, fetcher, mine };
}

let cf: ReturnType<typeof fakeCloudflare>;
let t: Claimed;

/** 认领一个实例，并把规范源改成一个自定义域名：熔断只对自定义域名有意义。 */
async function setup(bindings: Partial<Env> = { CF_API_TOKEN: TOKEN }): Promise<void> {
    await resetDatabase();
    cf = fakeCloudflare();
    t = await createClaimedApp(bindings, { outbound: cf.fetcher });
    await db.prepare(`UPDATE instance SET canonical_origin = ?1`).bind(SITE).run();
}

beforeEach(() => setup());

const send = (method: string, path: string, body?: unknown, headers: Record<string, string> = {}) =>
    t.request(
        path,
        {
            method,
            headers: { 'content-type': 'application/json', origin: SITE, cookie: t.cookie, ...headers },
            body: body === undefined ? undefined : JSON.stringify(body),
        },
        {},
        SITE,
    );

interface BreakerJson {
    configured: boolean;
    ready: boolean;
    active: boolean;
    host: string | null;
    tripped_at: number | null;
    held_today: boolean;
    last_error: string | null;
    last_error_at: number | null;
    threshold: number;
    share_requests_today: number;
}

const status = async (): Promise<BreakerJson> =>
    (await (await send('GET', '/api/v1/instance/share-breaker')).json()) as BreakerJson;
const init = () => send('POST', '/api/v1/instance/share-breaker/init');
const lift = () => send('POST', '/api/v1/instance/share-breaker/lift');

/** 时钟拨过五分钟之后，再次验证的有效期就过了；重新登录一次。 */
async function relogin(): Promise<void> {
    const res = await send(
        'POST',
        '/api/v1/auth/login',
        { login_auth: PASSWORD, device_name: '测试浏览器', client: 'web' },
        { cookie: '' },
    );
    if (res.status !== 200) throw new Error(`重新登录失败：${res.status} ${await res.text()}`);
    t.cookie = sessionCookie(res);
}

async function setLimits(limits: Record<string, number | boolean>): Promise<void> {
    await db
        .prepare(`UPDATE instance SET settings = json_set(settings, '$.limits', json(?1))`)
        .bind(JSON.stringify(limits))
        .run();
}

/** 建一篇笔记和它的一条分享，返回访客读它的函数。 */
async function share(): Promise<() => Promise<Response>> {
    const pushed = await send('POST', '/api/v1/sync/push', {
        scope: 'normal',
        mutations: [
            {
                type: 'note.create',
                mutation_id: mid(),
                id: id(1),
                title: '笔记',
                format: 'markdown',
                markdown: '正文',
                excerpt: '正文',
                schema_version: 0,
            },
        ],
    });
    expect(pushed.status).toBe(200);
    const created = await send('POST', `/api/v1/notes/${id(1)}/shares`, { expires_in_hours: 72 });
    expect(created.status).toBe(200);
    const { share: row, token } = (await created.json()) as { share: { id: string }; token: string };
    return () => t.request(`/api/v1/public/shares/${row.id}`, { headers: { 'x-share-token': token } }, {}, SITE);
}

const tick = () =>
    runScheduled(
        { ...(env as unknown as Env), FILES: undefined, INSTANCE_SECRET, SETUP_TOKEN, CF_API_TOKEN: TOKEN },
        t.runtime,
        t.clock,
        false,
        cf.fetcher,
    );

const patches = () => cf.state.calls.filter((call) => call.startsWith('PATCH'));

describe('没有配置 API 令牌', () => {
    beforeEach(() => setup({}));

    it('状态里说明没有配置；初始化和解除都被拒绝', async () => {
        expect(await status()).toMatchObject({ configured: false, ready: false, active: false });
        for (const res of [await init(), await lift()]) {
            expect(res.status).toBe(503);
            expect(await res.json()).toMatchObject({ error: { code: 'not_configured' } });
        }
    });

    it('分享的请求数超过预算也不会调用任何外部接口；分享的应用内限额照常生效', async () => {
        await setLimits({ daily_share_requests: 2 });
        const visit = await share();
        expect((await visit()).status).toBe(200);
        expect((await visit()).status).toBe(200);
        expect((await visit()).status).toBe(503);
        expect(cf.state.calls).toEqual([]);
    });
});

describe('初始化熔断规则', () => {
    it('域名上没有自定义规则集：创建一个，里面只有一条停用的封禁规则', async () => {
        const res = await init();
        expect(res.status).toBe(200);
        expect(await res.json()).toMatchObject({ configured: true, ready: true, active: false, host: HOST });

        expect(cf.state.ruleset!.rules).toHaveLength(1);
        expect(cf.mine()).toMatchObject({
            action: 'block',
            enabled: false,
            expression: `(http.host eq "${HOST}" and starts_with(http.request.uri.path, "/api/v1/public/"))`,
        });
        // 按主机名逐级找到区域：先试完整的主机名，再试上一级
        expect(cf.state.calls).toEqual([
            `GET /zones?name=${HOST}`,
            'GET /zones?name=example.com',
            `GET /zones/zone-1${PHASE}`,
            `PUT /zones/zone-1${PHASE}`,
        ]);
        expect([...cf.state.authorizations]).toEqual([`Bearer ${TOKEN}`]);
    });

    it('域名上已有别的规则：只追加一条，不动别的', async () => {
        cf.state.ruleset = {
            id: 'ruleset-1',
            rules: [{ id: 'theirs', description: '主人自己的规则', expression: 'true', action: 'log', enabled: true }],
        };
        expect((await init()).status).toBe(200);
        expect(cf.state.ruleset.rules).toHaveLength(2);
        expect(cf.state.ruleset.rules[0]).toEqual({
            id: 'theirs',
            description: '主人自己的规则',
            expression: 'true',
            action: 'log',
            enabled: true,
        });
        expect(cf.state.calls.some((call) => call.startsWith('PUT'))).toBe(false);
        expect(cf.state.calls.at(-1)).toBe('POST /zones/zone-1/rulesets/ruleset-1/rules');
    });

    it('可以重复执行：不会建出第二条规则', async () => {
        await init();
        await init();
        expect(cf.state.ruleset!.rules).toHaveLength(1);
        expect(await status()).toMatchObject({ ready: true });
    });

    it('配置了 CF_ZONE_ID 时不用再按域名查', async () => {
        await setup({ CF_API_TOKEN: TOKEN, CF_ZONE_ID: 'zone-9' });
        expect((await init()).status).toBe(200);
        expect(cf.state.calls).toEqual([`GET /zones/zone-9${PHASE}`, `PUT /zones/zone-9${PHASE}`]);
    });

    it('令牌查不到实例的域名：拒绝，并说明原因', async () => {
        cf.state.zones = {};
        const res = await init();
        expect(res.status).toBe(400);
        expect(await status()).toMatchObject({ ready: false });

        await db.prepare(`UPDATE instance SET canonical_origin = 'https://securenote.someone.workers.dev'`).run();
        const workersDev = await t.request(
            '/api/v1/instance/share-breaker/init',
            { method: 'POST', headers: { origin: 'https://securenote.someone.workers.dev', cookie: t.cookie } },
            {},
            'https://securenote.someone.workers.dev',
        );
        expect(workersDev.status).toBe(400);
        expect(((await workersDev.json()) as { error: { message: string } }).error.message).toContain('workers.dev');
    });

    it('Cloudflare 的接口报错：返回 502 和对方的说明，响应里没有令牌', async () => {
        cf.state.failing = true;
        const res = await init();
        expect(res.status).toBe(502);
        const text = await res.text();
        expect(JSON.parse(text)).toMatchObject({
            error: { code: 'edge_api_failed', details: { status: 403, errors: ['10000 Authentication error'] } },
        });
        expect(text).not.toContain(TOKEN);
    });

    it('初始化和解除需要再次验证身份；状态只需要登录', async () => {
        t.clock.advance(6 * 60 * 1000);
        for (const res of [await init(), await lift()]) {
            expect(res.status).toBe(403);
            expect(await res.json()).toMatchObject({ error: { code: 'reauth_required' } });
        }
        expect((await send('GET', '/api/v1/instance/share-breaker')).status).toBe(200);
        expect((await send('GET', '/api/v1/instance/share-breaker', undefined, { cookie: '' })).status).toBe(401);
        expect(cf.state.calls).toEqual([]);
    });

    it('规范源换过之后要重新初始化', async () => {
        await init();
        await db.prepare(`UPDATE instance SET canonical_origin = 'https://other.example.com'`).run();
        const res = await t.request(
            '/api/v1/instance/share-breaker',
            { headers: { cookie: t.cookie } },
            {},
            'https://other.example.com',
        );
        expect(await res.json()).toMatchObject({ ready: false, host: HOST });
    });
});

describe('触发与解除', () => {
    it('分享的请求数到达预算：启用封禁规则', async () => {
        await setLimits({ daily_share_requests: 3 });
        await init();
        const visit = await share();
        expect(await status()).toMatchObject({ threshold: 3, share_requests_today: 0 });

        expect((await visit()).status).toBe(200);
        expect((await visit()).status).toBe(200);
        expect(patches()).toEqual([]);
        // 第三个请求把预算用完：它自己照常得到内容，同时触发熔断
        expect((await visit()).status).toBe(200);
        expect(patches()).toEqual(['PATCH /zones/zone-1/rulesets/ruleset-1/rules/rule-1']);
        expect(cf.mine()).toMatchObject({ enabled: true, action: 'block' });
        expect(await status()).toMatchObject({ active: true, tripped_at: t.clock.now(), last_error: null });

        // 真实环境里之后的请求到不了 Worker。万一到了（规则生效有一两秒的延迟），不会重复调用接口
        expect((await visit()).status).toBe(503);
        expect(patches()).toHaveLength(1);
    });

    it('触发时发一封邮件：今天的分享请求数和阈值', async () => {
        const mail = fakeMailer();
        await setup({ CF_API_TOKEN: TOKEN, ...mail.bindings });
        await setLimits({ daily_share_requests: 3 });
        await init();
        const visit = await share();
        for (let n = 0; n < 3; n++) await visit();
        expect(mail.subjects()).toEqual(['分享熔断已触发 · SecureNote']);
        expect(mail.state.sent[0]!.text).toContain('熔断阈值: 3');
        expect(mail.state.sent[0]!.html).toContain(`href="${SITE}/settings/shares"`);
    });

    it('阈值可以设得比预算高：应用内的限额先生效，熔断作为最后一道', async () => {
        await setLimits({ daily_share_requests: 2, share_breaker_threshold: 5 });
        await init();
        const visit = await share();
        expect(await status()).toMatchObject({ threshold: 5 });
        for (const expected of [200, 200, 503, 503]) expect((await visit()).status).toBe(expected);
        expect(patches()).toEqual([]);
        // 被拒绝的请求也计数，第五个触发熔断
        expect((await visit()).status).toBe(503);
        expect(patches()).toHaveLength(1);
        expect(cf.mine()!.enabled).toBe(true);
    });

    it('阈值设得比预算低时，以预算为准', async () => {
        await setLimits({ daily_share_requests: 4, share_breaker_threshold: 1 });
        await init();
        const visit = await share();
        expect(await status()).toMatchObject({ threshold: 4 });
        for (let i = 0; i < 3; i++) await visit();
        expect(patches()).toEqual([]);
        await visit();
        expect(patches()).toHaveLength(1);
    });

    it('没有初始化规则时不触发', async () => {
        await setLimits({ daily_share_requests: 1 });
        const visit = await share();
        await visit();
        await visit();
        expect(cf.state.calls).toEqual([]);
    });

    it('第二天由定时任务停用规则；当天不会', async () => {
        await setLimits({ daily_share_requests: 1 });
        await init();
        const visit = await share();
        await visit();
        expect(cf.mine()!.enabled).toBe(true);

        // 当天（UTC）之内的触发不解除
        t.clock.advance(HOUR);
        expect((await tick()).breakerLifted).toBe(false);
        expect(cf.mine()!.enabled).toBe(true);

        // 时钟从 12:00 起，再过 11 个小时多就过了零点
        t.clock.advance(11 * HOUR + 60_000);
        expect((await tick()).breakerLifted).toBe(true);
        expect(cf.mine()!.enabled).toBe(false);
        expect(await status()).toMatchObject({ active: false, held_today: false });
        // 已经解除了，再跑不会重复调用
        const calls = cf.state.calls.length;
        expect((await tick()).breakerLifted).toBe(false);
        expect(cf.state.calls).toHaveLength(calls);

        // 新的一天请求数又到了预算：再次触发
        expect((await visit()).status).toBe(200);
        expect(cf.mine()!.enabled).toBe(true);
    });

    it('手动解除：今天之内不再自动触发，第二天恢复自动', async () => {
        await setLimits({ daily_share_requests: 1 });
        await init();
        const visit = await share();
        await visit();
        expect(cf.mine()!.enabled).toBe(true);

        const res = await lift();
        expect(res.status).toBe(200);
        expect(await res.json()).toMatchObject({ active: false, held_today: true });
        expect(cf.mine()!.enabled).toBe(false);

        // 请求数还在预算之上：应用内的限额照常拒绝，但不再封禁
        t.clock.advance(2 * 60_000);
        expect((await visit()).status).toBe(503);
        expect(cf.mine()!.enabled).toBe(false);

        t.clock.advance(DAY);
        expect(await status()).toMatchObject({ held_today: false });
        expect((await visit()).status).toBe(200);
        expect(cf.mine()!.enabled).toBe(true);
    });

    it('写保护期间也能手动解除', async () => {
        await setLimits({ daily_share_requests: 1 });
        await init();
        await (
            await share()
        )();
        const day = new Date(t.clock.now()).toISOString().slice(0, 10);
        await db.prepare(`UPDATE usage_daily SET rows_written = 80000 WHERE day = ?1`).bind(day).run();
        expect((await lift()).status).toBe(200);
        expect(cf.mine()!.enabled).toBe(false);
    });

    it('还没初始化就解除：拒绝', async () => {
        expect((await lift()).status).toBe(400);
    });
});

describe('Cloudflare 的接口调用失败', () => {
    it('触发失败不影响访客的请求和主人的使用；记下原因，过一会儿重试', async () => {
        await setLimits({ daily_share_requests: 2 });
        await init();
        const visit = await share();
        await visit();
        cf.state.failing = true;

        expect((await visit()).status).toBe(200);
        expect(patches()).toHaveLength(1);
        const failed = await status();
        expect(failed).toMatchObject({ active: false, last_error_at: t.clock.now() });
        expect(failed.last_error).toContain('403');
        expect(failed.last_error).not.toContain(TOKEN);
        expect((await send('GET', '/api/v1/notes')).status).toBe(200);

        // 一分钟之内不重试
        expect((await visit()).status).toBe(503);
        expect(patches()).toHaveLength(1);

        // 过了一分钟再试，这次成功了：原因清空
        cf.state.failing = false;
        t.clock.advance(61_000);
        expect((await visit()).status).toBe(503);
        expect(patches()).toHaveLength(2);
        expect(await status()).toMatchObject({ active: true, last_error: null, last_error_at: null });
    });

    it('一直失败时，同样的原因一小时只记一次，不反复写数据库', async () => {
        await setLimits({ daily_share_requests: 1 });
        await init();
        const visit = await share();
        cf.state.failing = true;
        await visit();
        const first = (await status()).last_error_at;
        expect(first).toBe(t.clock.now());

        for (let i = 0; i < 3; i++) {
            t.clock.advance(61_000);
            await visit();
        }
        expect(patches()).toHaveLength(4);
        expect((await status()).last_error_at).toBe(first);
    });

    it('次日停用失败：下一次定时任务再试', async () => {
        await setLimits({ daily_share_requests: 1 });
        await init();
        await (
            await share()
        )();
        t.clock.advance(DAY);
        cf.state.failing = true;
        expect((await tick()).breakerLifted).toBe(false);
        expect(await status()).toMatchObject({ active: true });
        expect((await status()).last_error).toContain('403');

        cf.state.failing = false;
        t.clock.advance(10 * 60_000);
        expect((await tick()).breakerLifted).toBe(true);
        expect(await status()).toMatchObject({ active: false, last_error: null });
    });

    it('手动解除失败：返回 502，状态不变', async () => {
        await setLimits({ daily_share_requests: 1 });
        await init();
        await (
            await share()
        )();
        cf.state.failing = true;
        const res = await lift();
        expect(res.status).toBe(502);
        expect(await status()).toMatchObject({ active: true, held_today: false });
    });
});

describe('熔断的状态和别的设置互不干扰', () => {
    it('修改限额不会丢掉熔断的状态', async () => {
        await setLimits({ daily_share_requests: 1 });
        await init();
        await (
            await share()
        )();
        expect(await status()).toMatchObject({ active: true, ready: true });

        await relogin();
        const patched = await send('PATCH', '/api/v1/instance/settings', { limits: { daily_share_requests: 100 } });
        expect(patched.status).toBe(200);
        expect(await status()).toMatchObject({ active: true, ready: true, threshold: 100 });

        const preferences = await send('PATCH', '/api/v1/preferences', { default_note_format: 'markdown' });
        expect(preferences.status).toBe(200);
        expect(await status()).toMatchObject({ active: true, ready: true });
    });

    it('设置接口不能用来伪造熔断的状态', async () => {
        const res = await send('PATCH', '/api/v1/instance/settings', {
            limits: { daily_share_requests: 100 },
            share_breaker: { zone_id: 'x', ruleset_id: 'y', rule_id: 'z', host: HOST, active: true },
        });
        expect(res.status).toBe(200);
        expect(await status()).toMatchObject({ ready: false, active: false });
    });
});
