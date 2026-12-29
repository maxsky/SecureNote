// App 检查更新：从发布页挑版本、取清单、转发安装包；只认 App 的会话；上游失败 502，不缓存
import { beforeEach, describe, expect, it } from 'vitest';
import { FEED_MAX_BYTES, MANIFEST_MAX_BYTES } from '../src/infra/release-upstream';
import { EdgeJsonCache } from '../src/infra/json-cache';
import { ReleaseUpstream } from '../src/infra/release-upstream';
import { candidateTags, compareTags } from '../src/services/app-version';
import {
    APK,
    apkUrl,
    fakeReleases,
    manifestOf,
    manifestUrl,
    MemoryJsonCache,
    RELEASES,
    type Respond,
    serveApk,
} from './app-update-helpers';
import { createClaimedApp, FakeClock, resetDatabase } from './helpers';
import { get } from './notes-helpers';
import { appSession, call, code, json } from './otp-helpers';

type Upstream = ReturnType<typeof fakeReleases>;
const CHECK = '/api/v1/app-update?channel=';
const TAG = 'v1.1.0-beta.10';
const DOWNLOAD = `/api/v1/app-update/${TAG}/apk`;

beforeEach(resetDatabase);

async function start(upstream: Upstream, env: { APP_UPDATE_UPSTREAM?: string } = {}) {
    const cache = new MemoryJsonCache();
    const t = await createClaimedApp(env, { outbound: upstream.outbound, cache });
    const token = await appSession(t);
    return {
        t,
        cache,
        check: (channel: string) => call(t, token, 'GET', CHECK + channel),
        download: (range?: string, path = DOWNLOAD) =>
            t.request(path, { headers: { authorization: `Bearer ${token}`, ...(range ? { range } : {}) } }),
    };
}

const tagOf = async (res: Response) => (await json<{ release: { tag: string } | null }>(res)).release?.tag ?? null;

async function expectUnavailable(res: Response, note?: string) {
    expect(res.status, note).toBe(502);
    expect(await code(res), note).toBe('app_update_unavailable');
}

describe('版本的先后', () => {
    it('beta.2 < beta.10 < rc < 正式版，数字按数值比', () => {
        const sorted = [
            'v1.1.0-beta.2',
            'v1.1.0-beta.10',
            'v1.1.0-rc.1',
            'v1.1.0',
            'v1.2.0-beta.1',
            'v1.10.0',
            'v2.0.0',
            'v10000000000000000000000.0.0',
            'v10000000000000000000001.0.0',
        ];
        expect([...sorted].reverse().sort(compareTags)).toEqual(sorted);
        expect(compareTags('v1.0.0', 'v1.0.0')).toBe(0);
    });

    it('不合格的标签不要，重复的只留一个，stable 去掉带后缀的', () => {
        const tags = [
            'v1.0.0',
            'v1.1.0-beta.1',
            'v1.0.0',
            '1.2.0',
            'v1.2',
            'v1.2.0-alpha.1',
            'v1.2.0-beta',
            'v1.2.0+1',
            'site-v9.0.0',
            'v1.2.0\n',
        ];
        expect(candidateTags(tags, 'beta')).toEqual(['v1.1.0-beta.1', 'v1.0.0']);
        expect(candidateTags(tags, 'stable')).toEqual(['v1.0.0']);
    });
});

describe('会话', () => {
    it('没有会话 401，网页的会话 403，都不向外发请求', async () => {
        const upstream = fakeReleases([TAG]);
        const { t } = await start(upstream);
        for (const path of [`${CHECK}beta`, DOWNLOAD]) {
            expect((await t.request(path)).status, path).toBe(401);
            const web = await get(t, path);
            expect(web.status, path).toBe(403);
            expect(await code(web)).toBe('app_only');
        }
        expect(upstream.requests).toEqual([]);
    });
});

describe('GET /app-update', () => {
    it('给出渠道里最高的版本；没有说明时是两个空数组', async () => {
        const upstream = fakeReleases(['v1.1.0-beta.2', TAG, 'v1.0.0']);
        const { check } = await start(upstream);
        const res = await check('beta');
        expect(res.status).toBe(200);
        expect(await json(res)).toEqual({
            release: {
                tag: TAG,
                version: '1.1.0-beta.10',
                build: 4,
                date: '2026-12-24',
                min_sdk: 29,
                size: APK.length,
                sha256: 'a'.repeat(64),
                notes: { zh: [], en: [] },
            },
        });
        expect(await tagOf(await check('stable'))).toBe('v1.0.0');
    });

    it('带上清单里的更新说明', async () => {
        const notes = { zh: ['修了一处'], en: ['Fixed one thing'] };
        const { check } = await start(fakeReleases([TAG], { [TAG]: manifestOf(TAG, { notes }) }));
        expect(await json(await check('beta'))).toMatchObject({ release: { notes } });
    });

    it('清单 404 时看下一个，最多试 3 个', async () => {
        const tags = ['v1.4.0', 'v1.3.0', 'v1.2.0', 'v1.1.0'];
        const second = await start(fakeReleases(tags, { 'v1.3.0': manifestOf('v1.3.0') }));
        expect(await tagOf(await second.check('stable'))).toBe('v1.3.0');

        await resetDatabase();
        const upstream = fakeReleases(tags, { 'v1.1.0': manifestOf('v1.1.0') });
        const none = await start(upstream);
        expect(await json(await none.check('stable'))).toEqual({ release: null });
        expect(upstream.urls()).toEqual([`${RELEASES}.atom`, ...tags.slice(0, 3).map(manifestUrl)]);
    });

    it('一个发布都没有，或者这个渠道里没有：null', async () => {
        const { check } = await start(fakeReleases([TAG]));
        expect(await json(await check('stable'))).toEqual({ release: null });
        await resetDatabase();
        expect(await json(await (await start(fakeReleases([]))).check('beta'))).toEqual({ release: null });
    });

    it('渠道不对 400', async () => {
        const upstream = fakeReleases([TAG]);
        const { check } = await start(upstream);
        for (const channel of ['', 'nightly']) expect((await check(channel)).status).toBe(400);
        expect(upstream.requests).toEqual([]);
    });

    it('清单坏了、过大、对不上：502', async () => {
        const large = JSON.stringify(manifestOf(TAG, { padding: 'x'.repeat(MANIFEST_MAX_BYTES) }));
        const cases: Record<string, Respond> = {
            不是JSON: () => new Response('<html>'),
            缺字段: () => Response.json({ tag: TAG }),
            标签不一致: () => Response.json(manifestOf('v1.0.0')),
            没有arm64: () => Response.json(manifestOf(TAG, { files: [] })),
            文件名不合格: () => Response.json(manifestOf(TAG, {}, { name: '../../other.apk' })),
            文件名带斜杠: () => Response.json(manifestOf(TAG, {}, { name: 'securenote-1/2.apk' })),
            哈希不合格: () => Response.json(manifestOf(TAG, {}, { sha256: 'abc' })),
            大小不合格: () => Response.json(manifestOf(TAG, {}, { size: 0 })),
            过大: () => new Response(large, { headers: { 'content-length': String(large.length) } }),
            过大且没带长度: () => new Response(new Blob([large]).stream()),
            出错: () => new Response('', { status: 500 }),
        };
        for (const [name, respond] of Object.entries(cases)) {
            await resetDatabase();
            const { check, download, cache } = await start(
                fakeReleases([TAG, 'v1.0.0'], undefined, { [manifestUrl(TAG)]: respond }),
            );
            await expectUnavailable(await check('beta'), name);
            await expectUnavailable(await download(), name);
            expect(cache.entries.size, name).toBe(0);
        }
    });

    it('发布列表取不到（包括 404）、过大：502，不缓存，恢复后马上能用', async () => {
        const feed = `${RELEASES}.atom`;
        const cases: Respond[] = [
            () => new Response('Not Found', { status: 404 }),
            () => new Response('', { status: 503 }),
            () => Promise.reject(new TypeError('network down')),
            () => new Response('x'.repeat(FEED_MAX_BYTES + 1)),
        ];
        for (const respond of cases) {
            await resetDatabase();
            const upstream = fakeReleases([TAG], undefined, { [feed]: respond });
            const { check } = await start(upstream);
            await expectUnavailable(await check('beta'));
            delete upstream.overrides[feed];
            expect(await tagOf(await check('beta'))).toBe(TAG);
        }
    });

    it('缓存命中时不再问上游，两个渠道分开', async () => {
        const upstream = fakeReleases([TAG, 'v1.0.0']);
        const { check } = await start(upstream);
        const first = await json(await check('beta'));
        const asked = upstream.requests.length;
        expect(await json(await check('beta'))).toEqual(first);
        expect(upstream.requests.length).toBe(asked);
        expect(await tagOf(await check('stable'))).toBe('v1.0.0');
        expect(upstream.requests.length).toBeGreaterThan(asked);
    });
});

describe('GET /app-update/{tag}/apk', () => {
    const upstreamWith = (respond: Respond) => fakeReleases([TAG], undefined, { [apkUrl(TAG)]: respond });

    it('整包 200，原样流出，带齐响应头', async () => {
        const { download } = await start(upstreamWith(serveApk));
        const res = await download();
        expect(res.status).toBe(200);
        expect(res.headers.get('content-type')).toBe('application/vnd.android.package-archive');
        expect(res.headers.get('content-length')).toBe(String(APK.length));
        expect(res.headers.get('accept-ranges')).toBe('bytes');
        expect(res.headers.get('cache-control')).toBe('no-store');
        expect(res.headers.get('content-range')).toBeNull();
        expect(new Uint8Array(await res.arrayBuffer())).toEqual(APK);
    });

    it('Range: bytes=N- 交给上游，206 带 Content-Range', async () => {
        const upstream = upstreamWith(serveApk);
        const { download } = await start(upstream);
        const res = await download('bytes=400-');
        expect(upstream.requests.at(-1)!.headers.get('range')).toBe('bytes=400-');
        expect(res.status).toBe(206);
        expect(res.headers.get('content-range')).toBe('bytes 400-999/1000');
        expect(res.headers.get('content-length')).toBe('600');
        expect(new Uint8Array(await res.arrayBuffer())).toEqual(APK.slice(400));
    });

    it('别的 Range 写法当没有', async () => {
        const upstream = upstreamWith(serveApk);
        const { download } = await start(upstream);
        for (const range of ['bytes=0-99', 'bytes=-100', 'bytes=1-,5-', 'items=1-']) {
            const res = await download(range);
            expect(res.status, range).toBe(200);
            expect((await res.arrayBuffer()).byteLength).toBe(APK.length);
            expect(upstream.requests.at(-1)!.headers.has('range'), range).toBe(false);
        }
    });

    it('上游不理会 Range 回 200：也回 200，从头给', async () => {
        const { download } = await start(
            upstreamWith(() => new Response(APK, { headers: { 'content-length': String(APK.length) } })),
        );
        const res = await download('bytes=400-');
        expect(res.status).toBe(200);
        expect((await res.arrayBuffer()).byteLength).toBe(APK.length);
    });

    it('范围超出文件：416', async () => {
        const { download } = await start(upstreamWith(serveApk));
        const res = await download('bytes=1000-');
        expect(res.status).toBe(416);
        expect(await code(res)).toBe('invalid_request');
    });

    it('上游的别的回答：502', async () => {
        const partial = (range: string): Respond => {
            return () => new Response(APK.slice(400), { status: 206, headers: { 'content-range': range } });
        };
        const cases: Record<string, [Respond, string?]> = {
            文件没了: [() => new Response('', { status: 404 })],
            出错: [() => new Response('', { status: 500 }), 'bytes=400-'],
            连不上: [() => Promise.reject(new TypeError('network down'))],
            长度和清单不一致: [() => new Response('short', { headers: { 'content-length': '5' } })],
            没要范围却给了206: [partial('bytes 400-999/1000')],
            没要范围却给了416: [() => new Response('', { status: 416 })],
            范围的起点不对: [partial('bytes 0-599/1000'), 'bytes=400-'],
            总大小不对: [partial('bytes 400-999/2000'), 'bytes=400-'],
            没有ContentRange: [() => new Response(APK, { status: 206 }), 'bytes=400-'],
        };
        for (const [name, [respond, range]] of Object.entries(cases)) {
            await resetDatabase();
            const { download } = await start(upstreamWith(respond));
            await expectUnavailable(await download(range), name);
        }
    });

    it('标签不合格 400，不向外发请求', async () => {
        const upstream = upstreamWith(serveApk);
        const { download } = await start(upstream);
        for (const tag of ['1.1.0', 'latest', 'v1.1.0-alpha.1', 'v1.1.0%2F..', 'v1.1.0%0A']) {
            expect((await download(undefined, `/api/v1/app-update/${tag}/apk`)).status, tag).toBe(400);
        }
        expect(upstream.requests).toEqual([]);
    });

    it('没有这个版本的清单：404 not_found', async () => {
        const { download } = await start(fakeReleases([]));
        const res = await download();
        expect(res.status).toBe(404);
        expect(await code(res)).toBe('not_found');
    });

    it('清单用检查更新时缓存的那份', async () => {
        const upstream = upstreamWith(serveApk);
        const { check, download } = await start(upstream);
        await check('beta');
        await (await download()).arrayBuffer();
        await (await download()).arrayBuffer();
        expect(upstream.urls().filter((url) => url === manifestUrl(TAG))).toHaveLength(1);
    });
});

describe('上游', () => {
    const seen = async (base: string | undefined) => {
        await resetDatabase();
        const upstream = fakeReleases([]);
        const { check } = await start(upstream, { APP_UPDATE_UPSTREAM: base });
        const res = await check('beta');
        expect(await code(res)).toBe('app_update_unavailable');
        return upstream.urls();
    };

    it('基址只收 https，http 只收本机；不合格的不发请求', async () => {
        const path = '/maxsky/SecureNote/releases.atom';
        expect(await seen('https://mirror.example.com')).toEqual([`https://mirror.example.com${path}`]);
        expect(await seen('http://127.0.0.1:9000/')).toEqual([`http://127.0.0.1:9000${path}`]);
        expect(await seen('http://localhost:9000')).toEqual([`http://localhost:9000${path}`]);
        for (const bad of [
            'http://github.com',
            'http://localhost.example.com',
            'http://127.0.0.1@example.com',
            'https://user:pass@github.com',
            'https://github.com/other',
            'https://github.com/?x=',
            'ftp://localhost',
            'github.com',
        ]) {
            expect(await seen(bad), bad).toEqual([]);
        }
    });

    it('没配、配成空串时是 github.com', async () => {
        for (const base of [undefined, '']) {
            await resetDatabase();
            const upstream = fakeReleases([TAG]);
            expect(await tagOf(await (await start(upstream, { APP_UPDATE_UPSTREAM: base })).check('beta'))).toBe(TAG);
            expect(upstream.urls()[0]).toBe(`${RELEASES}.atom`);
        }
    });

    it('迟迟连不上就放弃；连上之后不再计时', async () => {
        const stuck = fakeReleases(
            [],
            {},
            {
                [`${RELEASES}.atom`]: ({ signal }) =>
                    new Promise((_, reject) => signal!.addEventListener('abort', () => reject(signal!.reason))),
            },
        );
        await expect(new ReleaseUpstream(undefined, stuck.outbound, 20).tags()).rejects.toThrow('timed out');

        const upstream = fakeReleases([], {}, { [apkUrl(TAG)]: serveApk });
        const opened = await new ReleaseUpstream(undefined, upstream.outbound, 20).openPackage(
            TAG,
            'securenote-1.1.0-beta.10-arm64-v8a.apk',
            null,
        );
        await new Promise((resolve) => setTimeout(resolve, 40));
        expect(upstream.requests[0]!.signal!.aborted).toBe(false);
        expect((await opened.arrayBuffer()).byteLength).toBe(APK.length);
    });
});

describe('EdgeJsonCache', () => {
    it('存进去的取得出来，过期后没有；没存过的没有', async () => {
        const clock = new FakeClock();
        const cache = new EdgeJsonCache(clock);
        const key = `test/${crypto.randomUUID()}`;
        expect(await cache.get(key)).toBeUndefined();
        await cache.put(key, { release: null }, 3600);
        expect(await cache.get(key)).toEqual({ release: null });
        clock.advance(3_599_000);
        expect(await cache.get(key)).toEqual({ release: null });
        clock.advance(1000);
        expect(await cache.get(key)).toBeUndefined();
    });
});
