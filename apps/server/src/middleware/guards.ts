// 作用于全部接口的几道检查：规范源、写保护、用量统计。
import { createMiddleware } from 'hono/factory';
import type { AppEnv } from '../env';
import { AppError } from '../errors';
import { utcDay } from '../infra/clock';
import type { Runtime, UsageStore } from '../runtime';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/** 实例未认领、或者请求来自别的入口时也必须能访问的接口。 */
const ORIGIN_CHECK_EXEMPT = new Set(['/api/v1/meta']);

/**
 * 规范源检查（docs/07-auth.md 第 11 节）。
 * 同一个 Worker 可能同时能从 workers.dev、预览地址和自定义域名访问，
 * 而会话 cookie、跨站防护和以后的 Passkey 都依赖「只有一个确定的地址」。
 * 认领之后，主机名与规范源不一致的请求一律拒绝。meta 接口除外，前端靠它得知该跳到哪里。
 */
export const enforceCanonicalOrigin = createMiddleware<AppEnv>(async (c, next) => {
    if (!ORIGIN_CHECK_EXEMPT.has(c.req.path)) {
        const instance = await c.var.services.instance.getCached();
        if (instance && new URL(c.req.url).origin !== instance.canonical_origin) {
            throw new AppError(421, 'wrong_origin', "Use the instance's canonical address", {
                canonical_origin: instance.canonical_origin,
            });
        }
    }
    await next();
});

/**
 * 写保护期间仍然允许的写入：认领、重置主密码、登录与会话、修改限额设置、撤销分享（docs/03-quota-budget.md 第 7.3 节）。
 * 主人需要能登录进来（包括忘了密码时重置），并且能把预算临时调高。
 * 私密笔记本的解锁与上锁也在其中：写保护期间读取照常，而读私密笔记本先要解锁。
 */
const WRITE_PROTECTION_EXEMPT_PREFIXES = [
    '/api/v1/setup',
    '/api/v1/recover',
    '/api/v1/auth/',
    '/api/v1/sessions',
    '/api/v1/instance/',
    '/api/v1/vault/unlock',
    '/api/v1/vault/lock',
    // 验证码器同理：解锁、上锁、取回恢复密钥槽只改会话行和失败计数（docs/07-auth.md 第 12 节）
    '/api/v1/otp/unlock',
    '/api/v1/otp/lock',
    '/api/v1/otp/recovery',
    // 撤销分享：链接泄露了要能立刻收回，不能因为当天的写入预算用完而做不了
    '/api/v1/shares',
    // 访客提交分享的访问密码。它不写数据库
    '/api/v1/public/',
];

/**
 * 每日写入行预算用完后，拒绝数据写入，读取照常。
 * 这样做是为了不撞上 Cloudflare 的硬上限：撞上之后当天所有查询（包括读）都会报错。
 */
export const enforceWriteProtection = createMiddleware<AppEnv>(async (c, next) => {
    const exempt = WRITE_PROTECTION_EXEMPT_PREFIXES.some((prefix) => c.req.path.startsWith(prefix));
    if (!SAFE_METHODS.has(c.req.method) && !exempt) {
        await c.var.services.instance.assertWritable();
    }
    await next();
});

/**
 * 每日预算用完后暂停的非核心接口：搜索、同步探测、缩略图（docs/03-quota-budget.md 第 7.3 节）。
 * 放在 requireSession 之后：没登录的请求先得到 401。
 */
export const requireRequestBudget = createMiddleware<AppEnv>(async (c, next) => {
    await c.var.services.instance.assertBudget({ rowsRead: false });
    await next();
});

/** 同上，另外读取行预算用完时也暂停。给搜索用：它每次都要扫一遍全部笔记的正文。 */
export const requireReadBudget = createMiddleware<AppEnv>(async (c, next) => {
    await c.var.services.instance.assertBudget({ rowsRead: true });
    await next();
});

/**
 * 用量统计：请求结束后，把这个请求的请求数和读写行数记到内存里，并在需要时落库。
 * 落库不阻塞响应：有执行上下文时交给 waitUntil；没有时（测试里）直接等它完成。
 */
export function trackUsage(runtime: Runtime) {
    return createMiddleware<AppEnv>(async (c, next) => {
        try {
            await next();
        } finally {
            const { clock, db, usageStore, shares } = c.var.services;
            const now = clock.now();
            runtime.usage.record(utcDay(now), {
                requests: 1,
                rowsRead: db.meter.rowsRead,
                rowsWritten: db.meter.rowsWritten,
            });
            if (db.meter.databaseBytes !== null) runtime.usage.databaseBytes = db.meter.databaseBytes;
            if (runtime.usage.shouldFlush(now)) {
                const flushing = flushQuietly(runtime, usageStore, now, () => shares.flushViews());
                let deferred = false;
                try {
                    c.executionCtx.waitUntil(flushing);
                    deferred = true;
                } catch {
                    // 没有执行上下文
                }
                if (!deferred) await flushing;
            }
        }
    });
}

/**
 * 落库失败不应该影响请求本身。失败时只记一条日志，累计值留到下一次再写。
 * 分享的访问次数搭在同一个时机上落库（docs/08-data-model.md 第 7 节）。
 */
export async function flushQuietly(
    runtime: Runtime,
    store: UsageStore,
    now: number,
    flushShareViews: () => Promise<void>,
): Promise<void> {
    try {
        await runtime.usage.flush(store, now);
    } catch (err) {
        console.error('usage flush failed', err instanceof Error ? err.message : 'unknown error');
    }
    try {
        await flushShareViews();
    } catch (err) {
        console.error('share views flush failed', err instanceof Error ? err.message : 'unknown error');
    }
}
