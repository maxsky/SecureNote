// 部署时的构建号（scripts/build-id.mjs）。node --test scripts/
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { test } from 'node:test';
import { currentBuild, defineArgs, normalizeBuild } from './build-id.mjs';

test('构建号是 7 位小写的提交号；不像提交号的不要', () => {
    assert.equal(normalizeBuild('DB98F03A1B2C3D4E5F60718293A4B5C6D7E8F901\n'), 'db98f03');
    assert.equal(normalizeBuild('db98f03'), 'db98f03');
    for (const bad of [undefined, null, '', 'db98f0', 'main', 'db98f03; rm -rf /', '"db98f03"']) {
        assert.equal(normalizeBuild(bad), null, String(bad));
    }
});

test('先问 git；不在仓库里时用 Workers Builds 的提交号，都没有时是 null', () => {
    const root = resolve(import.meta.dirname, '..');
    assert.match(currentBuild(root, {}) ?? '', /^[0-9a-f]{7}$/);
    const outside = mkdtempSync(join(tmpdir(), 'sn-build-'));
    try {
        assert.equal(currentBuild(outside, { WORKERS_CI_COMMIT_SHA: 'ABCDEF0123456789' }), 'abcdef0');
        assert.equal(currentBuild(outside, {}), null);
    } finally {
        rmSync(outside, { recursive: true, force: true });
    }
});

test('交给 wrangler 的参数：有构建号时注入成字符串，没有时不带', () => {
    assert.deepEqual(defineArgs('db98f03'), [`--define __SERVER_BUILD__:'"db98f03"'`]);
    assert.deepEqual(defineArgs(null), []);
});
