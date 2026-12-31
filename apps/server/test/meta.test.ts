import { env } from 'cloudflare:workers';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Env } from '../src/env';
import type { ErrorBody } from '../src/errors';
import type { InstanceMeta } from '../src/services/meta.service';
import { EDITOR_SCHEMA_VERSION, SERVER_VERSION } from '../src/version';
import { createClaimedApp, request, withFiles } from './helpers';

describe('GET /api/v1/meta', () => {
    it('未认领的实例：claimed 为 false，实例 id 和规范源为 null', async () => {
        const res = await request('/api/v1/meta');
        expect(res.status).toBe(200);
        const body = (await res.json()) as InstanceMeta;
        expect(body).toMatchObject({
            claimed: false,
            instance_id: null,
            canonical_origin: null,
            server_version: SERVER_VERSION,
            editor_schema_version: EDITOR_SCHEMA_VERSION,
            state: 'normal',
            client_hints: { autosave_max_interval_sec: 30, sync_poll_interval_sec: 60 },
        });
    });

    it('默认部署没有 R2 绑定，能力列表里不含 attachments', async () => {
        const res = await request('/api/v1/meta');
        const body = (await res.json()) as InstanceMeta;
        expect(body.capabilities).not.toContain('attachments');
    });

    it('总是有 vault_password_reset：App 据此决定能不能凭恢复密钥设新的二级密码', async () => {
        const body = (await (await request('/api/v1/meta')).json()) as { capabilities: string[] };
        expect(body.capabilities).toContain('vault_password_reset');
    });

    it('总是有 external_image_proxy：App 据此决定给不给「安全加载」', async () => {
        const body = (await (await request('/api/v1/meta')).json()) as { capabilities: string[] };
        expect(body.capabilities).toContain('external_image_proxy');
    });

    it('总是有 app_update：App 据此知道实例能代查更新', async () => {
        const body = (await (await request('/api/v1/meta')).json()) as InstanceMeta;
        expect(body.capabilities).toContain('app_update');
    });

    it('有 R2 绑定时，能力列表里包含 attachments', async () => {
        const res = await request('/api/v1/meta', undefined, { FILES: {} as R2Bucket });
        const body = (await res.json()) as InstanceMeta;
        expect(body.capabilities).toContain('attachments');
    });

    it('邮件能力需要发信绑定、发件和收件地址都在，地址的写法也要对', async () => {
        const capabilities = async (bindings: Partial<Env>) =>
            ((await (await request('/api/v1/meta', undefined, bindings)).json()) as InstanceMeta).capabilities;
        const mailer = {} as SendEmail;
        expect(await capabilities({ MAILER: mailer })).not.toContain('email');
        expect(await capabilities({ MAILER: mailer, NOTIFY_FROM: 'note@example.com' })).not.toContain('email');
        expect(await capabilities({ NOTIFY_FROM: 'note@example.com', NOTIFY_TO: 'me@example.com' })).not.toContain(
            'email',
        );
        expect(
            await capabilities({ MAILER: mailer, NOTIFY_FROM: 'note@example.com', NOTIFY_TO: 'me example.com' }),
        ).not.toContain('email');
        expect(
            await capabilities({ MAILER: mailer, NOTIFY_FROM: 'note@example.com', NOTIFY_TO: 'me@example.com' }),
        ).toContain('email');
    });

    it('响应带版本号，且不允许缓存', async () => {
        const res = await request('/api/v1/meta');
        expect(res.headers.get('X-App-Version')).toBe(SERVER_VERSION);
        expect(res.headers.get('Cache-Control')).toBe('no-store');
    });
});

/** 本地模拟的 D1，查询结果里像线上那样带着答复的区域 */
function databaseIn(region: string, primary = true): D1Database {
    const served = <T extends D1Response>(result: T): T => ({
        ...result,
        meta: { ...result.meta, served_by_region: region, served_by_primary: primary },
    });
    const statement = (inner: D1PreparedStatement): D1PreparedStatement =>
        new Proxy(inner, {
            get(target, key) {
                if (key === 'bind') return (...values: unknown[]) => statement(target.bind(...values));
                if (key === 'all') return async () => served(await target.all());
                const value: unknown = Reflect.get(target, key, target);
                return typeof value === 'function' ? value.bind(target) : value;
            },
        });
    return new Proxy((env as unknown as Env).DB, {
        get(target, key) {
            if (key === 'prepare') return (sql: string) => statement(target.prepare(sql));
            const value: unknown = Reflect.get(target, key, target);
            return typeof value === 'function' ? value.bind(target) : value;
        },
    });
}

describe('meta 的 storage_regions', () => {
    const BUCKET_REGION = '__BUCKET_REGION__';
    const regions = async (bindings: Partial<Env> = {}) =>
        ((await (await request('/api/v1/meta', undefined, bindings)).json()) as InstanceMeta).storage_regions;

    afterEach(() => vi.unstubAllGlobals());

    it('还没认领：给出数据库和附件各在哪个区域', async () => {
        vi.stubGlobal(BUCKET_REGION, 'WEUR');
        expect(await regions({ DB: databaseIn('apac'), ...withFiles() })).toEqual({
            database: 'APAC',
            attachments: 'WEUR',
        });
    });

    it('取不到时是 null：查询结果里没有区域，部署时没有注入存储桶的区域', async () => {
        expect(await regions(withFiles())).toEqual({ database: null, attachments: null });
    });

    it('只读副本答复的不算数据库的区域', async () => {
        expect((await regions({ DB: databaseIn('WEUR', false) }))?.database).toBeNull();
    });

    it('没有启用附件时 attachments 是 null，哪怕注入了区域', async () => {
        vi.stubGlobal(BUCKET_REGION, 'APAC');
        expect((await regions())?.attachments).toBeNull();
    });

    it('认领之后不再返回，登录与否都一样', async () => {
        vi.stubGlobal(BUCKET_REGION, 'APAC');
        const bindings = { DB: databaseIn('APAC'), ...withFiles() };
        const { request: send, cookie } = await createClaimedApp(bindings);
        for (const headers of [{}, { cookie }] as Record<string, string>[]) {
            const body = (await (await send('/api/v1/meta', { headers })).json()) as InstanceMeta;
            expect(body.claimed).toBe(true);
            expect(body).not.toHaveProperty('storage_regions');
        }
    });
});

describe('/api 下的未知路径', () => {
    it('返回 JSON 格式的 404，而不是页面', async () => {
        const res = await request('/api/v1/does-not-exist');
        expect(res.status).toBe(404);
        expect(res.headers.get('content-type')).toContain('application/json');
        const body = (await res.json()) as ErrorBody;
        expect(body.error.code).toBe('unknown_endpoint');
    });
});
