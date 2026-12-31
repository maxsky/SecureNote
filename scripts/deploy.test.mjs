// 部署脚本（scripts/deploy.mjs）：几条部署路径各自按什么顺序跑哪些命令、交给 wrangler deploy 的参数。node --test scripts/
//
// 脚本拷到临时目录里跑，PATH 最前面放一个假的 yarn：它按给定的账号状态答复，并记下收到的参数，不碰真的 Cloudflare。
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join, resolve } from 'node:path';
import { test } from 'node:test';

const root = resolve(import.meta.dirname, '..');
const COMMIT = 'abcdef0123456789';

/** 假的 yarn。账号的状态在 state.json：database、bucket 是区域，null 是还没有 */
const FAKE_YARN = `#!/usr/bin/env node
const { appendFileSync, readFileSync, writeFileSync } = require('node:fs');
const { join } = require('node:path');
const dir = join(__dirname, '..');
const args = process.argv.slice(2);
appendFileSync(join(dir, 'calls.jsonl'), JSON.stringify(args) + '\\n');
const state = JSON.parse(readFileSync(join(dir, 'state.json'), 'utf8'));
const save = (patch) => writeFileSync(join(dir, 'state.json'), JSON.stringify({ ...state, ...patch }));
const print = (value) => console.log(JSON.stringify(value));
const fail = (message) => { console.error(message); process.exit(1); };
const at = (name) => args[args.indexOf(name) + 1].toUpperCase();
const command = args[0] === 'wrangler' ? args.slice(1).join(' ') : args.join(' ');
const is = (prefix) => command.startsWith(prefix);
if (is('d1 migrations apply')) { if (!state.database) fail("Couldn't find a D1 DB with the name or binding 'DB'"); }
else if (is('d1 time-travel')) { if (!state.database) fail('not found'); }
else if (is('d1 create')) save({ database: at('--location') });
else if (is('d1 info')) { if (!state.database) fail('not found'); print({ uuid: 'id-1', running_in_region: state.database }); }
else if (is('r2 bucket create')) save({ bucket: state.bucketLandsIn ?? at('--location') });
else if (is('r2 bucket info')) { if (!state.bucket) fail('code: 10006'); print({ location: state.bucket }); }
else if (is('deployments status')) fail('code: 10007');
else if (is('deploy')) save({ database: state.database ?? 'WNAM' });
`;

/** 跑一次部署，返回 yarn 收到的命令（已经过 shell 拆分）和交给 wrangler deploy 的 --define */
function runDeploy({ state, args = [], env = {}, config }) {
    const dir = mkdtempSync(join(tmpdir(), 'sn-deploy-'));
    try {
        cpSync(join(root, 'scripts'), join(dir, 'scripts'), { recursive: true });
        cpSync(join(root, 'wrangler.jsonc'), join(dir, 'wrangler.jsonc'));
        symlinkSync(join(root, 'node_modules'), join(dir, 'node_modules'));
        mkdirSync(join(dir, 'bin'));
        writeFileSync(join(dir, 'bin/yarn'), FAKE_YARN);
        chmodSync(join(dir, 'bin/yarn'), 0o755);
        writeFileSync(join(dir, 'state.json'), JSON.stringify({ database: null, bucket: null, ...state }));
        writeFileSync(join(dir, 'calls.jsonl'), '');
        if (config) writeFileSync(join(dir, 'mine.json'), JSON.stringify(config));
        const clean = Object.fromEntries(
            Object.entries(process.env).filter(([name]) => !/^(SECURENOTE_|WORKERS_CI|CLOUDFLARE_)/.test(name)),
        );
        const result = spawnSync(
            process.execPath,
            [join(dir, 'scripts/deploy.mjs'), ...(config ? ['--config', 'mine.json'] : []), ...args],
            {
                encoding: 'utf8',
                env: {
                    ...clean,
                    PATH: [join(dir, 'bin'), process.env.PATH].join(delimiter),
                    WORKERS_CI_COMMIT_SHA: COMMIT,
                    ...env,
                },
            },
        );
        const calls = readFileSync(join(dir, 'calls.jsonl'), 'utf8')
            .split('\n')
            .filter(Boolean)
            .map((line) => JSON.parse(line));
        const deployCall = calls.find((call) => call[0] === 'wrangler' && call[1] === 'deploy') ?? [];
        return {
            ok: result.status === 0,
            output: `${result.stdout}${result.stderr}`,
            /** 关心先后的几步 */
            steps: calls
                .map((call) => call.slice(1, 4).join(' '))
                .flatMap(
                    (call) => call.match(/^(d1 create|d1 migrations apply|r2 bucket create|deploy)(?= |$)/)?.[1] ?? [],
                ),
            defines: deployCall.filter((_, index) => deployCall[index - 1] === '--define'),
        };
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
}

const BUILD = '__SERVER_BUILD__:"abcdef0"';
const bucketIn = (region) => `__BUCKET_REGION__:"${region}"`;
/** 假的 yarn 是一个脚本文件，Windows 上起不来 */
const options = { skip: process.platform === 'win32' };

test('数据库已经在：先迁移再部署，带上核对到的存储桶区域', options, () => {
    const run = runDeploy({ state: { database: 'APAC', bucket: 'APAC' }, args: ['--r2-location', 'apac'] });
    assert.ok(run.ok, run.output);
    assert.deepEqual(run.steps, ['d1 migrations apply', 'deploy']);
    assert.deepEqual(run.defines, [BUILD, bucketIn('APAC')]);
});

test('首次部署、指定了数据库的区域（在 Workers Builds 里）：先建库，存储桶建好后带上区域', options, () => {
    const run = runDeploy({
        state: {},
        env: { WORKERS_CI: '1', SECURENOTE_D1_LOCATION: 'weur', SECURENOTE_R2_LOCATION: 'weur' },
    });
    assert.ok(run.ok, run.output);
    assert.deepEqual(run.steps, [
        'd1 migrations apply',
        'd1 create',
        'd1 migrations apply',
        'r2 bucket create',
        'deploy',
    ]);
    assert.deepEqual(run.defines, [BUILD, bucketIn('WEUR')]);
});

test('首次部署、没指定数据库的区域：先部署再迁移，同样带上', options, () => {
    const run = runDeploy({ state: {}, args: ['--r2-location', 'oc'] });
    assert.ok(run.ok, run.output);
    assert.deepEqual(run.steps, ['d1 migrations apply', 'r2 bucket create', 'deploy', 'd1 migrations apply']);
    assert.deepEqual(run.defines, [BUILD, bucketIn('OC')]);
});

test('存储桶实际落在别的区域：带的是实际的，不是指定的', options, () => {
    const run = runDeploy({ state: { database: 'APAC', bucketLandsIn: 'ENAM' }, args: ['--r2-location', 'apac'] });
    assert.ok(run.ok, run.output);
    assert.deepEqual(run.defines, [BUILD, bucketIn('ENAM')]);
});

test('不带附件：不带存储桶的区域', options, () => {
    const run = runDeploy({ state: { database: 'APAC', bucket: 'APAC' }, args: ['--no-r2'] });
    assert.ok(run.ok, run.output);
    assert.deepEqual(run.defines, [BUILD]);
});

test('前端已经构建过：没有构建号，存储桶的区域照样带', options, () => {
    const run = runDeploy({
        state: { database: 'APAC', bucket: 'APAC' },
        args: ['--r2-location', 'apac'],
        env: { SECURENOTE_SKIP_BUILD: '1' },
    });
    assert.ok(run.ok, run.output);
    assert.deepEqual(run.defines, [bucketIn('APAC')]);
});

test('部署配置里自己写了存储桶：不指定区域也带上它所在的区域', options, () => {
    const run = runDeploy({
        state: { database: 'APAC', bucket: 'EEUR' },
        config: { r2_buckets: [{ binding: 'FILES', bucket_name: 'my-files' }] },
    });
    assert.ok(run.ok, run.output);
    assert.deepEqual(run.defines, [BUILD, bucketIn('EEUR')]);
});

test('存储桶的区域读不到、不像区域代码：不带，照常部署', options, () => {
    for (const bucket of [' ', 'x"; touch pwned; "']) {
        const run = runDeploy({ state: { database: 'APAC', bucket }, args: ['--r2-location', 'apac'] });
        assert.ok(run.ok, run.output);
        assert.deepEqual(run.defines, [BUILD]);
    }
});
