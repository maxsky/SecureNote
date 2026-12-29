import { applyD1Migrations } from 'cloudflare:test';
import { env } from 'cloudflare:workers';
import { afterEach, beforeAll, expect, vi } from 'vitest';
import { orphanRows, STORAGE_MODE, withFakeS3 } from './helpers';

// S3 模式：没有显式传入 outbound 的地方（定时任务）用的是全局的 fetch，发往 R2 S3 接口的请求也要交给假的 S3 服务
if (STORAGE_MODE === 's3') vi.stubGlobal('fetch', withFakeS3(globalThis.fetch.bind(globalThis)));

// 每个测试文件开始前，把全部迁移应用到本地的 D1 上。
beforeAll(async () => {
    await applyD1Migrations(env.DB, env.TEST_MIGRATIONS);
});

// 没有外键（docs/08-data-model.md 第 1 节）：每个测试结束时，数据库里不能有指向不存在的父行的子行
afterEach(async () => {
    expect(await orphanRows(), '子表里有指向不存在的父行的行').toEqual([]);
});
