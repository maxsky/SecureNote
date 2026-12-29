// 接口客户端，以及在它之上统一的错误处理（docs/14-web-client.md 第 5.4 节）。
//
// 客户端由接口契约生成。这里把三种失败归成一种 ApiError，调用方只需要按 code 分支：
// 服务端返回的统一错误格式、连不上服务器、以及不符合约定的响应。
import { createApiClient, isApiErrorBody } from '@securenote/api-contract';
import { trackedFetch } from './activity';

/** 客户端自己产生的错误码，与服务端的错误码放在同一个字段里。 */
export const CLIENT_ERROR = {
    /** 请求没有到达服务器，或者没有收到响应 */
    network: 'network_error',
    /** 收到了响应，但不是约定的格式 */
    unexpected: 'unexpected_response',
    /** 调用方自己取消了请求 */
    aborted: 'aborted',
    /** 私密笔记本：服务端给的密文解不开（损坏，或者被换过） */
    undecryptable: 'undecryptable',
    /** 请求被 Cloudflare Access 拦下了：实例前面加了 Access，它的验证过期了（docs/16-deployment.md 第 5.1 节） */
    accessRequired: 'access_required',
} as const;

/**
 * 每个请求都带上这个头：Access 的验证过期时，带着它的请求得到 401，而不是重定向到 Access 的登录页
 * （跨域的重定向在浏览器里只表现为连不上服务器，分不出原因）。
 */
const ACCESS_HINT_HEADER: [string, string] = ['X-Requested-With', 'XMLHttpRequest'];

/**
 * 这个失败的响应是不是 Access 给的：服务端自己的 401、403 一定是约定的错误格式，
 * 不是的话只能是前面那一层。万一 Access 仍然重定向，fetch 设了 redirect: 'manual'，拿到的是 opaqueredirect。
 */
function blockedByAccess(response: { status: number; type?: string }, body: unknown): boolean {
    if (response.type === 'opaqueredirect') return true;
    return (response.status === 401 || response.status === 403) && !isApiErrorBody(body);
}

const accessRequired = () => new ApiError(CLIENT_ERROR.accessRequired, 401, 'Cloudflare Access verification required');

export class ApiError extends Error {
    constructor(
        /** 服务端的错误码（docs/10-api.md 第 1.2 节），或 CLIENT_ERROR 里的值。可能出现客户端还不认识的新码 */
        readonly code: string,
        /** HTTP 状态码。没有收到响应时是 0 */
        readonly status: number,
        /** 服务端的调试信息，不直接显示给用户 */
        message: string,
        readonly details: Readonly<Record<string, unknown>> = {},
    ) {
        super(message);
        this.name = 'ApiError';
    }
}

export const isApiError = (error: unknown): error is ApiError => error instanceof ApiError;

/**
 * 输密码失败之后要不要清空输入框（D44）：密码不对、输错太多次被锁定时清空，方便重新输；
 * 断网、超时、服务器出错时留着，联网后直接再点一次。App 的 isWrongSecret（vault_texts.dart）一样。
 */
export const isWrongSecret = (error: unknown): boolean =>
    isApiError(error) && (error.code === 'invalid_credentials' || error.code === 'locked_out');

type ApiErrorObserver = (error: ApiError) => void;
let observer: ApiErrorObserver | null = null;

/**
 * 登记一个观察者：每个失败的接口调用在抛给调用方之前，先交给它看一眼。
 * 用来做与具体页面无关的统一处理（会话失效时回登录页、写保护时亮出提示），见 api-guard.ts。
 * 观察者不能改变结果，错误照常抛出。
 */
export function observeApiErrors(next: ApiErrorObserver | null): void {
    observer = next;
}

function fail(error: ApiError): never {
    try {
        observer?.(error);
    } catch {
        // 观察者自己出错不应该盖住真正的错误
    }
    throw error;
}

/**
 * 发送一段二进制数据（上传附件）。用 XMLHttpRequest 而不是 fetch：只有它能报告上传的进度。
 * 失败时和别的接口一样抛出 ApiError，也同样先交给观察者。
 */
export function sendBinary(
    method: 'PUT',
    path: string,
    body: Blob,
    options: { contentType?: string; onProgress?: (loaded: number) => void; signal?: AbortSignal } = {},
): Promise<void> {
    return new Promise<void>((resolve, reject) => {
        const settle = (error?: ApiError) => {
            options.signal?.removeEventListener('abort', onAbort);
            if (!error) return resolve();
            try {
                observer?.(error);
            } catch {
                // 观察者自己出错不应该盖住真正的错误
            }
            reject(error);
        };
        const xhr = new XMLHttpRequest();
        const onAbort = () => xhr.abort();
        xhr.open(method, path);
        xhr.setRequestHeader('Content-Type', options.contentType ?? 'application/octet-stream');
        xhr.setRequestHeader(...ACCESS_HINT_HEADER);
        xhr.upload.onprogress = (event) => options.onProgress?.(event.loaded);
        xhr.onload = () => {
            if (xhr.status >= 200 && xhr.status < 300) return settle();
            let parsed: unknown = null;
            try {
                parsed = JSON.parse(xhr.responseText);
            } catch {
                // 不是 JSON
            }
            if (isApiErrorBody(parsed)) {
                const { code, message, details } = parsed.error;
                return settle(new ApiError(code, xhr.status, message, details ?? {}));
            }
            if (blockedByAccess(xhr, parsed)) return settle(accessRequired());
            settle(new ApiError(CLIENT_ERROR.unexpected, xhr.status, `The server returned ${xhr.status}`));
        };
        xhr.onerror = () => settle(new ApiError(CLIENT_ERROR.network, 0, 'Could not reach the server'));
        xhr.ontimeout = xhr.onerror;
        xhr.onabort = () => settle(new ApiError(CLIENT_ERROR.aborted, 0, 'Cancelled'));
        if (options.signal?.aborted) return settle(new ApiError(CLIENT_ERROR.aborted, 0, 'Cancelled'));
        options.signal?.addEventListener('abort', onAbort);
        xhr.send(body);
    });
}

/** 攒够这么多字节就合成一个 Blob：浏览器把大的 Blob 放在磁盘上，下载几百 MB 时内存里只有这一小段 */
const DOWNLOAD_FLUSH_BYTES = 4 * 1024 * 1024;

/**
 * 下载一段二进制数据（私密附件的密文）。失败时和别的接口一样抛出 ApiError，也同样先交给观察者：
 * 服务端说私密笔记本没有解锁时，本机要跟着上锁。
 * 给了 onProgress 时边读边报告已经收到多少字节；total 取自响应头，没有时为 null。
 */
export async function fetchBinary(
    path: string,
    options: { onProgress?: (loaded: number, total: number | null) => void; signal?: AbortSignal } = {},
): Promise<Blob> {
    let response: Response;
    try {
        response = await fetch(path, {
            credentials: 'same-origin',
            redirect: 'manual',
            headers: [ACCESS_HINT_HEADER],
            signal: options.signal,
        });
    } catch {
        if (options.signal?.aborted) fail(new ApiError(CLIENT_ERROR.aborted, 0, 'Cancelled'));
        fail(new ApiError(CLIENT_ERROR.network, 0, 'Could not reach the server'));
    }
    if (!response.ok) {
        const parsed: unknown = await response.json().catch(() => null);
        if (isApiErrorBody(parsed)) {
            const { code, message, details } = parsed.error;
            fail(new ApiError(code, response.status, message, details ?? {}));
        }
        if (blockedByAccess(response, parsed)) fail(accessRequired());
        fail(new ApiError(CLIENT_ERROR.unexpected, response.status, `The server returned ${response.status}`));
    }
    try {
        if (!options.onProgress || !response.body) return await response.blob();
        const header = Number(response.headers.get('Content-Length'));
        const total = Number.isFinite(header) && header > 0 ? header : null;
        const reader = response.body.getReader();
        const parts: Blob[] = [];
        let pending: Uint8Array<ArrayBuffer>[] = [];
        let pendingBytes = 0;
        let loaded = 0;
        for (;;) {
            const { done, value } = await reader.read();
            if (done) break;
            pending.push(value as Uint8Array<ArrayBuffer>);
            pendingBytes += value.byteLength;
            loaded += value.byteLength;
            if (pendingBytes >= DOWNLOAD_FLUSH_BYTES) {
                parts.push(new Blob(pending));
                pending = [];
                pendingBytes = 0;
            }
            options.onProgress(loaded, total);
        }
        if (pending.length > 0) parts.push(new Blob(pending));
        return new Blob(parts, { type: 'application/octet-stream' });
    } catch {
        // 响应读到一半断了
        if (options.signal?.aborted) fail(new ApiError(CLIENT_ERROR.aborted, 0, 'Cancelled'));
        fail(new ApiError(CLIENT_ERROR.network, 0, 'Could not reach the server'));
    }
}

/**
 * 接口请求等服务端回应最多等这么久（M12，D44）。原来没有上限：服务端的一次请求卡住时，页面就一直等下去
 * （CI 上那次「新建之后编辑页一直不出来」很可能就是这样，[17] 第 9 节）。和 App 的接收超时一样是 30 秒。
 * 只管接口的 JSON 请求；下载附件（fetchBinary）、传文件和分片（sendBinary）的时间和文件大小有关，不限
 */
export const API_TIMEOUT_MS = 30_000;

/**
 * 发请求体的时间另算，按这么慢的上行估：fetch 报告不了请求体发完了没有，超时只能从发出请求算起。
 * 16 KiB/s 是很差的手机网络；最大的请求体是私密笔记的正文（富文本 512 KiB + 256 KiB，加密、base64 之后约 1 MiB），
 * 多给 64 秒
 */
export const SLOW_UPLOAD_BYTES_PER_SECOND = 16 * 1024;

/**
 * 服务端要做的事随数据量变长的接口用这个上限：附件上传的「完成」要在 R2 里合并全部分片，
 * 大文件分片多时可能超过 30 秒。超时之后重试的那次若赶上第一次还没合并完，会被当成没传完、整个作废
 */
export const LONG_API_TIMEOUT_MS = 5 * 60_000;

/**
 * 给发请求的函数加上超时：到时间还没有响应头就放弃，抛出 TypeError，和连不上服务器一样（unwrap 把它归成
 * network_error，调用方照断网处理，例如保存时原样重发同一个变更）。调用方自己的取消照旧是取消。
 * 有请求体时，按 SLOW_UPLOAD_BYTES_PER_SECOND 发完它要的时间加在 ms 上
 */
export function withTimeout(
    send: (request: Request) => Promise<Response>,
    ms: number = API_TIMEOUT_MS,
): (request: Request) => Promise<Response> {
    return async (input) => {
        // 请求体先读成字节（JSON，最大约 1 MiB），量出长度，再原样交给新的请求。不复制 Request、不转发它的流：
        // 带流的请求体在 Chromium 上要求 duplex，PATCH 的请求就这样发不出去
        const body = input.method === 'GET' || input.method === 'HEAD' ? null : await input.arrayBuffer();
        const budget = ms + Math.ceil(((body?.byteLength ?? 0) / SLOW_UPLOAD_BYTES_PER_SECOND) * 1000);
        const controller = new AbortController();
        const upstream = input.signal;
        const cancel = (): void => controller.abort(upstream.reason);
        if (upstream.aborted) cancel();
        else upstream.addEventListener('abort', cancel);
        let timedOut = false;
        const timer = setTimeout(() => {
            timedOut = true;
            controller.abort();
        }, budget);
        try {
            return await send(new Request(input, { body, signal: controller.signal }));
        } catch (error) {
            if (timedOut && !upstream.aborted) throw new TypeError('The request timed out', { cause: error });
            throw error;
        } finally {
            clearTimeout(timer);
            upstream.removeEventListener('abort', cancel);
        }
    };
}

/**
 * 最近一次收到服务端成功响应的时间（毫秒，0 是还没有）。网页会话按最后一次请求算闲置，
 * 断网时编辑页据此估计登录大约什么时候失效（notes/core/kept-unsaved.ts）
 */
let lastContact = 0;
export const lastServerContact = (): number => lastContact;

/** 带上给 Access 看的请求头，重定向不跟随（服务端的接口从不重定向） */
async function sendApiRequest(input: Request): Promise<Response> {
    const request = new Request(input, { redirect: 'manual' });
    request.headers.set(...ACCESS_HINT_HEADER);
    const response = await trackedFetch(request);
    if (response.ok) lastContact = Date.now();
    return response;
}

/**
 * 服务端要做很久的那几个接口单独传这个 fetch（openapi-fetch 每次调用可以换 fetch）：
 * `api.POST(path, { ..., fetch: patientFetch })`。上限 LONG_API_TIMEOUT_MS
 */
export const patientFetch = withTimeout(sendApiRequest, LONG_API_TIMEOUT_MS);

/** 页面与接口同源，路径里已经带 /api/v1 前缀。前台的请求进行期间顶部显示加载进度条（activity.ts） */
export const api = createApiClient({ fetch: withTimeout(sendApiRequest) });

interface ApiResult<T> {
    data?: T;
    error?: unknown;
    response: Response;
}

/**
 * 取出一次接口调用的结果：成功时返回响应体，失败时抛出 ApiError。
 * 没有响应体的成功响应（204）返回 undefined。
 */
export async function unwrap<T>(call: Promise<ApiResult<T>>): Promise<T> {
    let result: ApiResult<T>;
    try {
        result = await call;
    } catch (cause) {
        // fetch 在连不上服务器时抛出 TypeError；其它异常（例如响应体不是 JSON）说明响应不合约定
        if (cause instanceof TypeError) fail(new ApiError(CLIENT_ERROR.network, 0, 'Could not reach the server'));
        fail(new ApiError(CLIENT_ERROR.unexpected, 0, 'Could not parse the server response'));
    }
    const { data, error, response } = result;
    if (response.ok) return data as T;
    if (isApiErrorBody(error)) {
        fail(new ApiError(error.error.code, response.status, error.error.message, error.error.details ?? {}));
    }
    if (blockedByAccess(response, error)) fail(accessRequired());
    fail(new ApiError(CLIENT_ERROR.unexpected, response.status, `The server returned ${response.status}`));
}
