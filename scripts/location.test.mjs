// D1、R2 的区域和存储桶名（scripts/location.mjs，docs/16-deployment.md 第 2.4 节）。node --test scripts/
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bucketRegionArgs, chooseBucket, regionOf, takeLocationArgs, withDatabaseId } from './location.mjs';

test('两个参数各自取出，两种写法都认，不再传给 wrangler', () => {
    assert.deepEqual(takeLocationArgs(['--r2-location', 'apac', '--dry-run'], {}), {
        d1: null,
        r2: 'apac',
        rest: ['--dry-run'],
    });
    assert.deepEqual(takeLocationArgs(['--config', 'deploy/a.jsonc', '--d1-location=WNAM', '--r2-location=oc'], {}), {
        d1: 'wnam',
        r2: 'oc',
        rest: ['--config', 'deploy/a.jsonc'],
    });
});

test('没有参数时看环境变量，参数优先；都没有是 null', () => {
    assert.deepEqual(takeLocationArgs([], { SECURENOTE_D1_LOCATION: ' oc ', SECURENOTE_R2_LOCATION: 'apac' }), {
        d1: 'oc',
        r2: 'apac',
        rest: [],
    });
    assert.equal(takeLocationArgs(['--r2-location', 'enam'], { SECURENOTE_R2_LOCATION: 'oc' }).r2, 'enam');
    assert.deepEqual(takeLocationArgs(['--no-r2'], { SECURENOTE_R2_LOCATION: '' }), {
        d1: null,
        r2: null,
        rest: ['--no-r2'],
    });
});

test('不认识的区域、缺值都报错', () => {
    assert.throws(() => takeLocationArgs(['--r2-location', 'asia'], {}), /Unrecognized location in --r2-location/);
    assert.throws(() => takeLocationArgs(['--d1-location'], {}), /needs a value/);
    assert.throws(() => takeLocationArgs(['--r2-location', '--no-r2'], {}), /needs a value/);
    assert.throws(() => takeLocationArgs(['--r2-location='], {}), /needs a value/);
    assert.throws(() => takeLocationArgs([], { SECURENOTE_R2_LOCATION: 'sam' }), /in SECURENOTE_R2_LOCATION: sam/);
});

test('早先的 --location、SECURENOTE_LOCATION 报错，不悄悄忽略', () => {
    assert.throws(() => takeLocationArgs(['--location', 'apac'], {}), /split into --d1-location/);
    assert.throws(() => takeLocationArgs(['--location=apac'], {}), /split into --d1-location/);
    assert.throws(() => takeLocationArgs([], { SECURENOTE_LOCATION: 'apac' }), /Rename the variable/);
});

test('存储桶名带上区域；线上绑着别的桶时给出要切换的那个', () => {
    assert.deepEqual(chooseBucket({ r2Location: 'apac', liveBucket: null }), {
        bucket: 'securenote-files-apac',
        switchFrom: null,
    });
    assert.deepEqual(chooseBucket({ r2Location: 'apac', liveBucket: 'securenote-files-apac' }), {
        bucket: 'securenote-files-apac',
        switchFrom: null,
    });
    assert.deepEqual(chooseBucket({ r2Location: 'apac', liveBucket: 'securenote-files' }), {
        bucket: 'securenote-files-apac',
        switchFrom: 'securenote-files',
    });
});

test('数据库 id 只写进 DB 绑定，不改动传入的对象', () => {
    const config = {
        name: 'x',
        d1_databases: [
            { binding: 'DB', database_name: 'securenote', migrations_dir: 'apps/server/migrations' },
            { binding: 'OTHER', database_name: 'other' },
        ],
    };
    const before = structuredClone(config);
    const next = withDatabaseId(config, 'abc');
    assert.deepEqual(next.d1_databases, [
        { binding: 'DB', database_name: 'securenote', migrations_dir: 'apps/server/migrations', database_id: 'abc' },
        { binding: 'OTHER', database_name: 'other' },
    ]);
    assert.deepEqual(config, before);
});

test('区域取自 d1 info 的输出', () => {
    assert.equal(regionOf({ running_in_region: 'apac' }), 'APAC');
    assert.equal(regionOf({ created_in_region: 'WEUR' }), 'WEUR');
    assert.equal(regionOf({ name: 'x' }), null);
    assert.equal(regionOf(null), null);
});

test('存储桶的区域注入成字符串；没有、不像区域代码的不带', () => {
    assert.deepEqual(bucketRegionArgs('APAC'), [`--define __BUCKET_REGION__:'"APAC"'`]);
    for (const bad of [null, undefined, '', 'apac', 'A', `APAC"'; echo x`, 'APAC\nWEUR', '$(id)', 1]) {
        assert.deepEqual(bucketRegionArgs(bad), [], String(bad));
    }
});
