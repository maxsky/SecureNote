// 分享页：接口的各种响应归成访客能看懂的几种情况，以及页面的流程（docs/12-sharing.md 第 4、7 节）。
import type { SharedNote } from '@securenote/api-contract';
import { describe, expect, it, vi } from 'vitest';
import { createSharePage, type SharePageDeps } from '../app/features/share-page/core/share-page';
import {
    createSharePageGateway,
    type SharePageGateway,
    type ShareReadOutcome,
    type ShareVerifyOutcome,
} from '../app/features/share-page/core/share-page.gateway';
import { SHARE_PAGE_TEXT } from '../app/features/share-page/core/texts';

const SHARE_ID = 'AbCdEfGhIjKlMnOp';
const TOKEN = 'T'.repeat(43);
const ATTACHMENT = '0192f3a4-5b6c-7d8e-9f01-23456789abcd';

const shared = (note: Partial<NonNullable<SharedNote['note']>> = {}, rest: Partial<SharedNote> = {}): SharedNote => ({
    password_required: false,
    note: {
        title: '周报',
        format: 'rich',
        schema_version: 1,
        doc: JSON.stringify({ type: 'doc', content: [{ type: 'paragraph' }] }),
        markdown: null,
        updated_at: 1_000,
        ...note,
    },
    expires_at: 2_000,
    attachments: true,
    thumbnails: [],
    allow_media: true,
    ...rest,
});

const json = (body: unknown, status = 200): Response =>
    new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const apiError = (status: number, code: string, details?: Record<string, unknown>): Response =>
    json({ error: { code, message: '调试信息', ...(details ? { details } : {}) } }, status);

describe('分享页的接口', () => {
    const read = (response: Response | Error) => {
        const fetcher = vi.fn(async () => {
            if (response instanceof Error) throw response;
            return response;
        });
        return { fetcher, outcome: createSharePageGateway(fetcher as unknown as typeof fetch).read(SHARE_ID, TOKEN) };
    };

    it('读取：令牌放在请求头里，不在地址里', async () => {
        const { fetcher, outcome } = read(json(shared()));
        expect(await outcome).toMatchObject({ type: 'content', shared: { note: { title: '周报' } } });
        const [path, init] = fetcher.mock.calls[0] as unknown as [string, RequestInit];
        expect(path).toBe(`/api/v1/public/shares/${SHARE_ID}`);
        expect(path).not.toContain(TOKEN);
        expect(new Headers(init.headers).get('X-Share-Token')).toBe(TOKEN);
        // 分享访问 cookie 要能存下来、带回去
        expect(init.credentials).toBe('same-origin');
    });

    it('需要访问密码', async () => {
        const { outcome } = read(json({ ...shared(), password_required: true, note: null }));
        expect(await outcome).toEqual({ type: 'password', expiresAt: 2_000 });
    });

    it.each([
        [apiError(404, 'not_found'), 'invalid_link'],
        [apiError(400, 'invalid_request'), 'invalid_link'],
        [apiError(410, 'share_expired'), 'expired'],
        [apiError(429, 'share_limit_reached'), 'busy'],
        [apiError(503, 'budget_exhausted'), 'busy'],
        [apiError(429, 'rate_limited'), 'rate_limited'],
        [apiError(503, 'quota_exhausted'), 'unavailable'],
        [apiError(500, 'internal_error'), 'unavailable'],
        [apiError(418, 'some_future_code'), 'unavailable'],
        [new Response('<html>502</html>', { status: 502 }), 'unavailable'],
        [new TypeError('Failed to fetch'), 'offline'],
    ])('失败的响应归成访客能看懂的原因（%#）', async (response, reason) => {
        expect(await read(response).outcome).toEqual({ type: 'failure', reason });
    });

    it('熔断期间边缘返回的是 403 和一个网页，不是接口的 JSON：当作「今日访问量已达上限」', async () => {
        const blocked = new Response('<!DOCTYPE html><title>Attention Required!</title>', {
            status: 403,
            headers: { 'content-type': 'text/html' },
        });
        expect(await read(blocked).outcome).toEqual({ type: 'failure', reason: 'busy' });
    });

    it('当前地址不是规范源：告诉页面该跳到哪里', async () => {
        const { outcome } = read(apiError(421, 'wrong_origin', { canonical_origin: 'https://note.example.com' }));
        expect(await outcome).toEqual({ type: 'redirect', origin: 'https://note.example.com' });
    });

    it('提交密码：对、不对、被限流', async () => {
        const verify = (response: Response) => {
            const fetcher = vi.fn(async () => response);
            const gateway = createSharePageGateway(fetcher as unknown as typeof fetch);
            return { fetcher, outcome: gateway.verify(SHARE_ID, TOKEN, 'hunter22') };
        };
        const ok = verify(new Response(null, { status: 204 }));
        expect(await ok.outcome).toEqual({ type: 'ok' });
        const [path, init] = ok.fetcher.mock.calls[0] as unknown as [string, RequestInit];
        expect(path).toBe(`/api/v1/public/shares/${SHARE_ID}/verify`);
        expect(init.method).toBe('POST');
        expect(JSON.parse(String(init.body))).toEqual({ password: 'hunter22' });
        expect(new Headers(init.headers).get('X-Share-Token')).toBe(TOKEN);

        expect(await verify(apiError(401, 'invalid_credentials')).outcome).toEqual({ type: 'wrong_password' });
        expect(await verify(apiError(429, 'rate_limited')).outcome).toEqual({
            type: 'failure',
            reason: 'rate_limited',
        });
        expect(await verify(apiError(410, 'share_expired')).outcome).toEqual({ type: 'failure', reason: 'expired' });
    });
});

describe('分享页的流程', () => {
    function setup(
        reads: ShareReadOutcome[],
        verifies: ShareVerifyOutcome[] = [],
        overrides: Partial<SharePageDeps> = {},
    ) {
        const gateway = {
            read: vi.fn(async () => reads.shift() ?? { type: 'failure' as const, reason: 'unavailable' as const }),
            verify: vi.fn(async () => verifies.shift() ?? { type: 'ok' as const }),
        } satisfies SharePageGateway;
        const deps = {
            gateway,
            shareId: SHARE_ID,
            token: TOKEN,
            parseMarkdown: vi.fn(async (markdown: string) => ({
                type: 'doc',
                content: [{ type: 'text', text: markdown }],
            })),
            redirect: vi.fn(),
            download: vi.fn(),
            ...overrides,
        };
        return { page: createSharePage(deps), gateway, deps };
    }

    const content = (...args: Parameters<typeof shared>): ShareReadOutcome => ({
        type: 'content',
        shared: shared(...args),
    });

    it('富文本笔记：直接显示文档，不加载 Markdown 的解析器', async () => {
        const { page, deps } = setup([content()]);
        expect(page.phase.value).toBe('loading');
        await page.load();
        expect(page.phase.value).toBe('ready');
        expect(page.document.value).toEqual({
            title: '周报',
            doc: { type: 'doc', content: [{ type: 'paragraph' }] },
            updatedAt: 1_000,
            newerSchema: false,
        });
        expect(page.expiresAt.value).toBe(2_000);
        expect(page.attachments.value).toBe(true);
        expect(page.blocked.value).toBeNull();
        expect(deps.parseMarkdown).not.toHaveBeenCalled();
    });

    it('Markdown 笔记：解析成同样的文档结构再显示', async () => {
        const { page, deps } = setup([
            content({ format: 'markdown', schema_version: 0, doc: null, markdown: '# 标题' }),
        ]);
        await page.load();
        expect(deps.parseMarkdown).toHaveBeenCalledWith('# 标题');
        expect(page.document.value?.doc).toEqual({ type: 'doc', content: [{ type: 'text', text: '# 标题' }] });
    });

    it('笔记的 schema 版本比页面认识的新：照样显示，并提示可能不全', async () => {
        const { page } = setup([content({ schema_version: 99 })]);
        await page.load();
        expect(page.phase.value).toBe('ready');
        expect(page.document.value?.newerSchema).toBe(true);
    });

    it('正文不是合法的 JSON：说明暂时无法访问，而不是白屏', async () => {
        const { page } = setup([content({ doc: '{不是 JSON' })]);
        await page.load();
        expect(page.phase.value).toBe('failed');
        expect(page.failure.value).toBe('unavailable');
    });

    it('链接里没有令牌，或者令牌里有不该有的字符：不发请求就知道链接不对', async () => {
        for (const token of ['', 'short', '令牌'.repeat(10), `${TOKEN} `]) {
            const { page, gateway } = setup([content()], [], { token });
            await page.load();
            expect(page.failure.value).toBe('invalid_link');
            expect(gateway.read).not.toHaveBeenCalled();
        }
    });

    it('打不开时说明原因；重试之后可以恢复', async () => {
        const { page } = setup([{ type: 'failure', reason: 'offline' }, content()]);
        await page.load();
        expect(page.phase.value).toBe('failed');
        expect(page.failure.value).toBe('offline');
        await page.load();
        expect(page.phase.value).toBe('ready');
        expect(page.failure.value).toBeNull();
    });

    it('当前地址不是规范源：整页跳过去', async () => {
        const { page, deps } = setup([{ type: 'redirect', origin: 'https://note.example.com' }]);
        await page.load();
        expect(deps.redirect).toHaveBeenCalledWith('https://note.example.com');
    });

    describe('访问密码', () => {
        it('密码不对：留在输密码的界面，清空输入，可以再试；对了之后显示内容', async () => {
            const { page, gateway } = setup(
                [{ type: 'password', expiresAt: 2_000 }, content()],
                [{ type: 'wrong_password' }, { type: 'ok' }],
            );
            await page.load();
            expect(page.phase.value).toBe('password');
            expect(page.expiresAt.value).toBe(2_000);

            page.password.value = '错的';
            await page.submitPassword();
            expect(gateway.verify).toHaveBeenLastCalledWith(SHARE_ID, TOKEN, '错的');
            expect(page.phase.value).toBe('password');
            expect(page.passwordError.value).toBe(SHARE_PAGE_TEXT.password.wrong);
            expect(page.password.value).toBe('');

            page.password.value = 'hunter22';
            await page.submitPassword();
            expect(page.phase.value).toBe('ready');
            expect(page.passwordError.value).toBeNull();
            expect(page.password.value).toBe('');
            expect(gateway.read).toHaveBeenCalledTimes(2);
        });

        it('没输密码时不提交', async () => {
            const { page, gateway } = setup([{ type: 'password', expiresAt: 2_000 }]);
            await page.load();
            await page.submitPassword();
            expect(gateway.verify).not.toHaveBeenCalled();
        });

        it('试得太频繁被限流：留在输密码的界面，提示等一会儿', async () => {
            const { page } = setup(
                [{ type: 'password', expiresAt: 2_000 }],
                [{ type: 'failure', reason: 'rate_limited' }],
            );
            await page.load();
            page.password.value = 'hunter22';
            await page.submitPassword();
            expect(page.phase.value).toBe('password');
            expect(page.passwordError.value).toBe(SHARE_PAGE_TEXT.password.tooMany);
        });

        it('输密码的时候分享失效了：说明原因', async () => {
            const { page } = setup([{ type: 'password', expiresAt: 2_000 }], [{ type: 'failure', reason: 'expired' }]);
            await page.load();
            page.password.value = 'hunter22';
            await page.submitPassword();
            expect(page.phase.value).toBe('failed');
            expect(page.failure.value).toBe('expired');
        });
    });

    describe('附件', () => {
        it('附件的地址指向这条分享自己的接口，地址里没有令牌', async () => {
            const { page } = setup([content({}, { thumbnails: [ATTACHMENT] })]);
            await page.load();
            const file = await page.host.resolveAttachment!(ATTACHMENT);
            expect(file.url).toBe(`/api/v1/public/shares/${SHARE_ID}/files/${ATTACHMENT}`);
            expect(file.url).not.toContain(TOKEN);
            const thumb = await page.host.resolveThumbnail!(ATTACHMENT);
            expect(thumb.url).toBe(`/api/v1/public/shares/${SHARE_ID}/files/${ATTACHMENT}/thumb`);
        });

        it('没有缩略图的附件不去取封面', async () => {
            const { page } = setup([content()]);
            await page.load();
            await expect(page.host.resolveThumbnail!(ATTACHMENT)).rejects.toThrow();
        });

        it('点文件卡片：下载', async () => {
            const { page, deps } = setup([content()]);
            await page.load();
            page.host.openAttachment!(ATTACHMENT);
            expect(deps.download).toHaveBeenCalledWith(`/api/v1/public/shares/${SHARE_ID}/files/${ATTACHMENT}`);
        });

        it('主人关闭了视频和文件：这几类显示「分享者未开放下载」，图片不受影响', async () => {
            const { page } = setup([content({}, { allow_media: false })]);
            await page.load();
            expect(page.blocked.value).toEqual({
                kinds: ['video', 'audio', 'file'],
                note: SHARE_PAGE_TEXT.mediaBlocked,
            });
        });

        it('实例没有启用附件', async () => {
            const { page } = setup([content({}, { attachments: false })]);
            await page.load();
            expect(page.attachments.value).toBe(false);
        });
    });

    describe('给访问 cookie 续期', () => {
        it('没有密码的分享：用占位的密码走一次校验接口，不再读一次内容（那会多算一次访问）', async () => {
            const { page, gateway } = setup([content()]);
            await page.load();
            await page.keepAlive();
            expect(gateway.verify).toHaveBeenCalledWith(SHARE_ID, TOKEN, '-');
            expect(gateway.read).toHaveBeenCalledTimes(1);
        });

        it('有密码的分享：用通过校验的那个密码', async () => {
            const { page, gateway } = setup([{ type: 'password', expiresAt: 2_000 }, content()], [{ type: 'ok' }]);
            await page.load();
            page.password.value = 'hunter22';
            await page.submitPassword();
            await page.keepAlive();
            expect(gateway.verify).toHaveBeenLastCalledWith(SHARE_ID, TOKEN, 'hunter22');
        });

        it('内容还没显示出来、或者实例没有附件时不续', async () => {
            const waiting = setup([{ type: 'password', expiresAt: 2_000 }]);
            await waiting.page.load();
            await waiting.page.keepAlive();
            expect(waiting.gateway.verify).not.toHaveBeenCalled();

            const plain = setup([content({}, { attachments: false })]);
            await plain.page.load();
            await plain.page.keepAlive();
            expect(plain.gateway.verify).not.toHaveBeenCalled();
        });
    });
});
