// 代取外部图片（docs/10-api.md 第 2.11 节，D50）。只给登录了的主人用，分享页的访客用不了。
import { createRoute, type OpenAPIHono, z } from '@hono/zod-openapi';
import type { AppEnv } from '../env';
import { requireRequestBudget } from '../middleware/guards';
import { requireSession } from '../middleware/session';
import { EXTERNAL_IMAGE } from '../services/external-image.service';
import { errorResponse } from './schemas';

const PATH = '/api/v1/external-images';

const getExternalImage = createRoute({
    method: 'get',
    path: PATH,
    operationId: 'getExternalImage',
    tags: ['external-images'],
    summary: '代取一张外部图片',
    description:
        '实例替主人向图床取，图床看不到主人的 IP（会看到实例的域名）。只用在普通笔记上，偏好 `external_media_normal` 是 `proxy` 时。' +
        `单张最大 ${EXTERNAL_IMAGE.maxBytes / 1024 / 1024} MB，类型按文件头核对。`,
    middleware: [requireSession, requireRequestBudget] as const,
    request: {
        query: z.object({
            url: z.string().min(1).max(8192).openapi({ description: '图片的地址，要 https，不收 IP 和实例自己的域名' }),
        }),
    },
    responses: {
        200: {
            description: '图片',
            content: { 'image/*': { schema: z.string().openapi({ format: 'binary' }) } },
        },
        400: errorResponse('地址不合格'),
        401: errorResponse('没有会话或会话已失效'),
        502: errorResponse('图床取不到，或者内容不合格（external_image_unavailable）'),
        503: errorResponse('今日的请求额度已用完（budget_exhausted）'),
    },
});

/** 图片的响应头由下面自己设置，不用接口统一的那一套 */
export const isExternalImagePath = (path: string): boolean => path === PATH;

export function registerExternalImageRoutes(app: OpenAPIHono<AppEnv>): void {
    app.openapi(getExternalImage, async (c) => {
        // 主机名和规范源不一致的请求在前面就拒绝了，这里拿到的就是实例自己的域名
        const ownHost = new URL(c.req.url).hostname;
        const image = await c.var.services.externalImages.open(c.req.valid('query').url, ownHost);
        try {
            c.executionCtx.waitUntil(image.stored);
        } catch {
            // 没有执行上下文（测试里直接调用应用时）：写缓存自己会做完，它不抛错
        }
        return new Response(image.body, {
            headers: {
                'Content-Type': image.type,
                'Content-Disposition': 'inline',
                'Cache-Control': `private, max-age=${EXTERNAL_IMAGE.cacheSeconds}`,
                // 直接打开代取地址时，SVG 里的脚本跑不起来
                'Content-Security-Policy': "sandbox; default-src 'none'; img-src data:; style-src 'unsafe-inline'",
                'X-Content-Type-Options': 'nosniff',
                'Cross-Origin-Resource-Policy': 'same-origin',
                'Referrer-Policy': 'no-referrer',
            },
        });
    });
}
