// 附件存储的设置接口：状态、总开关、在设置里填 R2 的访问密钥（docs/11-attachments.md 第 0 节）。
import { env } from 'cloudflare:workers';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SESSION } from '../src/config';
import type { Env } from '../src/env';
import { databaseIn } from './database-region';
import { createFakeS3, FAKE_S3 } from './fake-s3';
import { createClaimedApp, ORIGIN, PASSWORD, resetBucket, resetDatabase, withFiles } from './helpers';
import { type Claimed, get, id } from './notes-helpers';

const bucket = (env as unknown as Env).FILES!;
const db = (env as unknown as Env).DB;

let t: Claimed;
let fake: ReturnType<typeof createFakeS3>;
/** 发往 R2 的请求交给假的 S3 服务；设成 null 时模拟连不上 */
let reachable = true;

const outbound: typeof fetch = async (input, init) => {
    if (!reachable) throw new TypeError('network connection lost');
    return fake.handle(new Request(input, init));
};

beforeEach(async () => {
    await resetDatabase();
    await resetBucket();
    fake = createFakeS3(bucket);
    reachable = true;
    t = await createClaimedApp({}, { outbound });
});

interface StatusJson {
    source: string;
    enabled: boolean;
    active: boolean;
    s3: { account_id: string; bucket: string; access_key_id: string; enabled_at: number } | null;
    s3_unreadable: boolean;
}

const reauth = () => t.post('/api/v1/auth/reauth', { login_auth: PASSWORD }, { cookie: t.cookie });

const status = async (): Promise<StatusJson> => (await (await get(t, '/api/v1/instance/storage')).json()) as StatusJson;

const credentials = (fields: Record<string, string> = {}) => ({
    account_id: FAKE_S3.accountId,
    bucket: FAKE_S3.bucket,
    access_key_id: FAKE_S3.accessKeyId,
    secret_access_key: FAKE_S3.secretAccessKey,
    ...fields,
});

const putS3 = (body: unknown) => t.send('PUT', '/api/v1/instance/storage/s3', body, { cookie: t.cookie });

const setEnabled = (enabled: boolean) => t.send('PATCH', '/api/v1/instance/storage', { enabled }, { cookie: t.cookie });

const capabilities = async (): Promise<string[]> =>
    ((await (await get(t, '/api/v1/meta')).json()) as { capabilities: string[] }).capabilities;

const errorOf = async (res: Response) => ((await res.json()) as { error: { code: string; details?: unknown } }).error;

/** 上传一个小附件，返回完成那一步的状态码 */
async function upload(n: number): Promise<number> {
    const data = new Uint8Array(100).fill(n);
    const init = await t.post(
        '/api/v1/attachments',
        { id: id(n), kind: 'file', size: data.length, name: `f${n}`, mime: 'application/octet-stream' },
        { cookie: t.cookie },
    );
    if (init.status !== 200) return init.status;
    await t.request(`/api/v1/attachments/${id(n)}/body`, {
        method: 'PUT',
        headers: {
            cookie: t.cookie,
            origin: ORIGIN,
            'content-type': 'application/octet-stream',
            'content-length': String(data.length),
        },
        body: data,
    });
    return (await t.post(`/api/v1/attachments/${id(n)}/complete`, {}, { cookie: t.cookie })).status;
}

describe('状态', () => {
    it('默认：没有存储，总开关开着，附件不可用', async () => {
        expect(await status()).toEqual({
            source: 'none',
            enabled: true,
            active: false,
            s3: null,
            region: null,
            s3_unreadable: false,
        });
        expect(await capabilities()).not.toContain('attachments');
    });

    it('需要登录', async () => {
        expect((await t.request('/api/v1/instance/storage')).status).toBe(401);
    });

    it('部署配置里有 R2 绑定：来源是 binding', async () => {
        const bound = await (async () => {
            await resetDatabase();
            return createClaimedApp(withFiles(), { outbound });
        })();
        const res = await get(bound, '/api/v1/instance/storage');
        expect(await res.json()).toMatchObject({ source: 'binding', enabled: true, active: true, s3: null });
    });
});

describe('所在的区域', () => {
    const BUCKET_REGION = '__BUCKET_REGION__';
    afterEach(() => vi.unstubAllGlobals());

    it('部署时绑定的存储桶：给出部署脚本注入的区域，暂停时也给', async () => {
        vi.stubGlobal(BUCKET_REGION, 'EEUR');
        await resetDatabase();
        t = await createClaimedApp(withFiles(), { outbound });
        expect(await status()).toMatchObject({ source: 'binding', region: 'EEUR' });
        await reauth();
        expect(await (await setEnabled(false)).json()).toMatchObject({ active: false, region: 'EEUR' });
    });

    it('没有注入时是 null', async () => {
        await resetDatabase();
        t = await createClaimedApp(withFiles(), { outbound });
        expect(await status()).toMatchObject({ source: 'binding', region: null });
    });

    it('用设置里填的密钥时是 null：注入的是别的桶的区域', async () => {
        vi.stubGlobal(BUCKET_REGION, 'EEUR');
        await reauth();
        expect((await putS3(credentials())).status).toBe(200);
        expect(await status()).toMatchObject({ source: 's3', region: null });
    });

    it('用量里给出数据库的区域，取不到时是 null', async () => {
        const regionOf = async (claimed: Claimed) =>
            ((await (await get(claimed, '/api/v1/usage')).json()) as { database: { region: string | null } }).database
                .region;
        expect(await regionOf(t)).toBeNull();
        await resetDatabase();
        expect(await regionOf(await createClaimedApp({ DB: databaseIn('apac') }))).toBe('APAC');
    });
});

describe('在设置里填密钥', () => {
    it('需要再次验证身份', async () => {
        t.clock.advance(SESSION.reauthWindowMs + 1000);
        expect((await putS3(credentials())).status).toBe(403);
        expect((await status()).source).toBe('none');
    });

    it('测试通过才保存：之后附件可用，文件经 S3 接口写进存储桶', async () => {
        await reauth();
        const res = await putS3(credentials());
        expect(res.status).toBe(200);
        const body = (await res.json()) as StatusJson;
        expect(body).toMatchObject({
            source: 's3',
            enabled: true,
            active: true,
            s3: { account_id: FAKE_S3.accountId, bucket: FAKE_S3.bucket, access_key_id: FAKE_S3.accessKeyId },
        });
        expect(body.s3!.enabled_at).toBe(t.clock.now());
        // 机密不返回，数据库里存的也不是明文
        expect(JSON.stringify(body)).not.toContain(FAKE_S3.secretAccessKey);
        const settings = (await db.prepare('SELECT settings FROM instance').first<{ settings: string }>())!.settings;
        expect(settings).not.toContain(FAKE_S3.secretAccessKey);
        expect(settings).toContain('sealed_secret');
        // 探测对象写了、读了、删了，没有留下
        expect(fake.calls.slice(0, 3).map((call) => call.method)).toEqual(['PUT', 'GET', 'DELETE']);
        expect((await bucket.list()).objects).toEqual([]);

        expect(await capabilities()).toContain('attachments');
        expect(await upload(1)).toBe(200);
        expect(await bucket.head(`a/${id(1)}`)).not.toBeNull();
        expect(fake.calls).toContainEqual({ method: 'PUT', key: `a/${id(1)}`, query: '' });
    });

    it.each([
        ['密钥不对', { secret_access_key: 'x'.repeat(64) }, 'credentials'],
        ['Access Key ID 不对', { access_key_id: 'someoneelse0123456789' }, 'credentials'],
        ['存储桶不对', { bucket: 'not-my-bucket' }, 'bucket'],
    ])('%s：拒绝，说明原因，什么都不保存', async (_name, fields, reason) => {
        await reauth();
        const res = await putS3(credentials(fields));
        expect(res.status).toBe(400);
        expect(await errorOf(res)).toMatchObject({ code: 'storage_check_failed', details: { reason } });
        expect(await status()).toMatchObject({ source: 'none', s3: null });
    });

    it('连不上 R2：503，什么都不保存', async () => {
        await reauth();
        reachable = false;
        const res = await putS3(credentials());
        expect(res.status).toBe(503);
        expect((await errorOf(res)).code).toBe('storage_unreachable');
        reachable = true;
        expect((await status()).source).toBe('none');
    });

    it('写法不对：400 invalid_request，不发任何请求', async () => {
        await reauth();
        const invalid: Record<string, string>[] = [
            { account_id: 'NOT-HEX' },
            { bucket: 'Bad_Bucket' },
            { secret_access_key: 'short' },
        ];
        for (const fields of invalid) {
            const res = await putS3(credentials(fields));
            expect(res.status, JSON.stringify(fields)).toBe(400);
            expect((await errorOf(res)).code).toBe('invalid_request');
        }
        expect(fake.calls).toEqual([]);
    });

    it('部署配置里有 R2 绑定时不收密钥：409', async () => {
        await resetDatabase();
        t = await createClaimedApp(withFiles(), { outbound });
        await reauth();
        const res = await putS3(credentials());
        expect(res.status).toBe(409);
        expect(await errorOf(res)).toMatchObject({ code: 'conflict', details: { reason: 'binding_present' } });
        expect(fake.calls).toEqual([]);
    });

    it('删掉密钥：附件停用，文件和记录都留着；重新填同一个存储桶后照常', async () => {
        await reauth();
        await putS3(credentials());
        expect(await upload(1)).toBe(200);
        const removed = await t.request('/api/v1/instance/storage/s3', {
            method: 'DELETE',
            headers: { cookie: t.cookie, origin: ORIGIN },
        });
        expect(removed.status).toBe(204);
        expect(await status()).toMatchObject({ source: 'none', active: false, s3: null });
        expect(await capabilities()).not.toContain('attachments');
        expect((await get(t, `/api/v1/files/${id(1)}`)).status).toBe(404);
        expect(await bucket.head(`a/${id(1)}`)).not.toBeNull();

        await putS3(credentials());
        expect((await get(t, `/api/v1/files/${id(1)}`)).status).toBe(200);
    });

    it('更换过 INSTANCE_SECRET：密钥解不开，附件停用，状态里提示重填', async () => {
        await reauth();
        await putS3(credentials());
        const res = await t.request(
            '/api/v1/instance/storage',
            { headers: { cookie: t.cookie } },
            { INSTANCE_SECRET: 'another-instance-secret-0123456789abcdef-0123' },
        );
        expect(res.status).toBe(200);
        expect(await res.json()).toMatchObject({ source: 'none', active: false, s3_unreadable: true });
    });
});

describe('总开关', () => {
    it('关掉：附件和备份接口都是 404，文件留着；打开后照常', async () => {
        await reauth();
        await putS3(credentials());
        expect(await upload(1)).toBe(200);

        const off = await setEnabled(false);
        expect(off.status).toBe(200);
        expect(await off.json()).toMatchObject({ source: 's3', enabled: false, active: false });
        expect(await capabilities()).not.toContain('attachments');
        expect((await get(t, `/api/v1/files/${id(1)}`)).status).toBe(404);
        expect((await get(t, '/api/v1/backups')).status).toBe(404);
        expect(await upload(2)).toBe(404);
        expect(await bucket.head(`a/${id(1)}`)).not.toBeNull();

        expect(await (await setEnabled(true)).json()).toMatchObject({ active: true });
        expect((await get(t, `/api/v1/files/${id(1)}`)).status).toBe(200);
    });

    it('对 R2 绑定同样生效', async () => {
        await resetDatabase();
        t = await createClaimedApp(withFiles(), { outbound });
        await reauth();
        expect(await (await setEnabled(false)).json()).toMatchObject({ source: 'binding', active: false });
        expect(await upload(1)).toBe(404);
        expect(await (await setEnabled(true)).json()).toMatchObject({ source: 'binding', active: true });
        expect(await upload(1)).toBe(200);
    });

    it('需要再次验证身份', async () => {
        t.clock.advance(SESSION.reauthWindowMs + 1000);
        expect((await setEnabled(false)).status).toBe(403);
    });
});
