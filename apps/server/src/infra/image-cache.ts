// 代取回来的外部图片的缓存（docs/10-api.md 第 2.11 节）。Cloudflare 的 Cache API：同一个机房里共用，可能随时被清掉。
export interface CachedImage {
    type: string;
    body: ReadableStream<Uint8Array>;
}

export interface ImageCache {
    get(key: string): Promise<CachedImage | null>;
    /** 流中途出错时可能留下半张，由调用方删掉 */
    put(key: string, image: CachedImage, ttlSeconds: number): Promise<void>;
    delete(key: string): Promise<void>;
}

/** Cache API 的键要是网址。这个主机名不存在，从外面请求不到 */
const KEY_ORIGIN = 'https://image-cache.securenote.invalid/';

/** 出错时当作没有缓存，不影响请求 */
export class EdgeImageCache implements ImageCache {
    async get(key: string): Promise<CachedImage | null> {
        try {
            const hit = await caches.default.match(KEY_ORIGIN + key);
            const type = hit?.headers.get('content-type');
            return hit?.body && type ? { type, body: hit.body as ReadableStream<Uint8Array> } : null;
        } catch (error) {
            console.warn('image cache read failed', String(error));
            return null;
        }
    }

    async put(key: string, image: CachedImage, ttlSeconds: number): Promise<void> {
        try {
            await caches.default.put(
                KEY_ORIGIN + key,
                new Response(image.body, {
                    headers: { 'Content-Type': image.type, 'Cache-Control': `max-age=${ttlSeconds}` },
                }),
            );
        } catch (error) {
            console.warn('image cache write failed', String(error));
        }
    }

    async delete(key: string): Promise<void> {
        try {
            await caches.default.delete(KEY_ORIGIN + key);
        } catch (error) {
            console.warn('image cache delete failed', String(error));
        }
    }
}
