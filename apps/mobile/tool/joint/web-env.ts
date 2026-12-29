// 让 Web 的模块能在 Node 里跑（双端联合测试的 Web 一侧，docs/17-testing.md、D44）。在导入任何 Web 的模块之前调用：
// - 接口客户端（openapi-fetch）在创建时取全局的 Request，Web 发的都是相对地址：换成一个按实例地址补全的 Request；
// - fetch 带上 cookie（Web 的会话在 cookie 里）和同源的 Origin，收下服务端设的 cookie；
// - Pinia：Web 的状态都在 Pinia 的 store 里；
// - Web Worker：登录、解锁时的 Argon2id 在 Worker 里算（auth/core/kdf.worker.ts）。Node 没有浏览器的 Worker，
//   这里在同一个进程里跑 Web 自己的那个 Worker 文件，它只用 self.onmessage 和 self.postMessage。
import { createPinia, setActivePinia } from 'pinia';

export function installWebEnvironment(base: string): void {
    const origin = new URL(base).origin;
    const jar = new Map<string, string>();
    const NativeRequest = globalThis.Request;
    const nativeFetch = globalThis.fetch;

    class InstanceRequest extends NativeRequest {
        constructor(input: RequestInfo | URL, init?: RequestInit) {
            super(typeof input === 'string' && input.startsWith('/') ? `${origin}${input}` : input, init);
        }
    }
    globalThis.Request = InstanceRequest as typeof Request;
    globalThis.fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
        const request = new InstanceRequest(input as RequestInfo, init);
        const headers = new Headers(request.headers);
        if (jar.size > 0) headers.set('Cookie', [...jar].map(([name, value]) => `${name}=${value}`).join('; '));
        // 浏览器里同源的请求带的就是这个：服务端据此认定凭 cookie 的写请求不是跨站来的
        headers.set('Origin', origin);
        const response = await nativeFetch(new NativeRequest(request, { headers }));
        for (const cookie of response.headers.getSetCookie()) {
            const pair = cookie.split(';')[0] ?? '';
            const eq = pair.indexOf('=');
            if (eq <= 0) continue;
            const name = pair.slice(0, eq).trim();
            const value = pair.slice(eq + 1).trim();
            if (value === '' || /max-age=0/i.test(cookie)) jar.delete(name);
            else jar.set(name, value);
        }
        return response;
    };

    setActivePinia(createPinia());

    const scope: { onmessage: ((event: { data: unknown }) => void) | null; postMessage(message: unknown): void } = {
        onmessage: null,
        postMessage: () => undefined,
    };
    let loaded: Promise<void> | null = null;
    /** 一次只算一个（测试里的命令是一条一条来的），算完由 Worker 文件经 self.postMessage 交回来 */
    class InProcessWorker {
        onmessage: ((event: { data: unknown }) => void) | null = null;
        onerror: unknown = null;
        onmessageerror: unknown = null;
        constructor(private readonly url: URL) {}
        postMessage(data: unknown): void {
            loaded ??= (async () => {
                const global = globalThis as Record<string, unknown>;
                global.self = scope;
                try {
                    await import(this.url.href);
                } finally {
                    delete global.self;
                }
            })();
            void loaded.then(() => {
                scope.postMessage = (message) => this.onmessage?.({ data: message });
                scope.onmessage?.({ data });
            });
        }
        terminate(): void {}
    }
    (globalThis as Record<string, unknown>).Worker = InProcessWorker;
}
