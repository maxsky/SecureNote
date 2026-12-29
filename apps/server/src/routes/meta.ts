import { createRoute, type OpenAPIHono, z } from '@hono/zod-openapi';
import type { AppEnv } from '../env';
import { errorResponse } from './schemas';

const CapabilitySchema = z
    .enum([
        'attachments',
        'vault',
        'vault_password_reset',
        'shares',
        'passkey',
        'email',
        'otp',
        'app_update',
        'external_image_proxy',
    ])
    .openapi('Capability', { description: '实例启用的能力。客户端要能容忍不认识的值' });

const InstanceStateSchema = z
    .enum(['normal', 'throttled', 'write_protected'])
    .openapi('InstanceState', { description: '正常 / 节流 / 写保护' });

const MetaSchema = z
    .object({
        claimed: z.boolean().openapi({ description: '实例是否已被认领' }),
        title: z.string().openapi({
            description:
                '笔记本的标题。主人可以在设置里改，默认是 SecureNote。只有带着有效会话的请求才拿到自定义的标题，匿名请求一律是 SecureNote',
        }),
        instance_id: z.string().nullable(),
        canonical_origin: z.string().nullable().openapi({ description: '规范源。未认领时为 null' }),
        server_version: z.string(),
        min_client_version: z.string(),
        editor_schema_version: z.int(),
        capabilities: z.array(CapabilitySchema),
        state: InstanceStateSchema,
        turnstile_site_key: z.string().nullable().openapi({
            description:
                '人机验证（Cloudflare Turnstile）的站点密钥，主人在设置里开启后才有。不为空时，主密码登录和重置主密码要带上 turnstile_token',
        }),
        client_hints: z.object({
            autosave_max_interval_sec: z.int(),
            sync_poll_interval_sec: z.int(),
        }),
    })
    .openapi('Meta');

const getMeta = createRoute({
    method: 'get',
    path: '/api/v1/meta',
    operationId: 'getMeta',
    tags: ['instance'],
    summary: '实例信息与能力',
    description: '匿名可访问。客户端在启动时读取它来做版本与能力协商。',
    responses: {
        200: { description: '实例信息', content: { 'application/json': { schema: MetaSchema } } },
        503: errorResponse('额度耗尽'),
    },
});

export function registerMetaRoutes(app: OpenAPIHono<AppEnv>): void {
    app.openapi(getMeta, async (c) =>
        c.json(
            {
                ...(await c.var.services.meta.getMeta(c.var.session !== undefined)),
                turnstile_site_key: await c.var.services.humanCheck.siteKey(),
            },
            200,
        ),
    );
}
