// 跨请求、跨 Worker 实例的短时缓存，放公开的小段 JSON（不放用户的数据）。
import type { Clock } from './clock';

export interface JsonCache {
    /** 没有或过期了是 undefined。取出来的内容由调用方核对形状 */
    get(key: string): Promise<unknown>;
    put(key: string, value: unknown, ttlSeconds: number): Promise<void>;
}

interface Entry {
    expires_at: number;
    value: unknown;
}

/** Cache API 的键要是网址。这个主机名不存在，从外面请求不到 */
const KEY_ORIGIN = 'https://json-cache.securenote.invalid/';

/** Cloudflare 的 Cache API：同一个机房里共用。它出错时当作没有缓存，不影响请求 */
export class EdgeJsonCache implements JsonCache {
    constructor(private readonly clock: Clock) {}

    async get(key: string): Promise<unknown> {
        try {
            const hit = await caches.default.match(KEY_ORIGIN + key);
            if (!hit) return undefined;
            const entry = (await hit.json()) as Entry;
            return entry.expires_at > this.clock.now() ? entry.value : undefined;
        } catch (error) {
            console.warn('json cache read failed', key, String(error));
            return undefined;
        }
    }

    async put(key: string, value: unknown, ttlSeconds: number): Promise<void> {
        const entry: Entry = { expires_at: this.clock.now() + ttlSeconds * 1000, value };
        try {
            await caches.default.put(
                KEY_ORIGIN + key,
                Response.json(entry, { headers: { 'Cache-Control': `max-age=${ttlSeconds}` } }),
            );
        } catch (error) {
            console.warn('json cache write failed', key, String(error));
        }
    }
}
