// 使用偏好：默认笔记类型、外部媒体的加载策略、文件夹和笔记的排序方式、笔记本的标题、编辑区的底部留白。
// 所有设备共用，登录后随时可改，不需要再次验证。例外：放宽保护的两项（关掉或调长自动锁屏、调长网页会话的闲置时长）
// 要求最近再次验证过，免得拿着复制走的会话 cookie 的人先把保护关掉（2026-12-08 安全自查，docs/07-auth.md 第 6 节）。
import { createRoute, type OpenAPIHono, z } from '@hono/zod-openapi';
import type { AppEnv } from '../env';
import { AppError } from '../errors';
import { requireSession } from '../middleware/session';
import {
    APP_TITLE,
    AUTO_LOCK_MS,
    EDITOR_END_SPACE,
    isValidShortcut,
    LOCK_SHORTCUT,
    PREFERENCES,
    type Preferences,
    WEB_SESSION_IDLE_MS,
} from '../settings';
import { errorResponse } from './schemas';

const ExternalMediaPolicySchema = z.enum(PREFERENCES.external_media_normal.values).openapi('ExternalMediaPolicy', {
    description:
        'always：始终加载。click：点击后加载。proxy：安全加载，图片由实例代取，视频和音频点击后直连。never：不加载',
});
const VaultExternalMediaPolicySchema = z
    .enum(PREFERENCES.external_media_vault.values)
    .openapi('VaultExternalMediaPolicy', { description: 'always：始终加载。click：点击后加载。never：不加载' });

const PreferencesSchema = z
    .object({
        default_note_format: z
            .enum(PREFERENCES.default_note_format.values)
            .openapi({ description: '新建笔记时默认用哪种类型' }),
        external_media_normal: ExternalMediaPolicySchema,
        external_media_vault: VaultExternalMediaPolicySchema,
        folder_sort: z.enum(PREFERENCES.folder_sort.values).openapi('FolderSort', {
            description: '文件夹怎么排。manual 是手动拖出来的顺序；其余按名称、创建时间、修改时间，升序或降序',
        }),
        note_sort: z.enum(PREFERENCES.note_sort.values).openapi('NoteSort', {
            description: '笔记怎么排：按修改时间、创建时间或标题。置顶的始终在前面',
        }),
        app_title: z
            .string()
            .max(APP_TITLE.maxChars * 4)
            .openapi({
                description: `笔记本的标题，显示在界面顶部和浏览器的标签页上（登录之后）。最多 ${APP_TITLE.maxChars} 个字符；提交空串恢复为默认的 ${APP_TITLE.default}`,
            }),
        language: z.enum(PREFERENCES.language.values).openapi('Language', {
            description: '界面和邮件通知的语言：zh-CN 是简体中文，en 是英文',
        }),
        auto_lock: z.enum(PREFERENCES.auto_lock.values).openapi('AutoLock', {
            description: '闲置多久自动锁屏：off 是不自动锁；1m、5m、10m、15m、30m、1h',
        }),
        web_session_idle: z.enum(PREFERENCES.web_session_idle.values).openapi('WebSessionIdle', {
            description:
                '网页的会话闲置多久要重新登录：1h、6h、12h、1d、3d、7d。按这个会话最后一次请求算，锁屏期间的请求不算；' +
                '改短了对已经登录的网页会话立即生效。App 的会话不受它管',
        }),
        lock_shortcut: z
            .string()
            .max(LOCK_SHORTCUT.maxChars)
            .refine((value) => value === '' || isValidShortcut(value), { message: 'Malformed shortcut' })
            .openapi({
                description:
                    '锁屏的快捷键，例如 Mod+Shift+L：修饰键按 Mod、Alt、Shift 的顺序，再加一个大写字母、数字或 F1–F12。' +
                    `Mod 在 macOS 上是 Command，别的系统上是 Ctrl。提交空串恢复为默认的 ${LOCK_SHORTCUT.default}`,
            }),
        // 1.1 起才有（契约里是可选的：新的客户端连旧的实例时拿不到，按默认值处理）。服务端返回时总是带上
        time_display: z.enum(PREFERENCES.time_display.values).optional().openapi('TimeDisplay', {
            description:
                '界面上的具体时间按哪里的时间显示：local 是设备的时区（默认），utc 是协调世界时。只管显示，接口里的时间都是 Unix 毫秒',
        }),
        editor_end_space_enabled: z
            .boolean()
            .optional()
            .openapi({
                description: `编辑区底部留白的开关，默认开（${EDITOR_END_SPACE.enabled}）。关掉时滚到最后一行就停，数值留着`,
            }),
        editor_end_space: z
            .number()
            .int()
            .min(EDITOR_END_SPACE.min)
            .max(EDITOR_END_SPACE.max)
            .multipleOf(EDITOR_END_SPACE.step)
            .optional()
            .openapi({
                description:
                    `编辑区底部留白占可见高度的百分之几：${EDITOR_END_SPACE.min} 到 ${EDITOR_END_SPACE.max}，` +
                    `按 ${EDITOR_END_SPACE.step} 调，默认 ${EDITOR_END_SPACE.default}。写到最后时最后一行可以往上滚，不必贴着底边`,
            }),
    })
    .openapi('Preferences', {
        description:
            'external_media_normal 是普通笔记里的外部图片和媒体的加载方式，external_media_vault 是私密笔记本里的，两者分别设置。' +
            '排序在客户端进行；在同一个列表里文件夹始终排在笔记前面',
    });

const getPreferences = createRoute({
    method: 'get',
    path: '/api/v1/preferences',
    operationId: 'getPreferences',
    tags: ['instance'],
    summary: '使用偏好',
    middleware: [requireSession] as const,
    responses: {
        200: { description: '偏好', content: { 'application/json': { schema: PreferencesSchema } } },
        401: errorResponse('没有会话或会话已失效'),
    },
});

const patchPreferences = createRoute({
    method: 'patch',
    path: '/api/v1/preferences',
    operationId: 'updatePreferences',
    tags: ['instance'],
    summary: '修改使用偏好',
    description: '只需提交要修改的项。',
    middleware: [requireSession] as const,
    request: {
        body: {
            content: {
                'application/json': { schema: PreferencesSchema.partial().openapi('PreferencesPatch') },
            },
            required: true,
        },
    },
    responses: {
        200: { description: '修改后的偏好', content: { 'application/json': { schema: PreferencesSchema } } },
        400: errorResponse('参数不合法'),
        401: errorResponse('没有会话或会话已失效'),
        403: errorResponse('放宽自动锁屏或网页会话的闲置时长，要先再次验证（reauth_required）'),
        503: errorResponse('写保护中'),
    },
});

/** 自动锁屏的时长：关着（0）算无限长 */
const autoLockSpan = (value: Preferences['auto_lock']): number => AUTO_LOCK_MS[value] || Number.POSITIVE_INFINITY;

/** 这次修改有没有放宽保护：自动锁屏关掉或调长，网页会话的闲置时长调长 */
export function loosensProtection(
    current: Pick<Preferences, 'auto_lock' | 'web_session_idle'>,
    patch: Partial<Pick<Preferences, 'auto_lock' | 'web_session_idle'>>,
): boolean {
    if (patch.auto_lock !== undefined && autoLockSpan(patch.auto_lock) > autoLockSpan(current.auto_lock)) return true;
    return (
        patch.web_session_idle !== undefined &&
        WEB_SESSION_IDLE_MS[patch.web_session_idle] > WEB_SESSION_IDLE_MS[current.web_session_idle]
    );
}

export function registerPreferenceRoutes(app: OpenAPIHono<AppEnv>): void {
    app.openapi(getPreferences, async (c) => c.json(await c.var.services.instance.getPreferences(), 200));

    app.openapi(patchPreferences, async (c) => {
        const patch = c.req.valid('json');
        if (patch.auto_lock !== undefined || patch.web_session_idle !== undefined) {
            const current = await c.var.services.instance.getPreferences();
            if (loosensProtection(current, patch) && !c.var.services.auth.isRecentlyReauthenticated(c.var.session!)) {
                throw new AppError(403, 'reauth_required', 'Re-authentication required');
            }
        }
        const preferences = await c.var.services.instance.updatePreferences(patch);
        // 网页会话的闲置时长改了：已经登录的网页会话按新时长重算，立即生效（docs/07-auth.md 第 4 节）
        if (patch.web_session_idle !== undefined) await c.var.services.auth.applyWebSessionIdle();
        // 自动锁屏的设置改了：网页会话从现在起算闲置（关着时网页不报操作，docs/07-auth.md 第 6.1 节）
        if (patch.auto_lock !== undefined) await c.var.services.auth.applyAutoLock();
        return c.json(preferences, 200);
    });
}
