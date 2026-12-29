// pub 的年龄门（scripts/deps/pub-age.mjs）。node --test scripts/
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { changedPackages, checkAges, publishedAt } from './pub-age.mjs';

/** @param {Record<string, string>} versions 包名 → 版本 */
const lockOf = (versions) =>
    `packages:\n${Object.entries(versions)
        .map(
            ([name, version]) =>
                `  ${name}:\n    dependency: transitive\n    description:\n      name: ${name}\n` +
                `      sha256: "x"\n      url: "https://pub.dev"\n    source: hosted\n    version: "${version}"\n`,
        )
        .join('')}sdks:\n  dart: ">=3.11.0 <4.0.0"\n`;

const REFERENCE = new Date('2026-12-08T18:27:00Z');

/** 假的 pub.dev：包名 → 各版本的发布时间 */
function fakePub(/** @type {Record<string, Record<string, string>>} */ table) {
    /** @type {string[]} */
    const asked = [];
    const fetchImpl = async (/** @type {string} */ url) => {
        asked.push(url);
        const name = decodeURIComponent(url.split('/').at(-1) ?? '');
        const versions = table[name];
        if (!versions) return new Response('{"error":{"code":"NotFound"}}', { status: 404 });
        return new Response(
            JSON.stringify({
                name,
                versions: Object.entries(versions).map(([version, published]) => ({ version, published })),
            }),
        );
    };
    return { asked, fetchImpl: /** @type {typeof fetch} */ (fetchImpl) };
}

test('只查新出现的包和换了版本的包，没变的不查', () => {
    const before = lockOf({ go_router: '18.1.0', http: '1.6.0', meta: '1.17.0' });
    const after = lockOf({ go_router: '18.2.0', http: '1.6.0', cupertino_ui: '1.1.8' });
    assert.deepEqual(
        changedPackages(before, after).map((item) => `${item.name}@${item.version}`),
        ['go_router@18.2.0', 'cupertino_ui@1.1.8'],
    );
});

test('基准里没有锁文件时全部要查', () => {
    assert.equal(changedPackages('', lockOf({ http: '1.6.0', meta: '1.17.0' })).length, 2);
});

test('发布时间：按版本取 pub.dev 的 published；没有这个版本、接口出错时是 null', async () => {
    const { asked, fetchImpl } = fakePub({ go_router: { '18.2.0': '2026-12-07T18:22:00Z' } });
    const item = { name: 'go_router', version: '18.2.0', url: 'https://pub.dev' };
    assert.deepEqual(await publishedAt(item, fetchImpl), new Date('2026-12-07T18:22:00Z'));
    assert.equal(asked[0], 'https://pub.dev/api/packages/go_router');
    assert.equal(await publishedAt({ ...item, version: '99.0.0' }, fetchImpl), null);
    assert.equal(await publishedAt({ ...item, name: 'missing' }, fetchImpl), null);
    const offline = async () => {
        throw new TypeError('fetch failed');
    };
    assert.equal(await publishedAt(item, offline), null);
});

test('不满 24 小时的挑出来，查不到的单列（跳过），满了的放过', async () => {
    const { fetchImpl } = fakePub({
        // 审查里的例子：提交前 24 小时零 5 分钟发布的算满；差一分钟不满
        go_router: { '18.2.0': '2026-12-07T18:22:00Z' },
        cupertino_ui: { '1.1.8': '2026-12-07T18:28:00Z' },
    });
    const packages = [
        { name: 'go_router', version: '18.2.0', url: 'https://pub.dev' },
        { name: 'cupertino_ui', version: '1.1.8', url: 'https://pub.dev' },
        { name: 'private_pkg', version: '1.0.0', url: 'https://pub.dev' },
    ];
    const { tooNew, unknown, ok } = await checkAges(packages, REFERENCE, fetchImpl);
    assert.deepEqual(
        tooNew.map((item) => item.name),
        ['cupertino_ui'],
    );
    assert.deepEqual(
        unknown.map((item) => item.name),
        ['private_pkg'],
    );
    assert.deepEqual(
        ok.map((item) => item.name),
        ['go_router'],
    );
});

test('别的 pub 仓库：按锁文件里的地址查', async () => {
    const { asked, fetchImpl } = fakePub({ internal: { '1.0.0': '2026-01-01T00:00:00Z' } });
    await publishedAt({ name: 'internal', version: '1.0.0', url: 'https://pub.example.com/' }, fetchImpl);
    assert.equal(asked[0], 'https://pub.example.com/api/packages/internal');
});
