// App 检查更新（docs/10-api.md 第 2.10 节）。只认 App 的会话：网页用不到，也不让实例替别人下载。
import { createRoute, type OpenAPIHono, z } from '@hono/zod-openapi';
import type { AppEnv } from '../env';
import { requireAppSession } from '../middleware/session';
import { RELEASE_TAG, UPDATE_CHANNELS } from '../services/app-version';
import { errorResponse } from './schemas';

const tags = ['app-update'];

const AppReleaseSchema = z
    .object({
        tag: z.string().openapi({ description: '发布的标签，下载地址里用' }),
        version: z.string(),
        build: z.int().openapi({ description: 'Android 的 versionCode' }),
        date: z.string().openapi({ description: '发布日期，YYYY-MM-DD' }),
        min_sdk: z.int().openapi({ description: '最低的 Android API 级别' }),
        size: z.int().openapi({ description: '安装包的字节数' }),
        sha256: z.string().openapi({ description: '安装包的 SHA-256，十六进制小写。App 下载后核对' }),
        notes: z
            .object({ zh: z.array(z.string()), en: z.array(z.string()) })
            .openapi({ description: '更新说明，一条一项。没有时是空数组' }),
    })
    .openapi('AppRelease');

const AppUpdateSchema = z
    .object({
        // 不用 .nullable()：导出时它把 null 并进 AppRelease 自己的类型，引用它的地方看不出可以为 null
        release: z
            .union([AppReleaseSchema, z.null()])
            .openapi({ description: '这个渠道里最高的版本，一个都没有时为 null' }),
    })
    .openapi('AppUpdate');

const sessionErrors = {
    401: errorResponse('没有会话或会话已失效'),
    403: errorResponse('不是 App 的会话（app_only）'),
};

const getAppUpdate = createRoute({
    method: 'get',
    path: '/api/v1/app-update',
    operationId: 'getAppUpdate',
    tags,
    summary: '官方发布的最高版本',
    description: '实例替 App 看 GitHub 的发布页，结果缓存 1 小时。是不是比手上的新由 App 自己比。',
    middleware: [requireAppSession] as const,
    request: {
        query: z.object({
            channel: z.enum(UPDATE_CHANNELS).openapi({ description: 'stable 只看正式版，beta 连同 beta 和 rc 一起看' }),
        }),
    },
    responses: {
        200: { description: '最高的版本', content: { 'application/json': { schema: AppUpdateSchema } } },
        400: errorResponse('渠道不对'),
        ...sessionErrors,
        502: errorResponse('上游取不到，或者内容不合格（app_update_unavailable）'),
    },
});

const downloadAppUpdate = createRoute({
    method: 'get',
    path: '/api/v1/app-update/{tag}/apk',
    operationId: 'downloadAppUpdate',
    tags,
    summary: '下载一个版本的安装包',
    description:
        '实例从 GitHub 的发布页取来原样流给 App，不改内容、不算哈希，App 自己核对。' +
        '支持 `Range: bytes=N-`（断点续传），别的写法当没有。',
    middleware: [requireAppSession] as const,
    request: { params: z.object({ tag: z.string().regex(RELEASE_TAG) }) },
    responses: {
        200: {
            description: '整个安装包',
            content: {
                'application/vnd.android.package-archive': { schema: z.string().openapi({ format: 'binary' }) },
            },
        },
        206: { description: '请求了 Range 时：从那里到结尾' },
        400: errorResponse('标签不合格'),
        ...sessionErrors,
        404: errorResponse('没有这个版本'),
        416: errorResponse('请求的范围超出了文件大小'),
        502: errorResponse('上游取不到，或者内容对不上（app_update_unavailable）'),
    },
});

export function registerAppUpdateRoutes(app: OpenAPIHono<AppEnv>): void {
    app.openapi(getAppUpdate, async (c) => {
        const manifest = await c.var.services.appUpdate.latest(c.req.valid('query').channel);
        if (!manifest) return c.json({ release: null }, 200);
        const { tag, version, build, date, minSdk, notes } = manifest;
        const { size, sha256 } = manifest.package;
        return c.json({ release: { tag, version, build, date, min_sdk: minSdk, size, sha256, notes } }, 200);
    });

    app.openapi(downloadAppUpdate, async (c) => {
        const file = await c.var.services.appUpdate.open(c.req.valid('param').tag, c.req.header('range'));
        return new Response(file.body, {
            status: file.status,
            headers: {
                'Content-Type': 'application/vnd.android.package-archive',
                'Content-Length': String(file.length),
                'Accept-Ranges': 'bytes',
                'Cache-Control': 'no-store',
                ...(file.contentRange === null ? {} : { 'Content-Range': file.contentRange }),
            },
        });
    });
}
