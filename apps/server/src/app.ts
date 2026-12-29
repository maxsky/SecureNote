import { OpenAPIHono } from '@hono/zod-openapi';
import { bodyLimit } from 'hono/body-limit';
import { secureHeaders } from 'hono/secure-headers';
import { CONTENT_LIMITS } from './config';
import { createServices, loopbackOf } from './container';
import type { AppEnv } from './env';
import { AppError, errorBody } from './errors';
import { type Clock, secondsUntilNextUtcDay, systemClock } from './infra/clock';
import { d1DailyLimit } from './infra/database';
import type { ImageCache } from './infra/image-cache';
import type { JsonCache } from './infra/json-cache';
import { enforceCanonicalOrigin, enforceWriteProtection, trackUsage } from './middleware/guards';
import { consoleRequestLogger, type RequestLogger, requestLog } from './middleware/request-log';
import { resolveSession } from './middleware/session';
import { registerRoutes } from './routes';
import { isFilePath, isUploadPath } from './routes/attachments';
import { isExternalImagePath } from './routes/external-images';
import { isShareFilePath, PUBLIC_PREFIX } from './routes/shares';
import { Runtime } from './runtime';
import { REPORTED_VERSION, SERVER_VERSION } from './version';

export const OPENAPI_INFO = {
    openapi: '3.1.0',
    info: {
        title: 'SecureNote API',
        version: SERVER_VERSION,
        description: 'SecureNote 的接口契约。Web 和 App 的接口客户端都由这份文档生成。',
    },
} as const;

export interface AppOptions {
    /** 测试时注入一个可控的时钟 */
    clock?: Clock;
    /** 跨请求的内存状态。不传则新建一份；测试里可以传入自己配置的 */
    runtime?: Runtime;
    /** 向外发请求用的函数。只有分享熔断调用 Cloudflare 的接口时用到；测试里换成假的 */
    outbound?: typeof fetch;
    /** 跨 Worker 实例的缓存（检查更新的结果）。不传则用 Cache API */
    cache?: JsonCache;
    /** 代取的外部图片的缓存，测试里换成放在内存里的 */
    images?: ImageCache;
    /** 调用自己的入口。不传则从执行上下文里取（ctx.exports）；测试里没有执行上下文，要测分段调用时传一个假的 */
    loopback?: Fetcher;
    /** 在正式路由之后追加路由。测试用它加占位接口；应用处理过请求之后就不能再加路由了 */
    extend?: (app: OpenAPIHono<AppEnv>) => void;
    /** 每个请求一条的日志写到哪里。默认 console.log；测试里换成收集起来或者丢掉 */
    log?: RequestLogger;
}

/**
 * 组装应用：中间件、路由、错误处理。
 * 不依赖运行环境，导出契约的脚本和测试都直接调用它。
 */
export function buildApp(options: AppOptions = {}): OpenAPIHono<AppEnv> {
    const runtime = options.runtime ?? new Runtime();

    const app = new OpenAPIHono<AppEnv>({
        // 参数校验失败时，返回项目统一的错误格式，而不是框架默认的格式
        defaultHook: (result, c) => {
            if (!result.success) {
                return c.json(
                    errorBody('invalid_request', 'Invalid request parameters', {
                        issues: result.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
                    }),
                    400,
                );
            }
        },
    });

    // 中间件的顺序有讲究：先组装依赖，再套上用量统计（它要包住后面的一切），然后才是各道检查
    app.use('/api/*', async (c, next) => {
        let ctx: { readonly exports?: unknown } | undefined;
        try {
            ctx = c.executionCtx;
        } catch {
            // 没有执行上下文（测试里直接调用应用时）
        }
        const loopback = options.loopback ?? loopbackOf(ctx);
        c.set(
            'services',
            createServices(c.env, runtime, options.clock, options.outbound, loopback, options.cache, options.images),
        );
        try {
            await next();
        } finally {
            // 这个请求排进来的通知邮件在响应发出之后再发；没有执行上下文时（测试里）等它发完
            const sending = c.var.services.notify.drain();
            let deferred = false;
            try {
                c.executionCtx.waitUntil(sending);
                deferred = true;
            } catch {
                // 没有执行上下文
            }
            if (!deferred) await sending;
        }
        // 前端发现它与自己构建时的版本不同，就提示刷新
        c.header('X-App-Version', REPORTED_VERSION);
        // 接口的响应不缓存。附件的文件除外，它自己声明了只允许浏览器本地缓存
        if (!c.res.headers.has('Cache-Control')) c.header('Cache-Control', 'no-store');
        // 访客用的接口：不让搜索引擎收录（docs/12-sharing.md 第 7.1 节）
        if (c.req.path.startsWith(PUBLIC_PREFIX)) c.header('X-Robots-Tag', 'noindex, nofollow');
    });

    // 每个请求一条日志，只记路由模板，不记原始路径（docs/16-deployment.md 第 10 节）
    app.use('/api/*', requestLog(options.log ?? consoleRequestLogger));

    // 接口响应的安全响应头。页面的响应头由静态资源的 _headers 文件设置，Worker 的响应不会带上它，所以这里要单独设
    // 附件的文件和代取的图片是例外：它们要带 sandbox 的内容安全策略，响应头由它们自己设置（docs/11-attachments.md 第 3.1 节）
    const apiHeaders = secureHeaders({
        contentSecurityPolicy: { defaultSrc: ["'none'"], frameAncestors: ["'none'"] },
        referrerPolicy: 'no-referrer',
        xFrameOptions: 'DENY',
        crossOriginResourcePolicy: 'same-origin',
    });
    app.use('/api/*', (c, next) =>
        isFilePath(c.req.path) || isShareFilePath(c.req.path) || isExternalImagePath(c.req.path)
            ? next()
            : apiHeaders(c, next),
    );

    // JSON 请求体的大小上限（docs/10-api.md 第 3 节）。正文的上限由 CPU 决定，更大的请求不值得解析
    // 上传附件的请求体是文件本身，不受这个上限约束：它们按初始化时声明的大小逐个核对
    const jsonBodyLimit = bodyLimit({
        maxSize: CONTENT_LIMITS.requestBodyBytes,
        onError: (c) =>
            c.json(
                errorBody('too_large', 'Request body too large', { max_bytes: CONTENT_LIMITS.requestBodyBytes }),
                413,
            ),
    });
    app.use('/api/*', (c, next) => (isUploadPath(c.req.method, c.req.path) ? next() : jsonBodyLimit(c, next)));

    app.use('/api/*', trackUsage(runtime));
    app.use('/api/*', enforceCanonicalOrigin);
    app.use('/api/*', resolveSession);
    app.use('/api/*', enforceWriteProtection);

    registerRoutes(app);
    options.extend?.(app);

    // /api 下的未知路径返回 JSON 的 404，不回退到前端页面。错误码和「数据不存在」的 not_found 分开：
    // 客户端遇到它，说明实例的版本比自己旧（docs/10-api.md 第 1.1 节）
    app.notFound((c) => c.json(errorBody('unknown_endpoint', 'No such endpoint'), 404));

    app.onError((err, c) => {
        if (err instanceof AppError) {
            const retryAfter = err.details?.retry_after;
            if (typeof retryAfter === 'number') c.header('Retry-After', String(retryAfter));
            return c.json(err.toBody(), err.status);
        }
        // Cloudflare 的 D1 当日额度用完了：所有查询（或所有写入）都会失败，到 00:00 UTC 才恢复。
        // 告诉客户端恢复时间，界面据此给出提示、改动先留在本地草稿（docs/03-quota-budget.md 第 6 节）
        const limit = d1DailyLimit(err);
        if (limit !== null) {
            const retryAfter = secondsUntilNextUtcDay((options.clock ?? systemClock).now());
            console.error('d1 daily limit reached', limit);
            c.header('Retry-After', String(retryAfter));
            return c.json(
                errorBody('quota_exhausted', "Cloudflare's daily D1 limit is used up until 00:00 UTC", {
                    retry_after: retryAfter,
                    limit,
                }),
                503,
            );
        }
        // 日志里只记错误本身，不记请求数据（docs/16-deployment.md 第 10 节）
        console.error('unhandled', err instanceof Error ? `${err.name}: ${err.message}` : 'unknown error');
        return c.json(errorBody('internal_error', 'Internal server error'), 500);
    });

    return app;
}
