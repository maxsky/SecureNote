// App 检查更新的测试用的假发布页：给出发布列表、清单和安装包，记下每个请求
import type { JsonCache } from '../src/infra/json-cache';

export const RELEASES = 'https://github.com/maxsky/SecureNote/releases';
export const APK = new Uint8Array(1000).map((_, i) => i % 251);

export const feedOf = (tags: readonly string[]): string =>
    `<?xml version="1.0" encoding="UTF-8"?>
<feed xmlns="http://www.w3.org/2005/Atom" xml:lang="en-US">
  <link type="text/html" rel="alternate" href="${RELEASES}"/>
  <link type="application/atom+xml" rel="self" href="${RELEASES}.atom"/>
${tags
    .map(
        (tag) => `  <entry>
    <id>tag:github.com,2008:Repository/1/${tag}</id>
    <link rel="alternate" type="text/html" href="${RELEASES}/tag/${tag}"/>
    <title>${tag}</title>
    <content type="html">&lt;a href=&quot;${RELEASES}/tag/v99.0.0&quot;&gt;v99.0.0&lt;/a&gt;</content>
  </entry>`,
    )
    .join('\n')}
</feed>`;

export const manifestOf = (tag: string, extra: Record<string, unknown> = {}, file: Record<string, unknown> = {}) => ({
    version: tag.slice(1),
    build: 4,
    tag,
    commit: '3fbcd3e6182ad293c9fc47467ad39db8b0b438a8',
    date: '2026-12-24',
    minSdk: 29,
    minAndroid: '10',
    certSha256: 'B9:E5',
    files: [
        { abi: 'x86_64', name: 'other', size: 1, sha256: 'x' },
        {
            abi: 'arm64-v8a',
            name: `securenote-${tag.slice(1)}-arm64-v8a.apk`,
            size: APK.length,
            sha256: 'a'.repeat(64),
            ...file,
        },
    ],
    ...extra,
});

export interface UpstreamRequest {
    url: string;
    headers: Headers;
    signal: AbortSignal | null;
}

export type Respond = (request: UpstreamRequest) => Response | Promise<Response>;

/**
 * 假的发布页。tags 是发布列表里的标签；manifests 里没有的标签，清单是 404。
 * overrides 按地址换掉回答，用来模拟各种出错。
 */
export function fakeReleases(
    tags: readonly string[],
    manifests: Readonly<Record<string, unknown>> = Object.fromEntries(tags.map((tag) => [tag, manifestOf(tag)])),
    overrides: Record<string, Respond> = {},
) {
    const requests: UpstreamRequest[] = [];
    const answers: Record<string, Respond> = {
        [`${RELEASES}.atom`]: () => new Response(feedOf(tags)),
        ...Object.fromEntries(
            Object.entries(manifests).map(([tag, body]) => [
                `${RELEASES}/download/${tag}/android.json`,
                () => Response.json(body),
            ]),
        ),
    };
    const outbound = (async (input: RequestInfo | URL, init?: RequestInit) => {
        const request = { url: String(input), headers: new Headers(init?.headers), signal: init?.signal ?? null };
        requests.push(request);
        const respond = overrides[request.url] ?? answers[request.url];
        return respond ? respond(request) : new Response('Not Found', { status: 404 });
    }) as typeof fetch;
    return { outbound, requests, overrides, urls: () => requests.map((request) => request.url) };
}

export const apkUrl = (tag: string): string => `${RELEASES}/download/${tag}/securenote-${tag.slice(1)}-arm64-v8a.apk`;
export const manifestUrl = (tag: string): string => `${RELEASES}/download/${tag}/android.json`;

/** 和 GitHub 一样支持 Range 的安装包 */
export const serveApk: Respond = ({ headers }) => {
    const range = headers.get('range');
    const start = range ? Number(/^bytes=(\d+)-$/.exec(range)![1]) : 0;
    if (range && start >= APK.length) {
        return new Response('', { status: 416, headers: { 'content-range': `bytes */${APK.length}` } });
    }
    const body = APK.slice(start);
    return new Response(body, {
        status: range ? 206 : 200,
        headers: {
            'content-length': String(body.length),
            ...(range ? { 'content-range': `bytes ${start}-${APK.length - 1}/${APK.length}` } : {}),
        },
    });
};

/** 放在内存里的缓存，不管过期 */
export class MemoryJsonCache implements JsonCache {
    readonly entries = new Map<string, unknown>();
    async get(key: string): Promise<unknown> {
        return this.entries.get(key);
    }
    async put(key: string, value: unknown): Promise<void> {
        this.entries.set(key, value);
    }
}
