// 验证码器的图标包（M13 阶段 7）：只认 App 的会话；按钉住的地址整包转发，原样流出；上游失败、长度不对时 502
import { beforeEach, describe, expect, it } from 'vitest';
import { OTP_ICON_PACKS } from '../src/otp-icon-packs';
import { createClaimedApp, resetDatabase } from './helpers';
import { get } from './notes-helpers';
import { appSession, call, code, json } from './otp-helpers';

interface Packs {
    packs: { id: string; name: string; version: string; format: string; size: number; sha256: string }[];
}

/** 假的上游：按地址给出固定长度的内容，记下请求过哪些地址 */
function fakeUpstream(respond?: (url: string) => Response | Promise<Response>) {
    const requested: string[] = [];
    const outbound = (async (input: RequestInfo | URL) => {
        const url = input instanceof Request ? input.url : String(input);
        requested.push(url);
        if (respond) return respond(url);
        const pack = OTP_ICON_PACKS.find((candidate) => candidate.url === url);
        if (!pack) return new Response('not here', { status: 404 });
        const body = new Uint8Array(pack.size).fill(pack.id.length);
        return new Response(body, { status: 200, headers: { 'content-length': String(pack.size) } });
    }) as typeof fetch;
    return { outbound, requested };
}

beforeEach(resetDatabase);

describe('图标包', () => {
    it('列表给出钉住的版本、大小和哈希，按匹配的先后排', async () => {
        const t = await createClaimedApp();
        const token = await appSession(t);
        const body = await json<Packs>(await call(t, token, 'GET', '/api/v1/otp/icons'));
        expect(body.packs.map((pack) => pack.id)).toEqual(['aegis-icons', 'simple-icons']);
        for (const pack of body.packs) {
            expect(pack.sha256).toMatch(/^[0-9a-f]{64}$/);
            expect(pack.size).toBeGreaterThan(0);
            expect(Object.keys(pack).sort()).toEqual(['format', 'id', 'name', 'sha256', 'size', 'version']);
        }
    });

    it('网页的会话 403 app_only，没有会话 401', async () => {
        const t = await createClaimedApp();
        for (const path of ['/api/v1/otp/icons', '/api/v1/otp/icons/aegis-icons']) {
            const web = await get(t, path);
            expect(web.status, path).toBe(403);
            expect(await code(web)).toBe('app_only');
            expect((await t.request(path)).status, path).toBe(401);
        }
    });

    it('下载：只向钉住的地址要整包，原样流给 App', async () => {
        const upstream = fakeUpstream();
        const t = await createClaimedApp({}, { outbound: upstream.outbound });
        const token = await appSession(t);
        for (const pack of OTP_ICON_PACKS) {
            const res = await call(t, token, 'GET', `/api/v1/otp/icons/${pack.id}`);
            expect(res.status).toBe(200);
            expect(res.headers.get('content-type')).toBe('application/octet-stream');
            expect(res.headers.get('content-length')).toBe(String(pack.size));
            const bytes = new Uint8Array(await res.arrayBuffer());
            expect(bytes.length).toBe(pack.size);
            expect(bytes[0]).toBe(pack.id.length);
        }
        expect(upstream.requested).toEqual(OTP_ICON_PACKS.map((pack) => pack.url));
    });

    it('上游不带长度：多了、少了都让下载出错，流过去的不超过钉住的大小', async () => {
        const pack = OTP_ICON_PACKS.find((candidate) => candidate.id === 'aegis-icons')!;
        /** 不带 content-length 的上游：分块流出 n 个字节 */
        const streaming = (n: number) => () =>
            new Response(
                new ReadableStream<Uint8Array>({
                    start(controller) {
                        for (let sent = 0; sent < n; sent += 64 * 1024) {
                            controller.enqueue(new Uint8Array(Math.min(64 * 1024, n - sent)).fill(7));
                        }
                        controller.close();
                    },
                }),
                { status: 200 },
            );
        for (const n of [pack.size + 100_000, pack.size - 1]) {
            const t = await createClaimedApp({}, { outbound: fakeUpstream(streaming(n)).outbound });
            const token = await appSession(t);
            const res = await call(t, token, 'GET', `/api/v1/otp/icons/${pack.id}`);
            expect(res.status).toBe(200);
            expect(res.headers.get('content-length')).toBe(String(pack.size));
            let received = 0;
            const reader = res.body!.getReader();
            const read = async () => {
                for (;;) {
                    const { done, value } = await reader.read();
                    if (done) return;
                    received += value.length;
                }
            };
            await expect(read(), String(n)).rejects.toThrow();
            expect(received).toBeLessThanOrEqual(pack.size);
            await resetDatabase();
        }
        // 长度对的照常
        const t = await createClaimedApp({}, { outbound: fakeUpstream(streaming(pack.size)).outbound });
        const res = await call(t, await appSession(t), 'GET', `/api/v1/otp/icons/${pack.id}`);
        expect((await res.arrayBuffer()).byteLength).toBe(pack.size);
    });

    it('没有这个包 404，不向外发请求', async () => {
        const upstream = fakeUpstream();
        const t = await createClaimedApp({}, { outbound: upstream.outbound });
        const token = await appSession(t);
        const res = await call(t, token, 'GET', '/api/v1/otp/icons/favicon-of-github.com');
        expect(res.status).toBe(404);
        expect(await code(res)).toBe('not_found');
        expect(upstream.requested).toEqual([]);
    });

    it('上游出错、连不上、长度不对：502 icon_pack_unavailable', async () => {
        const cases: ((url: string) => Response | Promise<Response>)[] = [
            () => new Response('gone', { status: 404 }),
            () => Promise.reject(new TypeError('network down')),
            () => new Response(new Uint8Array(10), { status: 200, headers: { 'content-length': '10' } }),
        ];
        for (const respond of cases) {
            const t = await createClaimedApp({}, { outbound: fakeUpstream(respond).outbound });
            const token = await appSession(t);
            const res = await call(t, token, 'GET', '/api/v1/otp/icons/simple-icons');
            expect(res.status).toBe(502);
            expect(await code(res)).toBe('icon_pack_unavailable');
            await resetDatabase();
        }
    });
});
