// App 检查更新（docs/10-api.md 第 2.10 节）：替 App 看官方发布页上有没有新版本、把安装包流给它。
// 不算哈希：免费计划每次请求只有 10 毫秒 CPU。包的真伪由 App 核对（SHA-256 和签名证书）。
import { z } from 'zod';
import { AppError } from '../errors';
import type { JsonCache } from '../infra/json-cache';
import {
    type ReleaseManifest,
    ReleaseManifestSchema,
    type ReleaseUpstream,
    ReleaseUpstreamError,
} from '../infra/release-upstream';
import { candidateTags, type UpdateChannel } from './app-version';

const CACHE_TTL_SECONDS = 60 * 60;
/** 标签有了、发布页还没传完时看下一个版本，最多看几个 */
const MAX_CANDIDATES = 3;
/** 只认「从第 N 个字节到结尾」：断点续传只用得到它 */
const RESUME_RANGE = /^bytes=(\d+)-$/;

const CachedReleaseSchema = z.object({ release: ReleaseManifestSchema.nullable() });

export interface PackageDownload {
    status: 200 | 206;
    length: number;
    /** 只有 206 有 */
    contentRange: string | null;
    body: ReadableStream<Uint8Array>;
}

export class AppUpdateService {
    constructor(
        private readonly upstream: ReleaseUpstream,
        private readonly cache: JsonCache,
    ) {}

    /** 这个渠道里最高的版本，没有时是 null。是不是比手上的新由 App 比 */
    async latest(channel: UpdateChannel): Promise<ReleaseManifest | null> {
        const key = `app-update/channel/${channel}`;
        const cached = CachedReleaseSchema.safeParse(await this.cache.get(key));
        if (cached.success) return cached.data.release;
        const release = await reachable(() => this.findLatest(channel));
        await this.cache.put(key, { release }, CACHE_TTL_SECONDS);
        return release;
    }

    /** 打开一个版本的安装包。range 是 App 的 Range 请求头，不是续传的写法当没有 */
    async open(tag: string, range: string | undefined): Promise<PackageDownload> {
        const manifest = await reachable(() => this.manifest(tag));
        if (!manifest) throw new AppError(404, 'not_found', `没有 ${tag} 的安装包`);
        const resume = RESUME_RANGE.exec(range ?? '');
        const response = await reachable(() =>
            this.upstream.openPackage(tag, manifest.package.name, resume ? resume[0] : null),
        );
        return reachable(() => accept(response, manifest.package.size, resume ? Number(resume[1]) : null));
    }

    private async findLatest(channel: UpdateChannel): Promise<ReleaseManifest | null> {
        const candidates = candidateTags(await this.upstream.tags(), channel);
        for (const tag of candidates.slice(0, MAX_CANDIDATES)) {
            const manifest = await this.manifest(tag);
            if (manifest) return manifest;
        }
        return null;
    }

    private async manifest(tag: string): Promise<ReleaseManifest | null> {
        const key = `app-update/manifest/${tag}`;
        const cached = ReleaseManifestSchema.safeParse(await this.cache.get(key));
        if (cached.success) return cached.data;
        const manifest = await this.upstream.manifest(tag);
        if (manifest) await this.cache.put(key, manifest, CACHE_TTL_SECONDS);
        return manifest;
    }
}

/** 核对上游对安装包的回答，对得上才转发。size 是清单里的大小，start 是续传的起点（没要范围时是 null） */
async function accept(response: Response, size: number, start: number | null): Promise<PackageDownload> {
    const { status, headers, body } = response;
    if (status === 200 && body && lengthMatches(headers, size)) {
        return { status, length: size, contentRange: null, body: exactly(body, size) };
    }
    if (status === 206 && body && start !== null) {
        const contentRange = `bytes ${start}-${size - 1}/${size}`;
        const length = size - start;
        if (headers.get('content-range') === contentRange && lengthMatches(headers, length)) {
            return { status, length, contentRange, body: exactly(body, length) };
        }
    }
    await body?.cancel();
    if (status === 416 && start !== null) {
        throw new AppError(416, 'invalid_request', 'The requested range exceeds the file size', { size });
    }
    throw new ReleaseUpstreamError(`unexpected answer for the package: HTTP ${status}`);
}

/** 上游没带长度时放行，由 exactly 卡 */
const lengthMatches = (headers: Headers, expected: number): boolean =>
    Number(headers.get('content-length') ?? expected) === expected;

/** 多了、少了都让流出错。Workers 的 FixedLengthStream 在运行时里转发，不占 CPU 时间 */
function exactly(body: ReadableStream<Uint8Array>, length: number): ReadableStream<Uint8Array> {
    const { readable, writable } = new FixedLengthStream(length);
    // 出错会从 readable 传给正在下载的 App，这里不用再处理
    void body.pipeTo(writable).catch(() => undefined);
    return readable;
}

/** 上游的错误换成 502，原因留在日志里 */
async function reachable<T>(work: () => Promise<T>): Promise<T> {
    try {
        return await work();
    } catch (error) {
        if (!(error instanceof ReleaseUpstreamError)) throw error;
        console.warn('app update upstream failed', error.message, error.cause ? String(error.cause) : '');
        throw new AppError(502, 'app_update_unavailable', `取不到 App 的更新：${error.message}`);
    }
}
