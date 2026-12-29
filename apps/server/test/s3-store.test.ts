// 走 R2 的 S3 接口的存储（infra/s3-store.ts）、设置里凭据的加密，以及附件存储从哪里来（services/storage.service.ts）。
// 附件和备份的完整行为在 TEST_STORAGE=s3 时由各自的测试文件再跑一遍，这里只测 S3 这一层自己的事。
import { env } from 'cloudflare:workers';
import { beforeEach, describe, expect, it } from 'vitest';
import type { Env } from '../src/env';
import { ChecksumMismatchError, R2BindingStore } from '../src/infra/object-store';
import { probe, S3Error, S3Store } from '../src/infra/s3-store';
import { openCredential, sealCredential } from '../src/infra/secrets';
import { credentialContext } from '../src/services/storage.service';
import { createServices } from '../src/container';
import { Runtime } from '../src/runtime';
import { createFakeS3, FAKE_S3 } from './fake-s3';
import { createClaimedApp, FakeClock, INSTANCE_SECRET, resetBucket, resetDatabase, SETUP_TOKEN } from './helpers';

const bucket = (env as unknown as Env).FILES!;

let fake: ReturnType<typeof createFakeS3>;
let store: S3Store;

const send: typeof fetch = (input, init) => fake.handle(new Request(input, init));

const stream = (bytes: Uint8Array) => new Blob([bytes]).stream();

async function sha256Url(bytes: Uint8Array): Promise<string> {
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
    return btoa(String.fromCharCode(...digest))
        .replace(/\+/g, '-')
        .replace(/\//g, '_')
        .replace(/=+$/, '');
}

beforeEach(async () => {
    await resetBucket();
    fake = createFakeS3(bucket);
    store = new S3Store(FAKE_S3, send);
});

describe('S3Store', () => {
    it('上传、读取、查询大小、删除', async () => {
        const data = new Uint8Array(1000).fill(7);
        await store.put('a/x', stream(data), data.length, { contentType: 'image/png' });
        expect(await store.size('a/x')).toBe(1000);
        const object = (await store.get('a/x'))!;
        expect(object).toMatchObject({ size: 1000, contentType: 'image/png', range: null });
        expect(new Uint8Array(await new Response(object.body).arrayBuffer())).toEqual(data);
        await store.delete(['a/x']);
        expect(await store.size('a/x')).toBeNull();
        expect(await store.get('a/x')).toBeNull();
    });

    it('声明的 SHA-256 与内容不符：ChecksumMismatchError，什么都没写进去', async () => {
        const data = new Uint8Array(100).fill(1);
        const wrong = await sha256Url(new Uint8Array(100).fill(2));
        await expect(store.put('a/y', stream(data), data.length, { sha256: wrong })).rejects.toBeInstanceOf(
            ChecksumMismatchError,
        );
        expect(await bucket.head('a/y')).toBeNull();
        await store.put('a/y', stream(data), data.length, { sha256: await sha256Url(data) });
        expect(await store.size('a/y')).toBe(100);
    });

    it('Range 和 If-None-Match', async () => {
        await store.putText('t', '0123456789', 'text/plain');
        const part = (await store.get('t', new Headers({ Range: 'bytes=2-4' })))!;
        expect(part).toMatchObject({ size: 10, range: { offset: 2, length: 3 } });
        expect(await new Response(part.body).text()).toBe('234');
        const tail = (await store.get('t', new Headers({ Range: 'bytes=-3' })))!;
        expect(tail.range).toEqual({ offset: 7, length: 3 });
        const same = (await store.get('t', new Headers({ 'If-None-Match': part.httpEtag })))!;
        expect(same.body).toBeNull();
        expect(same.httpEtag).toBe(part.httpEtag);
    });

    it('分片上传：开始、上传、完成；中止后再中止不报错', async () => {
        const MiB = 1024 * 1024;
        const first = new Uint8Array(5 * MiB).fill(1);
        const second = new Uint8Array(1000).fill(2);
        const uploadId = await store.createMultipart('a/big');
        const parts = [
            { partNumber: 1, etag: await store.uploadPart('a/big', uploadId, 1, stream(first), first.length) },
            { partNumber: 2, etag: await store.uploadPart('a/big', uploadId, 2, stream(second), second.length) },
        ];
        expect(await store.completeMultipart('a/big', uploadId, parts)).toBe(5 * MiB + 1000);

        const other = await store.createMultipart('a/other');
        await store.abortMultipart('a/other', other);
        await store.abortMultipart('a/other', other);
    });

    it('完成分片上传时出错（S3 回 200，错误写在响应体里）：抛出', async () => {
        const uploadId = await store.createMultipart('a/bad');
        await expect(store.completeMultipart('a/bad', uploadId, [{ partNumber: 1, etag: '"nope"' }])).rejects.toThrow(
            S3Error,
        );
    });

    it('批量删除每 1,000 个一批', async () => {
        const keys = Array.from({ length: 1001 }, (_, n) => `g/${n}`);
        await Promise.all(keys.slice(0, 5).map((key) => bucket.put(key, 'x')));
        fake.calls.length = 0;
        await store.delete(keys);
        expect(fake.calls.map((call) => `${call.method} ${call.key} ${call.query}`)).toEqual([
            'POST  delete',
            'DELETE g/1000 ',
        ]);
        expect((await bucket.list({ prefix: 'g/' })).objects).toEqual([]);
        // 一个都没有时不发请求
        fake.calls.length = 0;
        await store.delete([]);
        expect(fake.calls).toEqual([]);
    });

    it('密钥不对、存储桶不对：S3Error，带着错误码', async () => {
        const wrongSecret = new S3Store({ ...FAKE_S3, secretAccessKey: 'x'.repeat(64) }, send);
        await expect(wrongSecret.size('a')).rejects.toMatchObject({ status: 403 });
        await expect(wrongSecret.putText('a', 'x', 'text/plain')).rejects.toMatchObject({
            code: 'SignatureDoesNotMatch',
        });
        const wrongKey = new S3Store({ ...FAKE_S3, accessKeyId: 'someoneelse0123456789' }, send);
        await expect(wrongKey.putText('a', 'x', 'text/plain')).rejects.toMatchObject({ code: 'InvalidAccessKeyId' });
        const wrongBucket = new S3Store({ ...FAKE_S3, bucket: 'not-my-bucket' }, send);
        await expect(wrongBucket.putText('a', 'x', 'text/plain')).rejects.toMatchObject({ code: 'NoSuchBucket' });
    });

    it('探测：写入、读回、删除，不留下东西', async () => {
        await probe(store);
        expect(fake.calls.map((call) => call.method)).toEqual(['PUT', 'GET', 'DELETE']);
        expect((await bucket.list()).objects).toEqual([]);
        await expect(probe(new S3Store({ ...FAKE_S3, bucket: 'not-my-bucket' }, send))).rejects.toMatchObject({
            code: 'NoSuchBucket',
        });
    });

    it('key 里的特殊字符被正确编码，签名照样对得上', async () => {
        await store.putText('b/odd name+%/00001.ndjson', 'x', 'text/plain');
        expect(await bucket.head('b/odd name+%/00001.ndjson')).not.toBeNull();
    });

    it('和 R2 绑定读出来的形状一样', async () => {
        await bucket.put('same', '0123456789', { httpMetadata: { contentType: 'text/plain' } });
        const viaBinding = (await new R2BindingStore(bucket).get('same', new Headers({ Range: 'bytes=1-2' })))!;
        const viaS3 = (await store.get('same', new Headers({ Range: 'bytes=1-2' })))!;
        const shape = (o: typeof viaS3) => ({ size: o.size, etag: o.httpEtag, type: o.contentType, range: o.range });
        expect(shape(viaS3)).toEqual(shape(viaBinding));
    });
});

describe('设置里凭据的加密', () => {
    const context = credentialContext({ account_id: FAKE_S3.accountId, bucket: 'b', access_key_id: 'k' });

    it('能解开；换了 INSTANCE_SECRET、换了上下文、被改过都解不开', async () => {
        const sealed = await sealCredential(INSTANCE_SECRET, 'the-secret', context);
        expect(sealed).not.toContain('the-secret');
        expect(await openCredential(INSTANCE_SECRET, sealed, context)).toBe('the-secret');
        expect(await openCredential(`${INSTANCE_SECRET}x`, sealed, context)).toBeNull();
        const otherBucket = credentialContext({ account_id: FAKE_S3.accountId, bucket: 'c', access_key_id: 'k' });
        expect(await openCredential(INSTANCE_SECRET, sealed, otherBucket)).toBeNull();
        const tampered = `${sealed.slice(0, -2)}${sealed.endsWith('AA') ? 'BB' : 'AA'}`;
        expect(await openCredential(INSTANCE_SECRET, tampered, context)).toBeNull();
        expect(await openCredential(INSTANCE_SECRET, 'short', context)).toBeNull();
        // 每次加密的结果都不一样（随机 IV）
        expect(await sealCredential(INSTANCE_SECRET, 'the-secret', context)).not.toBe(sealed);
    });
});

describe('附件存储从哪里来', () => {
    async function withSettings(settings: unknown) {
        await resetDatabase();
        await createClaimedApp();
        await (env as unknown as Env).DB.prepare('UPDATE instance SET settings = ?')
            .bind(JSON.stringify(settings))
            .run();
    }

    async function sealedConfig(secret: string = INSTANCE_SECRET) {
        const config = {
            account_id: FAKE_S3.accountId,
            bucket: FAKE_S3.bucket,
            access_key_id: FAKE_S3.accessKeyId,
            sealed_secret: '',
            enabled_at: 1,
        };
        config.sealed_secret = await sealCredential(secret, FAKE_S3.secretAccessKey, credentialContext(config));
        return config;
    }

    const services = (bindings: Partial<Env> = {}) =>
        createServices(
            { ...(env as unknown as Env), FILES: undefined, INSTANCE_SECRET, SETUP_TOKEN, ...bindings },
            new Runtime({ instanceTtlMs: 0 }),
            new FakeClock(),
            send,
        );

    it('什么都没有：未启用', async () => {
        await withSettings({});
        const s = services();
        expect(await s.storage.source()).toBe('none');
        expect(await s.storage.current()).toBeNull();
        await expect(s.storage.require()).rejects.toMatchObject({ status: 404, code: 'attachments_disabled' });
    });

    it('设置里填了：走 S3 接口', async () => {
        await withSettings({ storage: await sealedConfig() });
        const s = services();
        expect(await s.storage.source()).toBe('s3');
        expect(await s.storage.current()).toBeInstanceOf(S3Store);
    });

    it('部署配置里有绑定：用绑定，设置里填的不起作用', async () => {
        await withSettings({ storage: await sealedConfig() });
        const s = services({ FILES: bucket });
        expect(await s.storage.source()).toBe('binding');
        expect(await s.storage.current()).toBeInstanceOf(R2BindingStore);
    });

    it('换过 INSTANCE_SECRET：凭据解不开，当作未启用', async () => {
        await withSettings({ storage: await sealedConfig(`${INSTANCE_SECRET}-old`) });
        expect(await services().storage.source()).toBe('none');
    });

    it('设置里的内容不合法：当作未启用', async () => {
        await withSettings({ storage: { ...(await sealedConfig()), account_id: 'not-hex' } });
        expect(await services().storage.source()).toBe('none');
    });
});
