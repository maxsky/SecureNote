// 代取外部图片（D50）：地址的核对、跳转、类型、大小、超时、缓存，和响应头
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { type CachedImage, EdgeImageCache, type ImageCache } from '../src/infra/image-cache';
import { EXTERNAL_IMAGE, ExternalImageService, externalImageUrl } from '../src/services/external-image.service';
import { imageTypeOf } from '../src/services/image-type';
import { MemoryJsonCache } from './app-update-helpers';
import { createClaimedApp, resetDatabase } from './helpers';
import { code } from './otp-helpers';

const HOST = 'img.example.com';
const IMAGE = `https://${HOST}/a.png?token=secret`;
const bytesOf = (text: string): Uint8Array => Uint8Array.from(text, (ch) => ch.charCodeAt(0));
const PNG = bytesOf('\x89PNG\r\n\x1a\n' + 'x'.repeat(3000));
const PATH = '/api/v1/external-images?url=';

class MemoryImageCache implements ImageCache {
    readonly entries = new Map<string, { type: string; bytes: Uint8Array; ttl: number }>();
    async get(key: string): Promise<CachedImage | null> {
        const hit = this.entries.get(key);
        return hit ? { type: hit.type, body: new Response(hit.bytes).body! } : null;
    }
    async put(key: string, image: CachedImage, ttl: number): Promise<void> {
        // 传到一半断了也留下收到的：Cache API 不保证丢掉半张，要靠调用方删
        const parts: Uint8Array[] = [];
        try {
            for await (const part of image.body) parts.push(part);
        } catch {
            // 断了
        }
        this.entries.set(key, { type: image.type, bytes: new Uint8Array(await new Blob(parts).arrayBuffer()), ttl });
    }
    async delete(key: string): Promise<void> {
        this.entries.delete(key);
    }
}

type Answer = (url: string, init: RequestInit) => Response | Promise<Response>;

function fakeHost(answers: Record<string, Answer>) {
    const requests: { url: string; headers: Headers }[] = [];
    const outbound = (async (input: RequestInfo | URL, init: RequestInit = {}) => {
        requests.push({ url: String(input), headers: new Headers(init.headers) });
        expect(init.redirect).toBe('manual');
        return (await answers[String(input)]?.(String(input), init)) ?? new Response('no', { status: 404 });
    }) as typeof fetch;
    return { outbound, requests, urls: () => requests.map((request) => request.url) };
}
const png: Answer = () => new Response(PNG, { headers: { 'content-type': 'text/plain' } });
const redirect =
    (to: string): Answer =>
    () =>
        new Response(null, { status: 302, headers: { location: to } });

function service(answers: Record<string, Answer>, limits: Partial<Record<keyof typeof EXTERNAL_IMAGE, number>> = {}) {
    const host = fakeHost(answers);
    const images = new MemoryImageCache();
    const failures = new MemoryJsonCache();
    const proxy = new ExternalImageService(host.outbound, images, failures, undefined, () => 1, {
        ...EXTERNAL_IMAGE,
        ...limits,
    });
    return { host, images, failures, open: (url = IMAGE) => proxy.open(url, 'notes.example.com') };
}
const expectUnavailable = (work: Promise<unknown>) =>
    expect(work).rejects.toMatchObject({ code: 'external_image_unavailable' });

describe('能代取的地址', () => {
    it.each([
        ['https://img.example.com/a.png#x', 'https://img.example.com/a.png'],
        ['https://img.example.com:8443/a', 'https://img.example.com:8443/a'],
    ])('%s 可以', (raw, href) => expect(externalImageUrl(raw, 'notes.example.com')?.href).toBe(href));

    it.each([
        '',
        'a.png',
        'http://img.example.com/a.png',
        'data:image/png;base64,AA',
        'https://user:pass@img.example.com/a',
        'https://127.0.0.1/a',
        'https://2130706433/a',
        'https://0x7f.1/a',
        'https://[::1]/a',
        'https://localhost/a',
        'https://nas.local/a',
        'https://metadata.internal./a',
        'https://notes.example.com/api/v1/meta',
        'https://NOTES.example.com./a',
    ])('%s 不行', (raw) => expect(externalImageUrl(raw, 'notes.example.com')).toBeNull());
});

describe('按文件头认类型', () => {
    const SVG = '<?xml version="1.0"?><!-- c --><svg xmlns="http://www.w3.org/2000/svg"/>';
    it.each([
        ['\x89PNG\r\n\x1a\n', null, 'image/png'],
        ['\xff\xd8\xff\xe0', null, 'image/jpeg'],
        ['GIF89a', null, 'image/gif'],
        ['RIFF\0\0\0\0WEBPVP8 ', null, 'image/webp'],
        ['\0\0\0\x20ftypavif', null, 'image/avif'],
        ['\0\0\0\x20ftypmif1\0\0\0\0mif1avif', null, 'image/avif'],
        ['BM\0\0', null, 'image/bmp'],
        ['\0\0\x01\0\x01\0', null, 'image/x-icon'],
        [SVG, 'image/svg+xml; charset=utf-8', 'image/svg+xml'],
        // 图床没说是 SVG 的不认：一个带着 <svg 的网页也对得上
        [SVG, 'text/html', null],
        ['<html></html>', 'image/svg+xml', null],
        ['<html></html>', 'image/png', null],
        ['\0\0\0\x20ftypmp42', 'image/avif', null],
        ['', 'image/png', null],
    ])('%j（%s）→ %s', (head, declared, type) => expect(imageTypeOf(bytesOf(head), declared)).toBe(type));
});

describe('向图床取', () => {
    it('原样给出图片，记进缓存；第二次不再向图床要', async () => {
        const { host, images, open } = service({ [IMAGE]: png });
        const first = await open();
        expect(first.type).toBe('image/png');
        expect(new Uint8Array(await new Response(first.body).arrayBuffer())).toEqual(PNG);
        await first.stored;
        expect([...images.entries.values()][0]!.ttl).toBe(Math.round(EXTERNAL_IMAGE.cacheSeconds * 0.9));
        expect(new Uint8Array(await new Response((await open()).body).arrayBuffer())).toEqual(PNG);
        expect(host.requests).toHaveLength(1);
        const { headers } = host.requests[0]!;
        expect([...headers.keys()].sort()).toEqual(['accept', 'user-agent']);
    });

    it('跟着跳转，相对地址也行', async () => {
        const { host, open } = service({
            [IMAGE]: redirect('/b.png'),
            [`https://${HOST}/b.png`]: redirect('https://cdn.example.net/c.png'),
            'https://cdn.example.net/c.png': png,
        });
        expect((await open()).type).toBe('image/png');
        expect(host.requests).toHaveLength(3);
    });

    it.each([
        'http://img.example.com/a.png',
        'https://127.0.0.1/a',
        'https://notes.example.com/api/v1/notes',
        'https://%',
    ])('跳到不合格的地址就停：%s', async (to) => {
        const { host, open } = service({ [IMAGE]: redirect(to) });
        await expectUnavailable(open());
        expect(host.urls()).toEqual([IMAGE]);
    });

    it('跳转最多 5 次', async () => {
        const { host, open } = service({ [IMAGE]: redirect(IMAGE) });
        await expectUnavailable(open());
        expect(host.requests).toHaveLength(6);
    });

    it('失败的记住几分钟，不反复去要；日志只有域名', async () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
        const { host, open } = service({});
        await expectUnavailable(open());
        await expectUnavailable(open());
        expect(host.requests).toHaveLength(1);
        expect(warn.mock.calls).toEqual([['external image failed', HOST, 'HTTP 404']]);
        warn.mockRestore();
    });

    it('不是图片、连不上、说了太大的：取不到', async () => {
        await expectUnavailable(service({ [IMAGE]: () => new Response('<html>') }).open());
        await expectUnavailable(service({ [IMAGE]: () => new Response(null) }).open());
        await expectUnavailable(service({ [IMAGE]: () => Promise.reject(new TypeError('refused')) }).open());
        const big = () => new Response(PNG, { headers: { 'content-length': String(EXTERNAL_IMAGE.maxBytes + 1) } });
        await expectUnavailable(service({ [IMAGE]: big }).open());
    });

    it('没说长度、传着传着超了上限：断开，不留在缓存里，下次也不再去要', async () => {
        const stream = () =>
            new Response(
                new ReadableStream({
                    pull(controller) {
                        controller.enqueue(PNG);
                    },
                }),
            );
        const { host, images, open } = service({ [IMAGE]: stream }, { maxBytes: 10_000 });
        const image = await open();
        await expect(new Response(image.body).arrayBuffer()).rejects.toThrow();
        await image.stored;
        expect(images.entries.size).toBe(0);
        await expectUnavailable(open());
        expect(host.requests).toHaveLength(1);
    });

    it('图床传到一半断了、停住了：不留半张', async () => {
        const half =
            (then: (controller: ReadableStreamDefaultController) => void): Answer =>
            () => {
                let first = true;
                return new Response(
                    new ReadableStream({
                        pull(controller) {
                            if (first) controller.enqueue(PNG);
                            else then(controller);
                            first = false;
                            return undefined;
                        },
                    }),
                );
            };
        for (const answer of [half((controller) => controller.error(new Error('reset'))), half(() => {})]) {
            const { host, images, open } = service({ [IMAGE]: answer }, { stallTimeoutMs: 50 });
            const image = await open();
            await expect(new Response(image.body).arrayBuffer()).rejects.toThrow();
            await image.stored;
            expect(images.entries.size).toBe(0);
            await expectUnavailable(open());
            expect(host.requests).toHaveLength(1);
        }
    });

    it('看的人走了：缓存照样写完，不算图床的错', async () => {
        const big = new Uint8Array(2_000_000);
        big.set(PNG);
        const { images, failures, open } = service({ [IMAGE]: () => new Response(big) });
        const image = await open();
        await image.body.cancel();
        await image.stored;
        expect([...images.entries.values()][0]!.bytes).toEqual(big);
        expect(failures.entries.size).toBe(0);
    });

    it('真的 Cache API：存得进、取得出、删得掉', async () => {
        const cache = new EdgeImageCache();
        await cache.put('k', { type: 'image/png', body: new Response(PNG).body! }, 60);
        const hit = await cache.get('k');
        expect(hit!.type).toBe('image/png');
        expect(new Uint8Array(await new Response(hit!.body).arrayBuffer())).toEqual(PNG);
        await cache.delete('k');
        expect(await cache.get('k')).toBeNull();
    });

    it('图床不回应：超时', async () => {
        const silent: Answer = (_url, init) =>
            new Promise((_, reject) => init.signal!.addEventListener('abort', () => reject(init.signal!.reason)));
        await expectUnavailable(service({ [IMAGE]: silent }, { responseTimeoutMs: 20 }).open());
    });

    it('测试用的源只收本机的', async () => {
        const host = fakeHost({ [`http://127.0.0.1:9/?url=${encodeURIComponent(IMAGE)}`]: png });
        const open = (stub: string) =>
            new ExternalImageService(host.outbound, new MemoryImageCache(), new MemoryJsonCache(), stub).open(
                IMAGE,
                'x',
            );
        expect((await open('http://127.0.0.1:9')).type).toBe('image/png');
        await expectUnavailable(open('https://evil.example.com'));
        expect(host.requests).toHaveLength(1);
    });
});

describe('接口', () => {
    beforeEach(resetDatabase);
    const start = async (answers: Record<string, Answer>) => {
        const host = fakeHost(answers);
        const t = await createClaimedApp(
            {},
            { outbound: host.outbound, images: new MemoryImageCache(), cache: new MemoryJsonCache() },
        );
        // <img> 带得上 cookie，带不了网页的请求头
        const get = (url: string, headers: Record<string, string> = { cookie: t.cookie }) =>
            t.request(PATH + encodeURIComponent(url), { headers: { 'x-requested-with': '', ...headers } });
        return { host, get };
    };

    it('登录了才给；响应头不让里面的脚本跑起来', async () => {
        const svg = '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>';
        const { host, get } = await start({
            [IMAGE]: () => new Response(svg, { headers: { 'content-type': 'image/svg+xml', 'set-cookie': 'a=b' } }),
        });
        expect((await get(IMAGE, {})).status).toBe(401);
        expect(host.requests).toHaveLength(0);

        const res = await get(IMAGE);
        expect(res.status).toBe(200);
        expect(await res.text()).toBe(svg);
        expect(res.headers.get('content-type')).toBe('image/svg+xml');
        expect(res.headers.get('content-security-policy')).toMatch(/^sandbox; default-src 'none'/);
        expect(res.headers.get('x-content-type-options')).toBe('nosniff');
        expect(res.headers.get('cross-origin-resource-policy')).toBe('same-origin');
        expect(res.headers.get('cache-control')).toBe('private, max-age=604800');
        expect(res.headers.get('set-cookie')).toBeNull();
    });

    it('地址不合格是 400，取不到是 502 而且不让浏览器缓存', async () => {
        const { get } = await start({});
        expect((await get('http://img.example.com/a.png')).status).toBe(400);
        const res = await get(IMAGE);
        expect(res.status).toBe(502);
        expect(await code(res)).toBe('external_image_unavailable');
        expect(res.headers.get('cache-control')).toBe('no-store');
    });
});
