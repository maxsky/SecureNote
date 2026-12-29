// 分享：创建、读取、访问密码、撤销、过期、各项限额、附件的归属校验、笔记删除时自动失效
//（docs/12-sharing.md，docs/17-testing.md）。跑在 workerd 里，R2 是本地模拟的。
import { env } from 'cloudflare:workers';
import { beforeEach, describe, expect, it } from 'vitest';
import { SHARES } from '../src/config';
import type { Env } from '../src/env';
import type { RequestLogEntry } from '../src/middleware/request-log';
import { runScheduled } from '../src/scheduled';
import { createClaimedApp, deployBindings, ORIGIN, resetBucket, resetDatabase, withFiles } from './helpers';
import {
    apply,
    type Claimed,
    contentPut,
    count,
    folderPut,
    get,
    id,
    noteCreate,
    richCreate,
    row,
} from './notes-helpers';

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const db = (env as unknown as Env).DB;

let t: Claimed;
/** 应用写的每个请求一条的日志 */
let logs: RequestLogEntry[] = [];

beforeEach(async () => {
    await resetDatabase();
    await resetBucket();
    logs = [];
    t = await createClaimedApp(withFiles(), { log: (entry) => logs.push(entry) });
    await setSettings({});
});

/** 直接改数据库里的设置。定期备份一律关掉：它会占空间，和这里要测的东西无关。 */
async function setSettings(limits: Record<string, number | boolean>): Promise<void> {
    await db
        .prepare(`UPDATE instance SET settings = json_set(settings, '$.limits', json(?1), '$.backup', json(?2))`)
        .bind(JSON.stringify(limits), JSON.stringify({ enabled: false }))
        .run();
}

interface ShareJson {
    id: string;
    note_id: string;
    note_title: string;
    has_password: boolean;
    expires_at: number;
    max_views: number | null;
    view_count: number;
    requests_today: number;
    exhausted: boolean;
    created_at: number;
}

interface CreatedJson {
    share: ShareJson;
    token: string;
    url: string;
}

interface SharedJson {
    password_required: boolean;
    note: {
        title: string;
        format: string;
        schema_version: number;
        doc: string | null;
        markdown: string | null;
        updated_at: number;
    } | null;
    expires_at: number;
    attachments: boolean;
    thumbnails: string[];
    allow_media: boolean;
}

const code = async (res: Response): Promise<string> => ((await res.json()) as { error: { code: string } }).error.code;

const createRaw = (n: number, body: Record<string, unknown> = {}) =>
    t.post(`/api/v1/notes/${id(n)}/shares`, { expires_in_hours: 24, ...body }, { cookie: t.cookie });

async function create(n: number, body: Record<string, unknown> = {}): Promise<CreatedJson> {
    const res = await createRaw(n, body);
    if (res.status !== 200) throw new Error(`创建分享失败：${res.status} ${await res.text()}`);
    return (await res.json()) as CreatedJson;
}

/** 访客读取分享。访客没有会话，只有令牌和（可能有的）分享访问 cookie。 */
const visit = (share: CreatedJson | { id: string; token?: string }, cookie?: string) => {
    const shareId = 'share' in share ? share.share.id : share.id;
    const headers: Record<string, string> = {};
    if (share.token !== undefined) headers['x-share-token'] = share.token;
    if (cookie) headers.cookie = cookie;
    return t.request(`/api/v1/public/shares/${shareId}`, { headers });
};

/** 提交访问密码。token 传 null 表示不带令牌。 */
const verify = (share: CreatedJson, password: string, token: string | null = share.token) =>
    t.post(
        `/api/v1/public/shares/${share.share.id}/verify`,
        { password },
        token === null ? {} : { 'x-share-token': token },
    );

const file = (share: CreatedJson, n: number, cookie?: string, suffix = '', headers: Record<string, string> = {}) =>
    t.request(`/api/v1/public/shares/${share.share.id}/files/${id(n)}${suffix}`, {
        headers: { ...(cookie ? { cookie } : {}), ...headers },
    });

/** 响应下发的分享访问 cookie，形如 `name=value`。 */
const accessCookie = (res: Response): string => (res.headers.get('set-cookie') ?? '').split(';')[0] ?? '';

const revoke = (shareId: string) =>
    t.request(`/api/v1/shares/${shareId}`, { method: 'DELETE', headers: { cookie: t.cookie, origin: ORIGIN } });

const list = async (query = ''): Promise<{ items: ShareJson[]; active: number; max_active: number }> =>
    (await (await get(t, `/api/v1/shares${query}`)).json()) as never;

const sweep = () => runScheduled(deployBindings(), t.runtime, t.clock, true);

function bytes(length: number, seed = 0): Uint8Array {
    const out = new Uint8Array(length);
    for (let i = 0; i < length; i++) out[i] = (i * 31 + seed) % 251;
    return out;
}

/** 上传一个小附件并完成，返回它的内容。 */
async function upload(n: number, fields: Record<string, unknown> = {}): Promise<Uint8Array> {
    const data = bytes(1000, n);
    const init = await t.post(
        '/api/v1/attachments',
        { id: id(n), kind: 'image', size: data.length, name: `图 ${n}.png`, mime: 'image/png', ...fields },
        { cookie: t.cookie },
    );
    expect(init.status).toBe(200);
    const put = await t.request(`/api/v1/attachments/${id(n)}/body`, {
        method: 'PUT',
        headers: {
            cookie: t.cookie,
            origin: ORIGIN,
            'content-type': 'application/octet-stream',
            'content-length': String(data.length),
        },
        body: data,
    });
    expect(put.status).toBe(204);
    expect((await t.post(`/api/v1/attachments/${id(n)}/complete`, {}, { cookie: t.cookie })).status).toBe(200);
    return data;
}

describe('创建分享', () => {
    it('返回令牌和完整的链接；数据库里只有令牌的哈希', async () => {
        await apply(t, noteCreate(1));
        const created = await create(1, { expires_in_hours: 2 });

        expect(created.url).toBe(`${ORIGIN}/s/${created.share.id}#${created.token}`);
        expect(created.share).toMatchObject({
            note_id: id(1),
            note_title: '笔记 1',
            has_password: false,
            max_views: null,
            view_count: 0,
            exhausted: false,
            expires_at: t.clock.now() + 2 * HOUR,
        });

        const stored = await row<{ token_hash: string; password_verifier: string | null }>(
            `SELECT token_hash, password_verifier FROM shares WHERE id = ?`,
            created.share.id,
        );
        expect(stored!.token_hash).not.toBe(created.token);
        expect(stored!.token_hash).toHaveLength(43);
        expect(stored!.password_verifier).toBeNull();
        // 列表里没有令牌，之后再也拿不到
        expect(JSON.stringify(await list())).not.toContain(created.token);
    });

    it('访问密码只存带密钥的哈希', async () => {
        await apply(t, noteCreate(1));
        const created = await create(1, { password: '口令 1234' });
        expect(created.share.has_password).toBe(true);
        const stored = await row<{ password_verifier: string }>(`SELECT password_verifier FROM shares`);
        expect(stored!.password_verifier).not.toContain('1234');
        expect(stored!.password_verifier).toHaveLength(43);
    });

    it('同一篇笔记可以有多个分享，各有各的令牌', async () => {
        await apply(t, noteCreate(1));
        const a = await create(1);
        const b = await create(1, { expires_in_hours: 1 });
        expect(a.share.id).not.toBe(b.share.id);
        expect(a.token).not.toBe(b.token);
        // 快到期的在前
        expect((await list()).items.map((item) => item.id)).toEqual([b.share.id, a.share.id]);
    });

    it('需要登录', async () => {
        await apply(t, noteCreate(1));
        const res = await t.post(`/api/v1/notes/${id(1)}/shares`, { expires_in_hours: 1 });
        expect(res.status).toBe(401);
    });

    it('笔记不存在、是私密笔记、或者在回收站里时拒绝', async () => {
        expect((await createRaw(9)).status).toBe(404);

        await apply(t, noteCreate(1));
        await db.prepare(`UPDATE notes SET scope = 'vault' WHERE id = ?`).bind(id(1)).run();
        expect((await createRaw(1)).status).toBe(404);

        await apply(t, noteCreate(2));
        await apply(t, { type: 'note.delete', id: id(2) });
        const trashed = await createRaw(2);
        expect(trashed.status).toBe(400);

        // 笔记自己没删，但它所在的文件夹在回收站里
        await apply(t, folderPut(20));
        await apply(t, noteCreate(3, { folder_id: id(20) }));
        await apply(t, { type: 'folder.delete', id: id(20) });
        expect((await createRaw(3)).status).toBe(400);
        expect(await count('shares')).toBe(0);
    });

    it('有效期：最短 1 小时，不能超过设置里的最长有效期', async () => {
        await apply(t, noteCreate(1));
        expect((await createRaw(1, { expires_in_hours: 0 })).status).toBe(400);
        expect((await createRaw(1, { expires_in_hours: 90 * 24 })).status).toBe(200);
        const tooLong = await createRaw(1, { expires_in_hours: 90 * 24 + 1 });
        expect(tooLong.status).toBe(400);
        expect(await tooLong.json()).toMatchObject({ error: { details: { max_hours: 90 * 24 } } });

        await setSettings({ share_max_ttl_hours: 48 });
        expect((await createRaw(1, { expires_in_hours: 49 })).status).toBe(400);
        expect((await createRaw(1, { expires_in_hours: 48 })).status).toBe(200);
    });

    it('同时有效的分享数到上限后不能再创建；过期和撤销的不算', async () => {
        await setSettings({ max_active_shares: 2 });
        await apply(t, noteCreate(1));
        const first = await create(1, { expires_in_hours: 1 });
        await create(1);
        const full = await createRaw(1);
        expect(full.status).toBe(409);
        expect(await code(full)).toBe('too_many_shares');

        await revoke(first.share.id);
        const second = await create(1, { expires_in_hours: 1 });
        expect((await createRaw(1)).status).toBe(409);

        // 一个到期之后又能创建了，不用等定时清理
        t.clock.advance(HOUR + 1);
        expect(second.share.expires_at).toBeLessThan(t.clock.now());
        expect((await createRaw(1)).status).toBe(200);
    });

    it('分享页每日请求预算设为 0 等于停用分享：不能创建，能力列表里也没有它', async () => {
        const meta = async () =>
            ((await (await t.request('/api/v1/meta')).json()) as { capabilities: string[] }).capabilities;
        expect(await meta()).toContain('shares');

        await apply(t, noteCreate(1));
        const existing = await create(1);
        await setSettings({ daily_share_requests: 0 });
        expect(await meta()).not.toContain('shares');
        const res = await createRaw(1);
        expect(res.status).toBe(403);
        expect(await code(res)).toBe('shares_disabled');
        // 已有的分享也打不开
        expect((await visit(existing)).status).toBe(503);
    });
});

describe('访客读取分享', () => {
    it('Markdown 笔记：拿到源码，不需要登录', async () => {
        await apply(t, noteCreate(1, { title: '周报', markdown: '# 标题\n\n**正文**' }));
        const created = await create(1);
        const res = await visit(created);
        expect(res.status).toBe(200);
        const body = (await res.json()) as SharedJson;
        expect(body).toMatchObject({
            password_required: false,
            note: { title: '周报', format: 'markdown', markdown: '# 标题\n\n**正文**', doc: null, schema_version: 0 },
            expires_at: created.share.expires_at,
            attachments: true,
            allow_media: true,
        });
    });

    it('富文本笔记：拿到文档 JSON，不带派生的 Markdown', async () => {
        await apply(t, richCreate(1));
        const body = (await (await visit(await create(1))).json()) as SharedJson;
        expect(body.note).toMatchObject({ format: 'rich', schema_version: 1, markdown: null });
        expect(JSON.parse(body.note!.doc!)).toMatchObject({ type: 'doc' });
    });

    it('活链接：主人改了笔记，访客看到的是新的内容', async () => {
        await apply(t, noteCreate(1));
        const created = await create(1);
        await apply(t, {
            type: 'note.put_content',
            id: id(1),
            base_content_version: 1,
            format: 'markdown',
            markdown: '改过了',
            excerpt: '改过了',
            schema_version: 0,
        });
        await apply(t, { type: 'note.put_meta', id: id(1), title: '新标题' });
        const body = (await (await visit(created)).json()) as SharedJson;
        expect(body.note).toMatchObject({ title: '新标题', markdown: '改过了' });
    });

    it('响应头：不缓存、不让搜索引擎收录、不带来源', async () => {
        await apply(t, noteCreate(1));
        const res = await visit(await create(1));
        expect(res.headers.get('cache-control')).toBe('no-store');
        expect(res.headers.get('x-robots-tag')).toBe('noindex, nofollow');
        expect(res.headers.get('referrer-policy')).toBe('no-referrer');
        // 出错的响应也一样
        const missing = await visit({ id: 'AAAAAAAAAAAAAAAA', token: 'x' });
        expect(missing.headers.get('x-robots-tag')).toBe('noindex, nofollow');
        expect(missing.headers.get('cache-control')).toBe('no-store');
    });

    it('令牌不对、没带令牌：404；分享不存在：410', async () => {
        await apply(t, noteCreate(1));
        const created = await create(1);
        const other = await create(1);

        expect((await visit({ id: created.share.id })).status).toBe(404);
        expect((await visit({ id: created.share.id, token: '' })).status).toBe(404);
        expect((await visit({ id: created.share.id, token: 'not-a-token' })).status).toBe(404);
        // 别的分享的令牌
        expect((await visit({ id: created.share.id, token: other.token })).status).toBe(404);
        // 令牌的哈希不能当令牌用
        const stored = await row<{ token_hash: string }>(
            `SELECT token_hash FROM shares WHERE id = ?`,
            created.share.id,
        );
        expect((await visit({ id: created.share.id, token: stored!.token_hash })).status).toBe(404);

        const missing = await visit({ id: 'AAAAAAAAAAAAAAAA', token: created.token });
        expect(missing.status).toBe(410);
        expect(await code(missing)).toBe('share_expired');
    });

    it('到期后立即失效，不依赖定时清理', async () => {
        await apply(t, noteCreate(1));
        const created = await create(1, { expires_in_hours: 1 });
        t.clock.advance(HOUR - 1000);
        expect((await visit(created)).status).toBe(200);
        t.clock.advance(1000);
        const res = await visit(created);
        expect(res.status).toBe(410);
        expect(await code(res)).toBe('share_expired');
        // 行还在，等定时任务来删
        expect(await count('shares')).toBe(1);
        expect((await sweep()).sharesExpired).toBe(1);
        expect(await count('shares')).toBe(0);
    });

    it('撤销后立即失效；重复撤销不报错', async () => {
        await apply(t, noteCreate(1));
        const created = await create(1);
        const kept = await create(1);
        expect((await visit(created)).status).toBe(200);

        expect((await revoke(created.share.id)).status).toBe(204);
        expect((await visit(created)).status).toBe(410);
        expect((await revoke(created.share.id)).status).toBe(204);
        // 同一篇笔记的另一个分享不受影响
        expect((await visit(kept)).status).toBe(200);
    });

    it('撤销需要登录', async () => {
        await apply(t, noteCreate(1));
        const created = await create(1);
        const res = await t.request(`/api/v1/shares/${created.share.id}`, {
            method: 'DELETE',
            headers: { origin: ORIGIN },
        });
        expect(res.status).toBe(401);
        expect((await visit(created)).status).toBe(200);
    });

    it('从别的入口访问：被拒绝，并告诉访客规范源在哪里', async () => {
        await apply(t, noteCreate(1));
        const created = await create(1);
        const res = await t.request(
            `/api/v1/public/shares/${created.share.id}`,
            { headers: { 'x-share-token': created.token } },
            {},
            'http://other.example',
        );
        expect(res.status).toBe(421);
        expect(await res.json()).toMatchObject({ error: { details: { canonical_origin: ORIGIN } } });
    });
});

describe('访问密码', () => {
    it('没通过校验时只告诉访客需要密码，不给内容', async () => {
        await apply(t, noteCreate(1, { markdown: '机密内容' }));
        const created = await create(1, { password: 'hunter22' });
        const res = await visit(created);
        expect(res.status).toBe(200);
        const text = await res.text();
        expect(JSON.parse(text)).toMatchObject({ password_required: true, note: null });
        expect(text).not.toContain('机密内容');
        expect(res.headers.get('set-cookie')).toBeNull();
        // 这不算一次访问
        expect((await list()).items[0]!.view_count).toBe(0);
    });

    it('密码正确：下发分享访问 cookie，带着它就能读到内容', async () => {
        await apply(t, noteCreate(1, { markdown: '机密内容' }));
        const created = await create(1, { password: 'hunter22' });

        const wrong = await verify(created, 'hunter23');
        expect(wrong.status).toBe(401);
        expect(await code(wrong)).toBe('invalid_credentials');
        expect(wrong.headers.get('set-cookie')).toBeNull();

        const ok = await verify(created, 'hunter22');
        expect(ok.status).toBe(204);
        const header = ok.headers.get('set-cookie')!;
        expect(header).toContain(`${SHARES.accessCookieName}=`);
        expect(header).toContain(`Path=/api/v1/public/shares/${created.share.id}`);
        expect(header).toContain('HttpOnly');
        expect(header).toContain('Secure');
        expect(header).toContain('SameSite=Strict');
        expect(header).toContain('Max-Age=3600');

        const body = (await (await visit(created, accessCookie(ok))).json()) as SharedJson;
        expect(body).toMatchObject({ password_required: false, note: { markdown: '机密内容' } });
    });

    it('校验密码也要带令牌：只知道分享 id 的人试不了密码', async () => {
        await apply(t, noteCreate(1));
        const created = await create(1, { password: 'hunter22' });
        expect((await verify(created, 'hunter22', null)).status).toBe(404);
        expect((await verify(created, 'hunter22', 'AAAA')).status).toBe(404);
    });

    it('cookie 只对它自己的那条分享有效，过期之后也无效', async () => {
        await apply(t, noteCreate(1));
        const a = await create(1, { password: 'hunter22' });
        const b = await create(1, { password: 'hunter22' });
        const cookie = accessCookie(await verify(a, 'hunter22'));

        expect(((await (await visit(b, cookie)).json()) as SharedJson).password_required).toBe(true);
        // 改了到期时间的 cookie 签名对不上
        const [name, value] = cookie.split('=');
        const forged = `${name}=${(t.clock.now() + 10 * DAY).toString(36)}.${value!.split('.')[1]}`;
        expect(((await (await visit(a, forged)).json()) as SharedJson).password_required).toBe(true);

        t.clock.advance(HOUR + 1);
        expect(((await (await visit(a, cookie)).json()) as SharedJson).password_required).toBe(true);
    });

    it('cookie 的有效期不超过分享本身的到期时间', async () => {
        await apply(t, noteCreate(1));
        const created = await create(1, { expires_in_hours: 1 });
        t.clock.advance(50 * 60 * 1000);
        const res = await visit(created);
        expect(res.headers.get('set-cookie')).toContain('Max-Age=600');
    });

    it('密码太短被拒绝', async () => {
        await apply(t, noteCreate(1));
        expect((await createRaw(1, { password: '123' })).status).toBe(400);
    });
});

describe('访问次数上限', () => {
    it('读到正文算一次；到达上限后分享失效', async () => {
        await apply(t, noteCreate(1));
        const created = await create(1, { max_views: 2 });
        expect((await visit(created)).status).toBe(200);
        expect((await list()).items[0]).toMatchObject({ view_count: 1, exhausted: false });
        expect((await visit(created)).status).toBe(200);

        const third = await visit(created);
        expect(third.status).toBe(410);
        expect(await code(third)).toBe('share_expired');
        const listed = await list();
        expect(listed.items[0]).toMatchObject({ view_count: 2, max_views: 2, exhausted: true });
        // 到了上限的不再算「有效的分享」
        expect(listed.active).toBe(0);
    });

    it('到达上限后，已经打开页面的访客还能在一小时内加载图片；之后这条分享被清理', async () => {
        const data = await upload(5);
        await apply(t, noteCreate(1, { attachment_ids: [id(5)] }));
        const created = await create(1, { max_views: 1, expires_in_hours: 48 });
        const first = await visit(created);
        expect(first.status).toBe(200);
        const cookie = accessCookie(first);
        expect((await visit(created)).status).toBe(410);

        const image = await file(created, 5, cookie);
        expect(image.status).toBe(200);
        expect(new Uint8Array(await image.arrayBuffer())).toEqual(data);

        // 到期时间被提前到一小时之后
        const stored = await row<{ expires_at: number }>(`SELECT expires_at FROM shares`);
        expect(stored!.expires_at).toBe(t.clock.now() + HOUR);
        t.clock.advance(HOUR + 1);
        expect((await file(created, 5, cookie)).status).toBe(401);
        expect((await sweep()).sharesExpired).toBe(1);
    });

    it('没设上限的分享不受影响', async () => {
        await apply(t, noteCreate(1));
        const created = await create(1);
        for (let i = 0; i < 5; i++) expect((await visit(created)).status).toBe(200);
        expect((await list()).items[0]).toMatchObject({ view_count: 5, exhausted: false });
    });

    it('访问次数先记在内存里，落库时才写数据库', async () => {
        const { Runtime } = await import('../src/runtime');
        const slow = await (async () => {
            await resetDatabase();
            return createClaimedApp(withFiles(), {
                runtime: new Runtime({ flushIntervalMs: 60_000, refreshIntervalMs: 0, instanceTtlMs: 0 }),
            });
        })();
        t = slow;
        await apply(t, noteCreate(1));
        const created = await create(1, { max_views: 3 });
        // 第一个请求会把之前累计的用量落一次库，之后一分钟内不再落
        await visit(created);
        const before = (await row<{ view_count: number }>(`SELECT view_count FROM shares`))!.view_count;
        await visit(created);
        await visit(created);
        expect((await row<{ view_count: number }>(`SELECT view_count FROM shares`))!.view_count).toBe(before);
        // 上限按「已落库的加上内存里的」判断，不会因为还没落库就多放行
        expect((await visit(created)).status).toBe(410);

        t.clock.advance(61_000);
        await t.request('/api/v1/meta');
        expect((await row<{ view_count: number }>(`SELECT view_count FROM shares`))!.view_count).toBe(3);
    });
});

describe('分享的请求限额', () => {
    it('单个分享每日请求上限：只影响这一个分享，第二天恢复', async () => {
        await setSettings({ daily_requests_per_share: 10 });
        await apply(t, noteCreate(1));
        const busy = await create(1);
        const quiet = await create(1);

        for (let i = 0; i < 10; i++) expect((await visit(busy)).status).toBe(200);
        const blocked = await visit(busy);
        expect(blocked.status).toBe(429);
        expect(await code(blocked)).toBe('share_limit_reached');
        expect(Number(blocked.headers.get('retry-after'))).toBeGreaterThan(0);

        expect((await visit(quiet)).status).toBe(200);
        const listed = await list();
        expect(listed.items.find((item) => item.id === busy.share.id)!.requests_today).toBe(10);
        expect(listed.items.find((item) => item.id === quiet.share.id)!.requests_today).toBe(1);

        t.clock.advance(DAY - 12 * HOUR + 1000);
        expect((await visit(busy)).status).toBe(200);
    });

    it('令牌不对的请求也计入这个分享的请求数', async () => {
        await setSettings({ daily_requests_per_share: 10 });
        await apply(t, noteCreate(1));
        const created = await create(1);
        for (let i = 0; i < 10; i++) {
            expect((await visit({ id: created.share.id, token: 'AAAA' })).status).toBe(404);
        }
        expect((await visit(created)).status).toBe(429);
    });

    it('分享页每日请求预算：用完后所有分享暂停，主人的接口不受影响', async () => {
        await setSettings({ daily_share_requests: 3 });
        await apply(t, noteCreate(1));
        const a = await create(1);
        const b = await create(1);
        expect((await visit(a)).status).toBe(200);
        expect((await visit(b)).status).toBe(200);
        expect((await visit(a)).status).toBe(200);

        const blocked = await visit(b);
        expect(blocked.status).toBe(503);
        expect(await code(blocked)).toBe('budget_exhausted');
        expect(Number(blocked.headers.get('retry-after'))).toBeGreaterThan(0);
        expect((await verify(a, 'whatever')).status).toBe(503);

        // 主人照常使用，也能继续管理分享
        expect((await get(t, '/api/v1/notes')).status).toBe(200);
        expect((await list()).items).toHaveLength(2);
        expect((await apply(t, noteCreate(2))).status).toBe('ok');

        const usage = (await (await get(t, '/api/v1/usage')).json()) as {
            today: { share_requests: number };
            shares: { active: number; max_active: number };
        };
        // 被拒绝的请求也计数：它们同样到达了 Worker
        expect(usage.today.share_requests).toBe(5);
        expect(usage.shares).toEqual({ active: 2, max_active: 50 });

        // 第二天恢复
        t.clock.advance(12 * HOUR + 1000);
        expect((await visit(b)).status).toBe(200);
    });

    it('每日请求预算用完后（只保留核心功能），分享页也暂停', async () => {
        await apply(t, noteCreate(1));
        const created = await create(1);
        const day = new Date(t.clock.now()).toISOString().slice(0, 10);
        await db
            .prepare(
                `INSERT INTO usage_daily (day, requests) VALUES (?1, 80000)
                 ON CONFLICT (day) DO UPDATE SET requests = 80000`,
            )
            .bind(day)
            .run();
        expect((await visit(created)).status).toBe(503);
    });

    it('访客的读取不写数据库（落库的计数除外）', async () => {
        const { Runtime } = await import('../src/runtime');
        await resetDatabase();
        t = await createClaimedApp(withFiles(), {
            runtime: new Runtime({ flushIntervalMs: 60_000, refreshIntervalMs: 60_000, instanceTtlMs: 60_000 }),
        });
        await apply(t, noteCreate(1));
        const created = await create(1, { password: 'hunter22' });
        await visit(created);
        t.clock.advance(61_000);
        await t.request('/api/v1/meta');
        const written = async () =>
            (await row<{ rows_written: number }>(`SELECT rows_written FROM usage_daily`))!.rows_written;
        const before = await written();

        // 密码错了十次、读了十次：没有一次写库
        for (let i = 0; i < 10; i++) {
            await verify(created, 'wrong-password');
            await visit(created);
        }
        t.clock.advance(61_000);
        await t.request('/api/v1/meta');
        expect(await written()).toBe(before);
        expect(await count('auth_throttle')).toBe(0);
    });
});

describe('分享里的附件', () => {
    it('凭分享访问 cookie 读图片；没有 cookie 读不到', async () => {
        const data = await upload(5);
        await apply(t, noteCreate(1, { attachment_ids: [id(5)] }));
        const created = await create(1);
        const cookie = accessCookie(await visit(created));

        const res = await file(created, 5, cookie);
        expect(res.status).toBe(200);
        expect(res.headers.get('content-type')).toBe('image/png');
        expect(new Uint8Array(await res.arrayBuffer())).toEqual(data);
        expect(res.headers.get('content-security-policy')).toBe("sandbox; default-src 'none'");
        expect(res.headers.get('x-content-type-options')).toBe('nosniff');
        expect(res.headers.get('x-robots-tag')).toBe('noindex, nofollow');
        expect(res.headers.get('referrer-policy')).toBe('no-referrer');

        const anonymous = await file(created, 5);
        expect(anonymous.status).toBe(401);
        // 令牌放在请求头里也不行：附件只认 cookie
        const withToken = await t.request(`/api/v1/public/shares/${created.share.id}/files/${id(5)}`, {
            headers: { 'x-share-token': created.token },
        });
        expect(withToken.status).toBe(401);
    });

    it('Range 请求返回 206', async () => {
        const data = await upload(5);
        await apply(t, noteCreate(1, { attachment_ids: [id(5)] }));
        const created = await create(1);
        const cookie = accessCookie(await visit(created));
        const res = await file(created, 5, cookie, '', { range: 'bytes=100-199' });
        expect(res.status).toBe(206);
        expect(res.headers.get('content-range')).toBe('bytes 100-199/1000');
        expect(new Uint8Array(await res.arrayBuffer())).toEqual(data.slice(100, 200));
    });

    it('归属校验：通过分享读不到别的笔记的附件', async () => {
        await upload(5);
        await upload(6);
        await apply(t, noteCreate(1, { attachment_ids: [id(5)] }));
        await apply(t, noteCreate(2, { attachment_ids: [id(6)] }));
        const created = await create(1);
        const cookie = accessCookie(await visit(created));

        expect((await file(created, 5, cookie)).status).toBe(200);
        // 另一篇笔记的附件
        expect((await file(created, 6, cookie)).status).toBe(404);
        // 没有被任何笔记引用的附件
        await upload(7);
        expect((await file(created, 7, cookie)).status).toBe(404);
        // 不存在的附件
        expect((await file(created, 8, cookie)).status).toBe(404);

        // 主人把图片从笔记里删掉之后，访客也读不到了
        await apply(t, {
            type: 'note.put_content',
            id: id(1),
            base_content_version: 1,
            format: 'markdown',
            markdown: '没有图了',
            excerpt: '没有图了',
            schema_version: 0,
            attachment_ids: [],
        });
        expect((await file(created, 5, cookie)).status).toBe(404);
    });

    it('一条分享的 cookie 不能用在另一条分享上', async () => {
        await upload(5);
        await upload(6);
        await apply(t, noteCreate(1, { attachment_ids: [id(5)] }));
        await apply(t, noteCreate(2, { attachment_ids: [id(6)] }));
        const a = await create(1);
        const b = await create(2);
        const cookie = accessCookie(await visit(a));
        expect((await file(b, 6, cookie)).status).toBe(401);
    });

    it('撤销、过期、笔记被删除之后，附件立刻读不到', async () => {
        await upload(5);
        await apply(t, noteCreate(1, { attachment_ids: [id(5)] }));

        const revoked = await create(1);
        let cookie = accessCookie(await visit(revoked));
        await revoke(revoked.share.id);
        expect((await file(revoked, 5, cookie)).status).toBe(404);

        const expiring = await create(1, { expires_in_hours: 1 });
        t.clock.advance(30 * 60 * 1000);
        cookie = accessCookie(await visit(expiring));
        t.clock.advance(30 * 60 * 1000);
        expect((await file(expiring, 5, cookie)).status).toBe(401);

        const deleted = await create(1);
        cookie = accessCookie(await visit(deleted));
        await apply(t, { type: 'note.delete', id: id(1) });
        expect((await file(deleted, 5, cookie)).status).toBe(404);
    });

    it('关闭「分享页提供视频和文件」后，只有图片和缩略图能读', async () => {
        await upload(5);
        await upload(6, { kind: 'video', name: '片子.mp4', mime: 'video/mp4' });
        await upload(7, { kind: 'file', name: '表格.xlsx', mime: 'application/octet-stream' });
        await apply(t, noteCreate(1, { attachment_ids: [id(5), id(6), id(7)] }));
        const created = await create(1);

        let visited = await visit(created);
        const cookie = accessCookie(visited);
        expect(((await visited.json()) as SharedJson).allow_media).toBe(true);
        expect((await file(created, 6, cookie)).status).toBe(200);
        expect((await file(created, 7, cookie)).status).toBe(200);

        await setSettings({ share_allow_media: false });
        visited = await visit(created);
        expect(((await visited.json()) as SharedJson).allow_media).toBe(false);
        expect((await file(created, 5, cookie)).status).toBe(200);
        for (const n of [6, 7]) {
            const res = await file(created, n, cookie);
            expect(res.status).toBe(403);
            expect(await code(res)).toBe('attachment_type_disabled');
        }
    });

    it('缩略图', async () => {
        const thumb = bytes(200, 9);
        const init = await t.post(
            '/api/v1/attachments',
            { id: id(5), kind: 'video', size: 1000, thumb_size: 200, name: '片子.mp4', mime: 'video/mp4' },
            { cookie: t.cookie },
        );
        expect(init.status).toBe(200);
        const headers = { cookie: t.cookie, origin: ORIGIN };
        await t.request(`/api/v1/attachments/${id(5)}/body`, {
            method: 'PUT',
            headers: { ...headers, 'content-type': 'application/octet-stream', 'content-length': '1000' },
            body: bytes(1000, 5),
        });
        const putThumb = await t.request(`/api/v1/attachments/${id(5)}/thumb`, {
            method: 'PUT',
            headers: { ...headers, 'content-type': 'image/jpeg', 'content-length': '200' },
            body: thumb,
        });
        expect(putThumb.status).toBe(204);
        expect((await t.post(`/api/v1/attachments/${id(5)}/complete`, {}, { cookie: t.cookie })).status).toBe(200);
        await apply(t, noteCreate(1, { attachment_ids: [id(5)] }));

        // 同一篇笔记里再放一个没有缩略图的附件
        await upload(6);
        await apply(t, contentPut(1, 1, '两个附件', { attachment_ids: [id(5), id(6)] }));

        const created = await create(1);
        const visited = await visit(created);
        const cookie = accessCookie(visited);
        // 内容里说明了哪些附件有缩略图，页面不用去试
        expect(((await visited.json()) as SharedJson).thumbnails).toEqual([id(5)]);
        expect((await file(created, 6, cookie, '/thumb')).status).toBe(404);
        const res = await file(created, 5, cookie, '/thumb');
        expect(res.status).toBe(200);
        expect(res.headers.get('content-type')).toBe('image/jpeg');
        expect(new Uint8Array(await res.arrayBuffer())).toEqual(thumb);
    });

    it('实例没有启用附件：分享照常，附件读不到', async () => {
        await resetDatabase();
        t = await createClaimedApp();
        await apply(t, noteCreate(1));
        const created = await create(1);
        const visited = await visit(created);
        expect(((await visited.json()) as SharedJson).attachments).toBe(false);
        const res = await file(created, 5, accessCookie(visited));
        expect(res.status).toBe(404);
        expect(await code(res)).toBe('attachments_disabled');
    });
});

describe('笔记删除时分享自动失效', () => {
    it('笔记进回收站：分享在同一批操作里删除；恢复之后不会回来', async () => {
        await apply(t, noteCreate(1));
        await apply(t, noteCreate(2));
        const created = await create(1);
        const other = await create(2);

        await apply(t, { type: 'note.delete', id: id(1) });
        expect(await count('shares')).toBe(1);
        expect((await visit(created)).status).toBe(410);
        expect((await visit(other)).status).toBe(200);

        await apply(t, { type: 'note.restore', id: id(1) });
        expect((await visit(created)).status).toBe(410);
        expect((await list()).items.map((item) => item.id)).toEqual([other.share.id]);
    });

    it('文件夹进回收站：里面（包括子文件夹里）的笔记的分享都被删除', async () => {
        await apply(t, folderPut(20));
        await apply(t, folderPut(21, { parent_id: id(20) }));
        await apply(t, folderPut(22));
        await apply(t, noteCreate(1, { folder_id: id(20) }));
        await apply(t, noteCreate(2, { folder_id: id(21) }));
        await apply(t, noteCreate(3, { folder_id: id(22) }));
        await apply(t, noteCreate(4));
        const inside = await create(1);
        const nested = await create(2);
        const elsewhere = await create(3);
        const root = await create(4);

        await apply(t, { type: 'folder.delete', id: id(20) });
        expect((await visit(inside)).status).toBe(410);
        expect((await visit(nested)).status).toBe(410);
        expect((await visit(elsewhere)).status).toBe(200);
        expect((await visit(root)).status).toBe(200);
        expect(await count('shares')).toBe(2);
    });

    it('笔记被物理删除：分享跟着删除', async () => {
        await apply(t, noteCreate(1));
        const created = await create(1);
        await apply(t, { type: 'note.delete', id: id(1) });
        await apply(t, noteCreate(2));
        const second = await create(2);
        // 不经过回收站直接物理删除
        await apply(t, { type: 'note.purge', id: id(2) });
        expect(await count('shares')).toBe(0);
        expect((await visit(created)).status).toBe(410);
        expect((await visit(second)).status).toBe(410);
    });

    it('万一分享没被删掉，回收站里的笔记也读不到', async () => {
        await apply(t, noteCreate(1));
        const created = await create(1);
        // 绕过正常的删除，直接把笔记标成已删除
        await db.prepare(`UPDATE notes SET deleted_at = 1 WHERE id = ?`).bind(id(1)).run();
        expect((await visit(created)).status).toBe(410);
    });
});

describe('分享的管理', () => {
    it('列表可以只看某一篇笔记的；过期的不列出', async () => {
        await apply(t, noteCreate(1));
        await apply(t, noteCreate(2));
        const a = await create(1, { expires_in_hours: 1 });
        const b = await create(2);
        expect((await list(`?note_id=${id(1)}`)).items.map((item) => item.id)).toEqual([a.share.id]);
        expect((await list()).active).toBe(2);

        t.clock.advance(HOUR + 1);
        const listed = await list();
        expect(listed.items.map((item) => item.id)).toEqual([b.share.id]);
        expect(listed.active).toBe(1);
    });

    it('列表需要登录', async () => {
        expect((await t.request('/api/v1/shares')).status).toBe(401);
    });

    it('写保护期间：不能创建，但能撤销；访客照常能读、能校验密码', async () => {
        await apply(t, noteCreate(1));
        const created = await create(1, { password: 'hunter22' });
        const day = new Date(t.clock.now()).toISOString().slice(0, 10);
        await db
            .prepare(
                `INSERT INTO usage_daily (day, rows_written) VALUES (?1, 80000)
                 ON CONFLICT (day) DO UPDATE SET rows_written = 80000`,
            )
            .bind(day)
            .run();

        const blocked = await createRaw(1);
        expect(blocked.status).toBe(503);
        expect(await code(blocked)).toBe('write_protected');

        const ok = await verify(created, 'hunter22');
        expect(ok.status).toBe(204);
        expect((await visit(created, accessCookie(ok))).status).toBe(200);

        expect((await revoke(created.share.id)).status).toBe(204);
        expect((await visit(created)).status).toBe(410);
    });
});

describe('日志', () => {
    it('每个请求一条，只记路由模板：分享 id、令牌、密码都不进日志（docs/16-deployment.md 第 10 节）', async () => {
        await upload(2);
        await apply(t, noteCreate(1, { attachment_ids: [id(2)] }));
        const created = await create(1, { password: 'hunter22' });
        logs = [];

        expect((await verify(created, 'hunter23')).status).toBe(401);
        const cookie = accessCookie(await verify(created, 'hunter22'));
        expect((await visit(created, cookie)).status).toBe(200);
        expect((await file(created, 2, cookie)).status).toBe(200);
        expect((await t.request(`/api/v1/public/shares/${created.share.id}/nope`)).status).toBe(404);

        expect(logs.map((entry) => [entry.method, entry.route, entry.status])).toEqual([
            ['POST', '/api/v1/public/shares/:id/verify', 401],
            ['POST', '/api/v1/public/shares/:id/verify', 204],
            ['GET', '/api/v1/public/shares/:id', 200],
            ['GET', '/api/v1/public/shares/:id/files/:attachment_id', 200],
            // 没有匹配到接口：连路径都不记
            ['GET', '/api/*', 404],
        ]);
        const text = JSON.stringify(logs);
        for (const secret of [created.share.id, created.token, 'hunter22', cookie.split('=')[1] ?? '']) {
            expect(secret.length).toBeGreaterThan(0);
            expect(text).not.toContain(secret);
        }
        for (const entry of logs) {
            expect(Object.keys(entry).sort()).toEqual(
                ['message', 'method', 'ms', 'route', 'rows_read', 'rows_written', 'status'].sort(),
            );
            expect(entry.rows_read).toBeGreaterThanOrEqual(0);
        }
    });
});
