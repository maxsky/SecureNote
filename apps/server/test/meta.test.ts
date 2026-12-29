import { describe, expect, it } from 'vitest';
import type { Env } from '../src/env';
import type { ErrorBody } from '../src/errors';
import type { InstanceMeta } from '../src/services/meta.service';
import { EDITOR_SCHEMA_VERSION, SERVER_VERSION } from '../src/version';
import { request } from './helpers';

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

describe('/api 下的未知路径', () => {
    it('返回 JSON 格式的 404，而不是页面', async () => {
        const res = await request('/api/v1/does-not-exist');
        expect(res.status).toBe(404);
        expect(res.headers.get('content-type')).toContain('application/json');
        const body = (await res.json()) as ErrorBody;
        expect(body.error.code).toBe('unknown_endpoint');
    });
});
