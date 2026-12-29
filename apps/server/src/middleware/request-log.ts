import { createMiddleware } from 'hono/factory';
import { routePath } from 'hono/route';
import type { AppEnv } from '../env';

/** 每个请求一条的日志（docs/16-deployment.md 第 10 节） */
export interface RequestLogEntry {
    message: 'request';
    method: string;
    /** 路由模板，比如 /api/v1/public/shares/:id。不记原始路径：分享 id 在路径里。没有匹配到接口时是 /api/* */
    route: string;
    status: number;
    ms: number;
    rows_read: number;
    rows_written: number;
}

export type RequestLogger = (entry: RequestLogEntry) => void;

/** Workers Logs 会把对象的字段拆开索引，可以按 route、status 查询 */
export const consoleRequestLogger: RequestLogger = (entry) => console.log(entry);

/**
 * 请求结束后记一条日志。Cloudflare 自动写的调用日志会记下完整的地址，所以在 wrangler.jsonc 里关掉了，由这里代替。
 * 处理过程中抛出的错误已经被应用的错误处理换成了响应，这里拿到的状态码就是实际返回的。
 */
export function requestLog(log: RequestLogger) {
    return createMiddleware<AppEnv>(async (c, next) => {
        const started = Date.now();
        try {
            await next();
        } finally {
            const { meter } = c.var.services.db;
            log({
                message: 'request',
                method: c.req.method,
                route: routePath(c, -1),
                status: c.res.status,
                ms: Date.now() - started,
                rows_read: meter.rowsRead,
                rows_written: meter.rowsWritten,
            });
        }
    });
}
