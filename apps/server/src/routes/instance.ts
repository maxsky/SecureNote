import { createRoute, type OpenAPIHono, z } from '@hono/zod-openapi';
import type { AppEnv } from '../env';
import { clientIp } from '../infra/http';
import { requireReauth, requireSession } from '../middleware/session';
import { TURNSTILE_TOKEN_MAX } from '../services/human-check.service';
import type { NotificationStatus } from '../services/notify.service';
import { BOOLEAN_LIMIT_KEYS, NOTIFY_CATEGORIES, NUMERIC_LIMIT_KEYS } from '../settings';
import { errorResponse, TimestampSchema } from './schemas';

// ---------------------------------------------------------------- schema

/**
 * 后来加的限额在契约里标为可选：新版的 App 连着旧的服务端时，返回里没有它，生成的客户端照样能解析（docs/10-api.md 第 1.1 节）。
 * 服务端自己总是给全。
 */
const LATER_LIMITS = new Set<string>(['max_otp_items']);

const limitShape = {
    ...Object.fromEntries(NUMERIC_LIMIT_KEYS.map((key) => [key, LATER_LIMITS.has(key) ? z.int().optional() : z.int()])),
    ...Object.fromEntries(BOOLEAN_LIMIT_KEYS.map((key) => [key, z.boolean()])),
} as { [K in Exclude<(typeof NUMERIC_LIMIT_KEYS)[number], 'max_otp_items'>]: z.ZodInt } & {
    max_otp_items: z.ZodOptional<z.ZodInt>;
} & {
    [K in (typeof BOOLEAN_LIMIT_KEYS)[number]]: z.ZodBoolean;
};

const LimitsSchema = z.object(limitShape).openapi('Limits', {
    description: '主人可以调整的限额。每一项的含义见 docs/03-quota-budget.md 第 7 节',
});

const RangeSchema = z.object({ min: z.number(), max: z.number(), default: z.number() }).openapi('LimitRange');

export const BackupSettingsSchema = z
    .object({
        enabled: z.boolean().openapi({ description: '是否定期备份' }),
        interval_days: z.int().openapi({ description: '每隔几天备份一次' }),
        keep: z.int().openapi({ description: '保留几份，超出后删除最旧的' }),
        retain_attachments: z.boolean().openapi({
            description: '已删除的附件推迟到最旧的一份备份被轮换掉之后才真正删除',
        }),
    })
    .openapi('BackupSettings', { description: '定期备份的设置。只在实例启用了 R2 时生效' });

const SettingsSchema = z
    .object({
        limits: LimitsSchema,
        backup: BackupSettingsSchema,
        storage_quota_bytes: z.int().openapi({ description: '附件总容量上限' }),
        ranges: z.record(z.string(), RangeSchema).openapi({
            description:
                '每项数值设置当前可设的范围，已考虑部署级封顶。备份的两项是 backup_interval_days 和 backup_keep',
        }),
    })
    .openapi('InstanceSettings');

const SettingsPatchSchema = z
    .object({
        limits: LimitsSchema.partial().optional(),
        backup: BackupSettingsSchema.partial().optional(),
        storage_quota_bytes: z.int().optional(),
    })
    .openapi('InstanceSettingsPatch');

const UsageCountersSchema = z
    .object({
        requests: z.int(),
        share_requests: z.int(),
        rows_read: z.int(),
        rows_written: z.int(),
        anon_writes: z.int(),
    })
    .openapi('UsageCounters');

const InstanceStateSchema = z.enum(['normal', 'throttled', 'write_protected']);

const UsageSchema = z
    .object({
        day: z.string().openapi({ description: 'UTC 日期，YYYY-MM-DD' }),
        state: InstanceStateSchema,
        resets_at: TimestampSchema.openapi({ description: '每日预算下一次重置的时间（UTC 零点）' }),
        today: UsageCountersSchema,
        budgets: z.object({
            daily_requests: z.int(),
            daily_rows_written: z.int(),
            daily_rows_read: z.int(),
            daily_anon_writes: z.int(),
            daily_share_requests: z.int(),
        }),
        cloudflare_limits: z.object({ requests: z.int(), rows_read: z.int(), rows_written: z.int() }),
        database: z.object({
            bytes: z.int().nullable().openapi({ description: '数据库大小。还没有统计到时为 null' }),
            warn_bytes: z.int(),
            max_bytes: z.int(),
            region: z.string().nullable().optional().openapi({
                description: '数据库所在的区域，Cloudflare 的区域代码（大写，例如 APAC）。取不到时为 null',
            }),
        }),
        storage: z.object({
            enabled: z.boolean().openapi({ description: '实例是否启用了附件（是否绑定了 R2）' }),
            used_bytes: z.int(),
            reserved_bytes: z.int(),
            quota_bytes: z.int(),
        }),
        shares: z.object({
            active: z.int().openapi({ description: '当前有效的分享数' }),
            max_active: z.int().openapi({ description: '同时有效的分享数上限' }),
        }),
        history: z
            .array(UsageCountersSchema.extend({ day: z.string() }))
            .openapi({ description: '最近 30 天，新的在前' }),
    })
    .openapi('Usage');

const json = <T extends z.ZodType>(schema: T) => ({ content: { 'application/json': { schema } }, required: true });

// ---------------------------------------------------------------- 路由定义

const getUsage = createRoute({
    method: 'get',
    path: '/api/v1/usage',
    operationId: 'getUsage',
    tags: ['instance'],
    summary: '当日用量、预算与存储占用',
    description: '用量是服务端自己累计的近似值，汇总有最长约一分钟的延迟。',
    middleware: [requireSession] as const,
    responses: {
        200: { description: '用量', content: { 'application/json': { schema: UsageSchema } } },
        401: errorResponse('没有会话或会话已失效'),
    },
});

const getSettings = createRoute({
    method: 'get',
    path: '/api/v1/instance/settings',
    operationId: 'getInstanceSettings',
    tags: ['instance'],
    summary: '当前的各项限额及其可设范围',
    middleware: [requireSession] as const,
    responses: {
        200: { description: '设置', content: { 'application/json': { schema: SettingsSchema } } },
        401: errorResponse('没有会话或会话已失效'),
    },
});

const patchSettings = createRoute({
    method: 'patch',
    path: '/api/v1/instance/settings',
    operationId: 'updateInstanceSettings',
    tags: ['instance'],
    summary: '修改限额',
    description: '只需提交要修改的项。任何一项超出可设范围，整个请求被拒绝。',
    middleware: [requireReauth] as const,
    request: { body: json(SettingsPatchSchema) },
    responses: {
        200: { description: '修改后的设置', content: { 'application/json': { schema: SettingsSchema } } },
        400: errorResponse('有限额超出了可设范围'),
        401: errorResponse('没有会话或会话已失效'),
        403: errorResponse('需要再次验证身份'),
    },
});

const putOrigin = createRoute({
    method: 'put',
    path: '/api/v1/instance/origin',
    operationId: 'updateCanonicalOrigin',
    tags: ['instance'],
    summary: '修改规范源',
    description: '更换实例的访问地址时使用。必须从旧地址发起。修改后所有 Passkey 失效。',
    middleware: [requireReauth] as const,
    request: { body: json(z.object({ origin: z.string().min(1).max(255) }).openapi('CanonicalOriginRequest')) },
    responses: {
        200: {
            description: '新的规范源',
            content: {
                'application/json': { schema: z.object({ canonical_origin: z.string() }).openapi('CanonicalOrigin') },
            },
        },
        400: errorResponse('地址不合法'),
        401: errorResponse('没有会话或会话已失效'),
        403: errorResponse('需要再次验证身份'),
    },
});

const TurnstileStatusSchema = z
    .object({
        enabled: z.boolean(),
        site_key: z.string().nullable().openapi({ description: '站点密钥。机密不返回' }),
    })
    .openapi('TurnstileStatus');

const getTurnstile = createRoute({
    method: 'get',
    path: '/api/v1/instance/turnstile',
    operationId: 'getTurnstile',
    tags: ['instance'],
    summary: '人机验证的设置',
    description: '开没开启、站点密钥。机密不返回。',
    middleware: [requireSession] as const,
    responses: {
        200: { description: '人机验证的设置', content: { 'application/json': { schema: TurnstileStatusSchema } } },
        401: errorResponse('没有会话或会话已失效'),
    },
});

const putTurnstile = createRoute({
    method: 'put',
    path: '/api/v1/instance/turnstile',
    operationId: 'enableTurnstile',
    tags: ['instance'],
    summary: '开启人机验证（或换一套密钥）',
    description:
        '填 Cloudflare Turnstile 的站点密钥和机密，并带上用这个站点密钥当场通过的挑战的令牌（action 为 settings）。' +
        '服务端用这套机密核对令牌，通过了才保存：填错的密钥、没把域名加进小部件都会在这里发现，不会把主人挡在门外。' +
        '开启后，主密码登录和重置主密码都要先通过人机验证；Passkey 登录不受影响。需要最近再次验证过身份。',
    middleware: [requireReauth] as const,
    request: {
        body: json(
            z
                .object({
                    site_key: z.string().min(1).max(200),
                    secret_key: z.string().min(1).max(200),
                    turnstile_token: z.string().min(1).max(TURNSTILE_TOKEN_MAX),
                })
                .openapi('TurnstileEnableRequest'),
        ),
    },
    responses: {
        200: { description: '已开启', content: { 'application/json': { schema: TurnstileStatusSchema } } },
        400: errorResponse('密钥的写法不对，或者用这套密钥核对令牌没有通过（turnstile_failed）'),
        401: errorResponse('没有会话或会话已失效'),
        403: errorResponse('需要再次验证身份'),
        503: errorResponse('暂时问不到 Cloudflare'),
    },
});

const deleteTurnstile = createRoute({
    method: 'delete',
    path: '/api/v1/instance/turnstile',
    operationId: 'disableTurnstile',
    tags: ['instance'],
    summary: '关闭人机验证',
    description: '密钥一并删掉。需要最近再次验证过身份。',
    middleware: [requireReauth] as const,
    responses: {
        204: { description: '已关闭' },
        401: errorResponse('没有会话或会话已失效'),
        403: errorResponse('需要再次验证身份'),
    },
});

const eventSwitches = Object.fromEntries(NOTIFY_CATEGORIES.map((key) => [key, z.boolean()])) as {
    [K in (typeof NOTIFY_CATEGORIES)[number]]: z.ZodBoolean;
};

const NotificationEventsSchema = z.object(eventSwitches).openapi('NotificationEvents', {
    description:
        '六类事件各自的开关：budget 每日预算，storage 数据库和附件存储的预警线，backup 定期备份，' +
        'share_breaker 分享熔断，new_device 新设备登录，security 改主密码、重置、各种锁定',
});

const NotificationStatusSchema = z
    .object({
        configured: z.boolean().openapi({
            description: '部署里配好了发信：MAILER 绑定、NOTIFY_FROM 和 NOTIFY_TO 都在。没配好时不发任何邮件',
        }),
        from: z.string().nullable().openapi({ description: '发件地址。没配好时为 null' }),
        to: z.string().nullable().openapi({ description: '收件地址，在部署配置里固定，应用里不能改' }),
        events: NotificationEventsSchema,
        daily_max: z.int().openapi({ description: '所有通知合计每天最多几封' }),
        ranges: z.object({ daily_max: RangeSchema }),
        today: z
            .object({
                sent: z.int().openapi({ description: '今天（UTC）发出的，含测试邮件' }),
                skipped: z.int().openapi({ description: '因为到了上限没有发出的' }),
            })
            .openapi('NotificationCounters'),
        last_failure: z
            .object({
                at: TimestampSchema,
                kind: z.string().openapi({ description: '哪一种通知' }),
                error: z.string().openapi({ description: 'Cloudflare 给的原因，邮箱地址已隐去' }),
            })
            .nullable()
            .openapi({ description: '最近一次发信失败。之后成功发出过就是 null' }),
    })
    .openapi('NotificationStatus');

const NotificationPatchSchema = z
    .object({
        events: NotificationEventsSchema.partial().optional(),
        daily_max: z.int().optional(),
    })
    .openapi('NotificationPatch');

const getNotifications = createRoute({
    method: 'get',
    path: '/api/v1/instance/notifications',
    operationId: 'getNotifications',
    tags: ['instance'],
    summary: '邮件通知的设置和今天的发信情况',
    middleware: [requireSession] as const,
    responses: {
        200: { description: '邮件通知', content: { 'application/json': { schema: NotificationStatusSchema } } },
        401: errorResponse('没有会话或会话已失效'),
    },
});

const patchNotifications = createRoute({
    method: 'patch',
    path: '/api/v1/instance/notifications',
    operationId: 'updateNotifications',
    tags: ['instance'],
    summary: '修改邮件通知的开关和每日上限',
    description: '只需提交要修改的项。需要最近再次验证过身份：偷到会话的人不能悄悄关掉安全提醒。',
    middleware: [requireReauth] as const,
    request: { body: json(NotificationPatchSchema) },
    responses: {
        200: { description: '修改后的设置', content: { 'application/json': { schema: NotificationStatusSchema } } },
        400: errorResponse('上限超出了可设范围'),
        401: errorResponse('没有会话或会话已失效'),
        403: errorResponse('需要再次验证身份'),
    },
});

const testNotification = createRoute({
    method: 'post',
    path: '/api/v1/instance/notifications/test',
    operationId: 'sendTestEmail',
    tags: ['instance'],
    summary: '发一封测试邮件',
    description: '计入每日上限。发不出去时返回 502，错误信息里是 Cloudflare 给的原因。',
    middleware: [requireSession] as const,
    responses: {
        204: { description: '已发出' },
        401: errorResponse('没有会话或会话已失效'),
        429: errorResponse('今天的通知已达上限（email_limit_reached）'),
        502: errorResponse('发信失败（email_failed）'),
        503: errorResponse('部署里没有配好发信（not_configured）'),
    },
});

const toNotificationJson = (status: NotificationStatus) => ({
    configured: status.configured,
    from: status.from,
    to: status.to,
    events: status.settings.events,
    daily_max: status.settings.daily_max,
    ranges: status.ranges,
    today: {
        sent: status.today.emails_sent,
        skipped: status.today.emails_skipped,
    },
    last_failure: status.lastFailure,
});

export function registerInstanceRoutes(app: OpenAPIHono<AppEnv>): void {
    app.openapi(getNotifications, async (c) => c.json(toNotificationJson(await c.var.services.notify.status()), 200));

    app.openapi(patchNotifications, async (c) =>
        c.json(toNotificationJson(await c.var.services.notify.update(c.req.valid('json'))), 200),
    );

    app.openapi(testNotification, async (c) => {
        await c.var.services.notify.sendTest();
        return c.body(null, 204);
    });

    app.openapi(getTurnstile, async (c) => {
        const siteKey = await c.var.services.humanCheck.siteKey();
        return c.json({ enabled: siteKey !== null, site_key: siteKey }, 200);
    });

    app.openapi(putTurnstile, async (c) => {
        const body = c.req.valid('json');
        await c.var.services.humanCheck.enable(
            { siteKey: body.site_key, secretKey: body.secret_key, token: body.turnstile_token },
            { ip: clientIp(c.req.raw), hostname: new URL(c.req.url).hostname, action: 'settings' },
        );
        return c.json({ enabled: true, site_key: body.site_key }, 200);
    });

    app.openapi(deleteTurnstile, async (c) => {
        await c.var.services.humanCheck.disable();
        return c.body(null, 204);
    });

    app.openapi(getUsage, async (c) => {
        const { instance, shares } = c.var.services;
        const { max_active_shares, ...usage } = await instance.getUsage();
        return c.json({ ...usage, shares: { active: await shares.activeCount(), max_active: max_active_shares } }, 200);
    });

    app.openapi(getSettings, async (c) => c.json(await c.var.services.instance.getSettings(), 200));

    app.openapi(patchSettings, async (c) =>
        c.json(await c.var.services.instance.updateSettings(c.req.valid('json')), 200),
    );

    app.openapi(putOrigin, async (c) => {
        const origin = await c.var.services.instance.updateCanonicalOrigin(c.req.valid('json').origin);
        return c.json({ canonical_origin: origin }, 200);
    });
}
