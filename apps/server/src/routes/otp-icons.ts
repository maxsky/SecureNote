// 验证码器的图标包（M13 阶段 7，docs/10-api.md 第 2.9 节、docs/20-otp-authenticator-plan.md 第 7 节）。
// 只下整包、从不按网站单个取：上游和实例都不知道主人用了哪些网站。只认 App 的会话，不要求验证码器解锁（包是公开的）。
import { createRoute, type OpenAPIHono, z } from '@hono/zod-openapi';
import type { AppEnv } from '../env';
import { requireAppSession } from '../middleware/session';
import { errorResponse } from './schemas';

const tags = ['otp'];

const OtpIconPackSchema = z
    .object({
        id: z.string().openapi({ description: '包的 id，下载地址和条目的图标字段（`<图标包>:<名字>`）里用' }),
        name: z.string().openapi({ description: '给人看的名字' }),
        version: z.string(),
        format: z.string().openapi({
            description: '格式：aegis（zip，带 pack.json）、simple-icons（npm 的 tgz）。不认识的格式跳过',
        }),
        size: z.int().min(0).openapi({ description: '字节数' }),
        sha256: z
            .string()
            .regex(/^[0-9a-f]{64}$/)
            .openapi({ description: '整个文件的 SHA-256，十六进制小写。App 下载后核对，对不上不用' }),
    })
    .openapi('OtpIconPack');

const OtpIconPacksSchema = z
    .object({
        packs: z.array(OtpIconPackSchema).openapi({ description: '按匹配的先后排：前面的包里有的，不再看后面的' }),
    })
    .openapi('OtpIconPacks');

const listPacks = createRoute({
    method: 'get',
    path: '/api/v1/otp/icons',
    operationId: 'listOtpIconPacks',
    tags,
    summary: '图标包的版本',
    description:
        '这个实例钉住的图标包：版本、大小、SHA-256 写在服务端的代码里，随发布更新。App 和本机缓存的比较，变了才重新下载。',
    middleware: [requireAppSession] as const,
    responses: {
        200: { description: '图标包', content: { 'application/json': { schema: OtpIconPacksSchema } } },
        401: errorResponse('没有会话或会话已失效'),
        403: errorResponse('不是 App 的会话（app_only）'),
    },
});

const getPack = createRoute({
    method: 'get',
    path: '/api/v1/otp/icons/{id}',
    operationId: 'getOtpIconPack',
    tags,
    summary: '下载一个图标包',
    description:
        '实例从上游取来原样流给 App，不改内容、不算哈希（免费计划的 CPU 额度不够），App 按 GET /otp/icons 给的 SHA-256 核对。',
    middleware: [requireAppSession] as const,
    request: { params: z.object({ id: z.string().min(1).max(64) }) },
    responses: {
        200: {
            description: '上游的原始文件',
            content: { 'application/octet-stream': { schema: z.string().openapi({ format: 'binary' }) } },
        },
        401: errorResponse('没有会话或会话已失效'),
        403: errorResponse('不是 App 的会话（app_only）'),
        404: errorResponse('没有这个图标包'),
        502: errorResponse('上游取不到，或者长度不对（icon_pack_unavailable）'),
    },
});

export function registerOtpIconRoutes(app: OpenAPIHono<AppEnv>): void {
    app.openapi(listPacks, (c) =>
        c.json(
            {
                packs: c.var.services.otpIcons.list().map(({ id, name, version, format, size, sha256 }) => ({
                    id,
                    name,
                    version,
                    format,
                    size,
                    sha256,
                })),
            },
            200,
        ),
    );

    app.openapi(getPack, async (c) => {
        const { pack, body } = await c.var.services.otpIcons.open(c.req.valid('param').id);
        return new Response(body, {
            status: 200,
            headers: {
                'Content-Type': 'application/octet-stream',
                'Content-Length': String(pack.size),
            },
        });
    });
}
