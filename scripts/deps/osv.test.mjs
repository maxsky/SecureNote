// 用 OSV 查漏洞公告（scripts/deps/osv.mjs）。node --test scripts/
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { findAdvisories, withoutIgnored } from './osv.mjs';

const PACKAGES = [
    { name: '_fe_analyzer_shared', version: '93.0.0' },
    { name: 'http', version: '1.6.0' },
];

test('按顺序对上 OSV 的结果，只留下有公告的', async () => {
    /** @type {any} */
    let sent;
    const fakeFetch = async (/** @type {string} */ _url, /** @type {RequestInit} */ init) => {
        sent = JSON.parse(String(init.body));
        return new Response(JSON.stringify({ results: [{}, { vulns: [{ id: 'GHSA-xxxx' }] }] }));
    };
    const found = await findAdvisories('Pub', PACKAGES, /** @type {typeof fetch} */ (fakeFetch));
    assert.deepEqual(sent.queries[1], { package: { name: 'http', ecosystem: 'Pub' }, version: '1.6.0' });
    assert.deepEqual(found, [{ name: 'http', version: '1.6.0', ids: ['GHSA-xxxx'] }]);
});

test('生态照传进来的写：Rust 包是 crates.io', async () => {
    /** @type {any} */
    let sent;
    const fakeFetch = async (/** @type {string} */ _url, /** @type {RequestInit} */ init) => {
        sent = JSON.parse(String(init.body));
        return new Response(JSON.stringify({ results: [{}] }));
    };
    await findAdvisories('crates.io', [{ name: 'rxing', version: '0.9.4' }], /** @type {typeof fetch} */ (fakeFetch));
    assert.deepEqual(sent.queries[0].package, { name: 'rxing', ecosystem: 'crates.io' });
});

test('OSV 出错时报错，不当成没有公告', async () => {
    const fakeFetch = async () => new Response('busy', { status: 503 });
    await assert.rejects(findAdvisories('Pub', PACKAGES, fakeFetch), /HTTP 503/);
});

test('结果条数对不上时报错', async () => {
    const fakeFetch = async () => new Response(JSON.stringify({ results: [{}] }));
    await assert.rejects(findAdvisories('Pub', PACKAGES, fakeFetch), /different number/);
});

test('忽略清单按编号和别名比：别名对上的也算忽略，别的照常报', async () => {
    /** @type {string[]} */
    const asked = [];
    const fakeFetch = async (/** @type {string} */ url) => {
        asked.push(url);
        const id = decodeURIComponent(url.split('/').at(-1) ?? '');
        const aliases = id === 'GHSA-aaaa' ? ['RUSTSEC-2026-0001'] : [];
        return new Response(JSON.stringify({ id, aliases }));
    };
    const findings = [
        { name: 'chrono', version: '0.4.45', ids: ['RUSTSEC-2026-0543'] },
        { name: 'png', version: '0.18.0', ids: ['GHSA-aaaa', 'GHSA-bbbb'] },
    ];
    const left = await withoutIgnored(
        findings,
        ['RUSTSEC-2026-0543', 'RUSTSEC-2026-0001'],
        /** @type {typeof fetch} */ (fakeFetch),
    );
    assert.deepEqual(left, [{ name: 'png', version: '0.18.0', ids: ['GHSA-bbbb'] }]);
    // 编号直接对上的不用再查别名
    assert.equal(
        asked.some((url) => url.endsWith('RUSTSEC-2026-0543')),
        false,
    );
});

test('忽略清单是空的时候不查别名', async () => {
    const findings = [{ name: 'png', version: '0.18.0', ids: ['GHSA-aaaa'] }];
    const fakeFetch = async () => {
        throw new Error('should not be called');
    };
    assert.deepEqual(await withoutIgnored(findings, [], fakeFetch), findings);
});
