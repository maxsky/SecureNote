// 部署配置的叠加规则（scripts/deploy-config.mjs，docs/16-deployment.md 第 2.3 节）。node --test scripts/
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { test } from 'node:test';
import { loadDeployConfig, overlay, secretsIn, takeConfigArg } from './deploy-config.mjs';

const root = resolve(import.meta.dirname, '..');

const BASE = {
    name: 'securenote',
    d1_databases: [{ binding: 'DB', database_name: 'securenote', migrations_dir: 'apps/server/migrations' }],
    ratelimits: [
        { name: 'RL_AUTH', namespace_id: '1001', simple: { limit: 5, period: 60 } },
        { name: 'RL_SHARE', namespace_id: '1002', simple: { limit: 60, period: 60 } },
    ],
    triggers: { crons: ['*/10 * * * *'] },
    vars: { A: '1' },
    observability: { enabled: true, logs: { enabled: true, invocation_logs: false } },
    workers_dev: true,
};

test('普通的值覆盖，对象逐个键叠加，不改动传入的对象', () => {
    const before = structuredClone(BASE);
    const merged = overlay(BASE, {
        name: 'my-notes',
        workers_dev: false,
        vars: { B: '2' },
        observability: { logs: { enabled: false } },
    });
    assert.equal(merged.name, 'my-notes');
    assert.equal(merged.workers_dev, false);
    assert.deepEqual(merged.vars, { A: '1', B: '2' });
    assert.deepEqual(merged.observability, { enabled: true, logs: { enabled: false, invocation_logs: false } });
    assert.deepEqual(BASE, before);
});

test('绑定的列表按绑定名叠加：对上的只改写了的字段，对不上的追加', () => {
    const merged = overlay(BASE, {
        d1_databases: [{ binding: 'DB', database_name: 'my-notes' }],
        ratelimits: [
            { name: 'RL_SHARE', simple: { limit: 600 } },
            { name: 'RL_NEW', namespace_id: '1009' },
        ],
    });
    assert.deepEqual(merged.d1_databases, [
        { binding: 'DB', database_name: 'my-notes', migrations_dir: 'apps/server/migrations' },
    ]);
    assert.deepEqual(merged.ratelimits, [
        BASE.ratelimits[0],
        { name: 'RL_SHARE', namespace_id: '1002', simple: { limit: 600, period: 60 } },
        { name: 'RL_NEW', namespace_id: '1009' },
    ]);
});

test('原来没有的绑定列表直接加上；别的列表整个换掉；null 删掉这一项', () => {
    const merged = overlay(BASE, {
        send_email: [{ name: 'MAILER', destination_address: 'me@example.com' }],
        routes: [{ pattern: 'notes.example.com', custom_domain: true }],
        triggers: { crons: ['*/5 * * * *'] },
        observability: null,
        vars: { A: null },
    });
    assert.deepEqual(merged.send_email, [{ name: 'MAILER', destination_address: 'me@example.com' }]);
    assert.deepEqual(merged.routes, [{ pattern: 'notes.example.com', custom_domain: true }]);
    assert.deepEqual(merged.triggers, { crons: ['*/5 * * * *'] });
    assert.equal('observability' in merged, false);
    assert.deepEqual(merged.vars, {});
});

test('从参数里取出 --config，剩下的照原样传给 wrangler；没有时看 SECURENOTE_CONFIG', () => {
    assert.deepEqual(takeConfigArg(['--config', 'deploy/a.jsonc', '--dry-run'], {}), {
        path: 'deploy/a.jsonc',
        rest: ['--dry-run'],
    });
    assert.deepEqual(takeConfigArg(['--config=deploy/b.jsonc'], {}), { path: 'deploy/b.jsonc', rest: [] });
    assert.deepEqual(takeConfigArg(['-c', 'deploy/c.jsonc'], {}), { path: 'deploy/c.jsonc', rest: [] });
    assert.deepEqual(takeConfigArg([], { SECURENOTE_CONFIG: ' deploy/d.jsonc ' }), {
        path: 'deploy/d.jsonc',
        rest: [],
    });
    assert.deepEqual(
        takeConfigArg(['--config', 'deploy/e.jsonc'], { SECURENOTE_CONFIG: 'deploy/d.jsonc' }).path,
        'deploy/e.jsonc',
    );
    assert.deepEqual(takeConfigArg([], {}), { path: null, rest: [] });
    assert.throws(() => takeConfigArg(['--config'], {}), /needs a file path/);
});

test('机密写在 vars 里时认出来', () => {
    assert.deepEqual(secretsIn({ vars: { NOTIFY_TO: 'x', RESET_TOKEN: 'y', CF_API_TOKEN: 'z' } }), [
        'RESET_TOKEN',
        'CF_API_TOKEN',
    ]);
    assert.deepEqual(secretsIn({}), []);
});

test('读真实的文件：示例配置什么都不改；带注释的部署配置能读；写了机密的拒绝', async () => {
    // 示例里的项全都注释掉了，只剩一个空的 vars
    const example = await loadDeployConfig(root, 'deploy/example.jsonc');
    assert.deepEqual(example.overridden, ['vars']);
    assert.deepEqual(example.config, { ...example.base, vars: { ...(example.base.vars ?? {}) } });

    const dir = mkdtempSync(join(tmpdir(), 'securenote-deploy-config-'));
    try {
        const mine = join(dir, 'mine.jsonc');
        writeFileSync(
            mine,
            '// 我的部署配置\n{\n  "workers_dev": false, // 绑了自己的域名\n  "vars": { "NOTIFY_TO": "me@example.com", },\n}\n',
        );
        const loaded = await loadDeployConfig(root, mine);
        assert.equal(loaded.config.workers_dev, false);
        assert.equal(/** @type {Record<string, string>} */ (loaded.config.vars).NOTIFY_TO, 'me@example.com');
        assert.deepEqual(loaded.overridden, ['workers_dev', 'vars']);
        assert.equal(loaded.config.main, loaded.base.main);

        const leaky = join(dir, 'leaky.jsonc');
        writeFileSync(leaky, '{ "vars": { "INSTANCE_SECRET": "x" } }\n');
        await assert.rejects(loadDeployConfig(root, leaky), /INSTANCE_SECRET under vars/);
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});
