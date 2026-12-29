// 代取普通笔记里的外部图片（D50）：图床看到的是 Cloudflare 的地址，不是主人的 IP。
import { AppError } from '../errors';
import type { CachedImage, ImageCache } from '../infra/image-cache';
import type { JsonCache } from '../infra/json-cache';
import { ByteSource } from '../infra/byte-source';
import { imageTypeOf, SNIFF_BYTES } from './image-type';

export const EXTERNAL_IMAGE = {
    maxBytes: 20 * 1024 * 1024,
    maxRedirects: 5,
    /** 连上图床、拿到开头的几个字节为止，跳转也算在里面 */
    responseTimeoutMs: 10_000,
    /** 开始传之后，图床多久没有动静就断开。看的人收得慢不算 */
    stallTimeoutMs: 20_000,
    cacheSeconds: 7 * 24 * 60 * 60,
    failureCacheSeconds: 5 * 60,
} as const;

/** 一次搬多少。小了 JS 的来回太多：免费计划每个请求只有 10 毫秒 CPU */
const CHUNK_BYTES = 64 * 1024;

/** 只在内网、本机有意义的域名 */
const PRIVATE_SUFFIXES = ['.localhost', '.local', '.internal'];

/** 图床那边的问题：连不上、不是图片、太大…… */
class UpstreamError extends Error {}

/**
 * 能代取的地址，不合格是 null。只要 https 的域名：不收 IP、带账号的，也不收实例自己的域名（会绕回自己）。
 * @param ownHost 实例自己的主机名
 */
export function externalImageUrl(raw: string, ownHost: string): URL | null {
    if (!URL.canParse(raw)) return null;
    const url = new URL(raw);
    const host = url.hostname.replace(/\.$/, '');
    if (url.protocol !== 'https:' || url.username || url.password) return null;
    // URL 会把各种写法的 IPv4 都整理成四段数字；IPv6 带方括号
    if (host.startsWith('[') || /^[\d.]+$/.test(host) || !host.includes('.')) return null;
    if (PRIVATE_SUFFIXES.some((suffix) => host.endsWith(suffix)) || host === ownHost) return null;
    url.hash = '';
    return url;
}

export interface OpenedImage extends CachedImage {
    /** 写进缓存的那一份什么时候写完。响应不等它 */
    stored: Promise<void>;
}

export class ExternalImageService {
    /** @param stub 只给测试用（env.EXTERNAL_IMAGE_STUB）：本机的一个源，全部图片改向它要，原地址放在 ?url= 里 */
    constructor(
        private readonly outbound: typeof fetch,
        private readonly images: ImageCache,
        private readonly failures: JsonCache,
        private readonly stub?: string,
        private readonly random: () => number = Math.random,
        private readonly limits: { [K in keyof typeof EXTERNAL_IMAGE]: number } = EXTERNAL_IMAGE,
    ) {}

    async open(raw: string, ownHost: string): Promise<OpenedImage> {
        const url = externalImageUrl(raw, ownHost);
        if (!url) throw new AppError(400, 'invalid_request', 'Only https URLs with a public host name are allowed');
        const key = await cacheKey(url.href);
        const hit = await this.images.get(key);
        if (hit) return { ...hit, stored: Promise.resolve() };
        const failureKey = `external-image/${key}`;
        if ((await this.failures.get(failureKey)) !== undefined) throw unavailable();

        /** 只记域名：地址里可能带着令牌 */
        const failed = async (error: unknown) => {
            console.warn(
                'external image failed',
                url.hostname,
                error instanceof UpstreamError ? error.message : 'network',
            );
            await this.failures.put(failureKey, true, this.limits.failureCacheSeconds);
        };
        let image: CachedImage & { complete: Promise<boolean> };
        try {
            image = await this.fetchImage(url, ownHost, failed);
        } catch (error) {
            await failed(error);
            throw unavailable();
        }
        const [body, copy] = image.body.tee();
        // 过期时间错开一点，免得一篇笔记里的图同时过期
        const ttl = Math.round(this.limits.cacheSeconds * (1 - this.random() * 0.1));
        const store = async () => {
            await this.images.put(key, { type: image.type, body: copy }, ttl);
            // 断在半路的，缓存可能当成完整的收下了
            if (!(await image.complete)) await this.images.delete(key);
        };
        return { type: image.type, body, stored: store() };
    }

    /** @param onBroken 传到一半才出错（太大、断了）时调用：也要记下，免得每次都从头取一遍 */
    private async fetchImage(
        url: URL,
        ownHost: string,
        onBroken: (error: unknown) => Promise<void>,
    ): Promise<CachedImage & { complete: Promise<boolean> }> {
        const controller = new AbortController();
        const waiting = setTimeout(
            () => controller.abort(new UpstreamError('timed out')),
            this.limits.responseTimeoutMs,
        );
        try {
            const response = await this.follow(url, ownHost, controller.signal);
            const length = Number(response.headers.get('content-length') ?? 0);
            if (!response.ok || !response.body || length > this.limits.maxBytes) {
                await response.body?.cancel();
                throw new UpstreamError(response.ok ? 'empty or too large' : `HTTP ${response.status}`);
            }
            const source = new ByteSource(response.body, this.limits.stallTimeoutMs);
            const head = await source.read(SNIFF_BYTES);
            const type = head && imageTypeOf(head.subarray(0, SNIFF_BYTES), response.headers.get('content-type'));
            if (!type) {
                await source.cancel();
                throw new UpstreamError('not an image');
            }
            // 用运行时自带的流：tee 之后按慢的一边走。JS 的流按快的一边拉，差额全堆在内存里
            const { readable, writable } = new IdentityTransformStream();
            const complete = pump(source, head, writable.getWriter(), this.limits.maxBytes, onBroken);
            return { type, body: readable, complete };
        } finally {
            clearTimeout(waiting);
        }
    }

    /** 跳转自己跟：每一跳的地址都要重新核对 */
    private async follow(start: URL, ownHost: string, signal: AbortSignal): Promise<Response> {
        // 先取出来再调用：Workers 里的 fetch 不能带着别的 this 调用
        const outbound = this.outbound;
        let url = start;
        for (let hop = 0; hop <= this.limits.maxRedirects; hop += 1) {
            const response = await outbound(this.addressOf(url), {
                headers: { Accept: 'image/*', 'User-Agent': 'SecureNote' },
                redirect: 'manual',
                signal,
            });
            const location = response.headers.get('location');
            if (response.status < 300 || response.status >= 400 || !location) return response;
            await response.body?.cancel();
            const next = URL.canParse(location, url.href)
                ? externalImageUrl(new URL(location, url.href).href, ownHost)
                : null;
            if (!next) throw new UpstreamError('redirected to an address that is not allowed');
            url = next;
        }
        throw new UpstreamError('too many redirects');
    }

    private addressOf(url: URL): string {
        if (!this.stub) return url.href;
        const stub = new URL(this.stub);
        // 只收本机的：线上误配了也不会把地址交给别人
        if (stub.hostname !== '127.0.0.1' && stub.hostname !== 'localhost') {
            throw new UpstreamError('EXTERNAL_IMAGE_STUB is not a local origin');
        }
        return `${stub.origin}/?url=${encodeURIComponent(url.href)}`;
    }
}

const unavailable = () => new AppError(502, 'external_image_unavailable', 'The image could not be fetched');

async function cacheKey(url: string): Promise<string> {
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(url));
    return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

/**
 * 把图床的内容搬进输出的流，边搬边数。返回整张搬完了没有。
 * 图床那边出错、太大时调用 onBroken；看的人走了、写缓存的也不要了，只是停下。
 */
async function pump(
    source: ByteSource,
    head: Uint8Array,
    output: WritableStreamDefaultWriter<Uint8Array>,
    maxBytes: number,
    onBroken: (error: unknown) => Promise<void>,
): Promise<boolean> {
    let sent = 0;
    try {
        for (let chunk: Uint8Array | null = head; chunk; chunk = await source.read(CHUNK_BYTES)) {
            sent += chunk.byteLength;
            // 响应头里的长度可能没有，不能只看它
            if (sent > maxBytes) throw new UpstreamError('too large');
            try {
                await output.write(chunk);
            } catch {
                await source.cancel();
                return false;
            }
        }
    } catch (error) {
        await onBroken(error);
        await output.abort(error).catch(() => {});
        await source.cancel();
        return false;
    }
    return output.close().then(
        () => true,
        () => false,
    );
}
