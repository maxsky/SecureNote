// GitHub 的发布页：发布列表、清单（android.json）和安装包。匿名访问。
// 不用 api.github.com：它按 IP 限次，而 Worker 的出口 IP 是共用的。
import { z } from 'zod';

/** 仓库固定：安装包只有官方签名的能覆盖安装，fork 的实例也从官方取 */
const REPOSITORY = 'maxsky/SecureNote';
const DEFAULT_BASE = 'https://github.com';
const TIMEOUT_MS = 10_000;
/** 发布列表里带着各版的说明全文，十条的实际大小是几十到一两百 KB */
export const FEED_MAX_BYTES = 1024 * 1024;
export const MANIFEST_MAX_BYTES = 64 * 1024;
const PACKAGE_ABI = 'arm64-v8a';

const NotesSchema = z.object({ zh: z.array(z.string()), en: z.array(z.string()) });

const PackageSchema = z.object({
    name: z.string().regex(/^securenote-[0-9A-Za-z.-]+\.apk$/),
    size: z.int().positive(),
    sha256: z.string().regex(/^[0-9a-f]{64}$/),
});

/** 清单里用得到的部分。缓存里存的也是它 */
export const ReleaseManifestSchema = z.object({
    tag: z.string(),
    version: z.string().min(1),
    build: z.int().positive(),
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    minSdk: z.int().positive(),
    notes: NotesSchema.default({ zh: [], en: [] }),
    package: PackageSchema,
});
export type ReleaseManifest = z.infer<typeof ReleaseManifestSchema>;

/** android.json 的原样：别的架构的文件不核对 */
const AndroidJsonSchema = ReleaseManifestSchema.omit({ package: true }).extend({
    files: z.array(z.looseObject({ abi: z.string() })),
});

/** 上游连不上、回答不对，或者内容不合格 */
export class ReleaseUpstreamError extends Error {
    constructor(message: string, options?: ErrorOptions) {
        super(message, options);
        this.name = 'ReleaseUpstreamError';
    }
}

export class ReleaseUpstream {
    /**
     * @param base 上游的基址，只给测试用（env.APP_UPDATE_UPSTREAM）；没有时是 github.com
     */
    constructor(
        private readonly base: string | undefined,
        private readonly outbound: typeof fetch = fetch,
        private readonly timeoutMs = TIMEOUT_MS,
    ) {}

    /** 发布列表里的全部标签，照列表的先后，不管合不合格 */
    async tags(): Promise<string[]> {
        const feed = await this.readText('releases.atom', FEED_MAX_BYTES);
        if (feed === null) throw new ReleaseUpstreamError('releases.atom: HTTP 404');
        // 说明的正文是转义过的，里面的链接不会是 <link 开头，认不错
        return [...feed.matchAll(/<link\b[^>]*\bhref="[^"]*\/releases\/tag\/([^"/]+)"/g)].map((match) => match[1]!);
    }

    /** 一个标签的清单。没有这个文件时是 null */
    async manifest(tag: string): Promise<ReleaseManifest | null> {
        const what = `${tag}/android.json`;
        const text = await this.readText(`releases/download/${what}`, MANIFEST_MAX_BYTES);
        if (text === null) return null;
        try {
            const { files, ...rest } = AndroidJsonSchema.parse(JSON.parse(text));
            if (rest.tag !== tag) throw new Error(`the tag inside is ${rest.tag}`);
            return { ...rest, package: PackageSchema.parse(files.find((file) => file.abi === PACKAGE_ABI)) };
        } catch (error) {
            throw new ReleaseUpstreamError(`${what} is not valid`, { cause: error });
        }
    }

    /** 打开安装包，给出上游的原始回答，状态码由调用方判断。超时只管到连上为止 */
    openPackage(tag: string, name: string, range: string | null): Promise<Response> {
        return this.withTimeout((signal) =>
            this.send(`releases/download/${tag}/${name}`, signal, range === null ? {} : { Range: range }),
        );
    }

    /** 读一个小文本，404 是 null */
    private readText(path: string, maxBytes: number): Promise<string | null> {
        return this.withTimeout(async (signal) => {
            const response = await this.send(path, signal);
            if (response.ok) return readLimited(response, maxBytes, path);
            await response.body?.cancel();
            if (response.status === 404) return null;
            throw new ReleaseUpstreamError(`${path}: HTTP ${response.status}`);
        });
    }

    private send(path: string, signal: AbortSignal, headers: Record<string, string> = {}): Promise<Response> {
        // 先取出来再调用：Workers 里的 fetch 不能带着别的 this 调用
        const outbound = this.outbound;
        return outbound(`${upstreamOrigin(this.base)}/${REPOSITORY}/${path}`, {
            headers: { 'User-Agent': 'SecureNote', ...headers },
            // 安装包和清单都会转到 GitHub 的文件服务器
            redirect: 'follow',
            signal,
        });
    }

    private async withTimeout<T>(work: (signal: AbortSignal) => Promise<T>): Promise<T> {
        const controller = new AbortController();
        const timer = setTimeout(
            () => controller.abort(new ReleaseUpstreamError(`timed out after ${this.timeoutMs} ms`)),
            this.timeoutMs,
        );
        try {
            return await work(controller.signal);
        } catch (error) {
            if (error instanceof ReleaseUpstreamError) throw error;
            throw new ReleaseUpstreamError(`request failed: ${String(error)}`, { cause: error });
        } finally {
            clearTimeout(timer);
        }
    }
}

/** 核对基址：只能是一个源，要 https；http 只收本机的 */
function upstreamOrigin(base: string | undefined): string {
    if (!base) return DEFAULT_BASE;
    const url = URL.canParse(base) ? new URL(base) : null;
    const local = url?.hostname === 'localhost' || url?.hostname === '127.0.0.1';
    const allowed = url?.protocol === 'https:' || (url?.protocol === 'http:' && local);
    // 带了账号、路径或参数的，规范化之后就不只是源加一个斜杠
    if (!url || !allowed || url.href !== `${url.origin}/`) {
        throw new ReleaseUpstreamError('APP_UPDATE_UPSTREAM is not an allowed origin');
    }
    return url.origin;
}

/** 边读边数，超过上限就停。响应头里的长度可能没有，也可能是压缩后的，不能只看它 */
async function readLimited(response: Response, maxBytes: number, what: string): Promise<string> {
    if (!response.body) return '';
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let received = 0;
    let text = '';
    for (;;) {
        const { done, value } = await reader.read();
        if (done) return text + decoder.decode();
        received += value.byteLength;
        if (received > maxBytes) {
            await reader.cancel();
            throw new ReleaseUpstreamError(`${what} is larger than ${maxBytes} bytes`);
        }
        text += decoder.decode(value, { stream: true });
    }
}
