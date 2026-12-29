// 接口请求的超时（app/features/shell/core/api.ts 的 withTimeout，D44）：服务端一次请求卡住时，页面不再一直等下去；
// 请求体大的、服务端要做很久的，不会因此在慢网络上永远发不成。
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
    API_TIMEOUT_MS,
    CLIENT_ERROR,
    LONG_API_TIMEOUT_MS,
    SLOW_UPLOAD_BYTES_PER_SECOND,
    unwrap,
    withTimeout,
} from '../app/features/shell/core/api';

/** 一直不回应的服务端：直到请求被取消 */
const hanging = (request: Request): Promise<Response> =>
    new Promise((_resolve, reject) => {
        request.signal.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
    });

afterEach(() => {
    vi.useRealTimers();
});

describe('接口请求的超时', () => {
    it('30 秒还没有响应：放弃，按连不上服务器处理（network_error）', async () => {
        vi.useFakeTimers();
        const send = withTimeout(hanging);
        const call = unwrap(send(new Request('http://localhost/api/v1/notes')).then((response) => ({ response })));
        const result = expect(call).rejects.toMatchObject({ code: CLIENT_ERROR.network });
        await vi.advanceTimersByTimeAsync(API_TIMEOUT_MS - 1);
        await vi.advanceTimersByTimeAsync(1);
        await result;
    });

    it('有请求体时按慢网络发完它的时间放宽：1 MiB 的正文多给 64 秒', async () => {
        vi.useFakeTimers();
        const send = withTimeout(hanging);
        const body = 'x'.repeat(1024 * 1024);
        const extra = (body.length / SLOW_UPLOAD_BYTES_PER_SECOND) * 1000;
        expect(extra).toBe(64_000);
        let settled = false;
        const call = send(new Request('http://localhost/api/v1/sync/push', { method: 'POST', body })).finally(() => {
            settled = true;
        });
        const result = expect(call).rejects.toBeInstanceOf(TypeError);
        // 普通的 30 秒过了还在等
        await vi.advanceTimersByTimeAsync(API_TIMEOUT_MS + extra - 1);
        expect(settled).toBe(false);
        await vi.advanceTimersByTimeAsync(1);
        await result;
    });

    it('服务端要做很久的接口另给上限：5 分钟之内都等', async () => {
        vi.useFakeTimers();
        const send = withTimeout(hanging, LONG_API_TIMEOUT_MS);
        let settled = false;
        const call = send(new Request('http://localhost/api/v1/attachments/a/complete', { method: 'POST' })).finally(
            () => {
                settled = true;
            },
        );
        const result = expect(call).rejects.toBeInstanceOf(TypeError);
        await vi.advanceTimersByTimeAsync(LONG_API_TIMEOUT_MS - 1);
        expect(settled).toBe(false);
        await vi.advanceTimersByTimeAsync(1);
        await result;
    });

    it('按时回来的照常返回，计时随之清掉', async () => {
        vi.useFakeTimers();
        const send = withTimeout(async () => new Response('{}', { status: 200 }));
        const response = await send(new Request('http://localhost/api/v1/notes'));
        expect(response.status).toBe(200);
        expect(vi.getTimerCount()).toBe(0);
    });

    it('调用方自己取消的：照旧是取消，不算连不上', async () => {
        const controller = new AbortController();
        const send = withTimeout(hanging);
        const call = send(new Request('http://localhost/api/v1/notes', { signal: controller.signal }));
        controller.abort();
        await expect(call).rejects.toMatchObject({ name: 'AbortError' });
    });

    it('发出去的请求带着原来的方法、请求头和请求体', async () => {
        let seen: Request | null = null;
        const send = withTimeout(async (request) => {
            seen = request;
            return new Response(null, { status: 204 });
        });
        await send(
            new Request('http://localhost/api/v1/sync/push', {
                method: 'POST',
                headers: { 'content-type': 'application/json' },
                body: '{"a":1}',
            }),
        );
        expect(seen!.method).toBe('POST');
        expect(seen!.headers.get('content-type')).toBe('application/json');
        expect(await seen!.text()).toBe('{"a":1}');
    });
});
