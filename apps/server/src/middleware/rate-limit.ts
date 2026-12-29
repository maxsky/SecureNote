import type { Context } from 'hono';
import { rateLimiter } from 'hono-rate-limiter';
import type { AppEnv, Env } from '../env';
import { errorBody } from '../errors';
import { clientIp } from '../infra/http';

type LimiterName = 'RL_AUTH' | 'RL_SHARE';

/**
 * 粗粒度限流，接 Workers 的 Rate Limiting 绑定（docs/07-auth.md 第 8.1 节）。
 * 它的计数是按机房近似统计的，只用来挡量；精确的失败锁定在数据库里做。
 * 没有配置绑定时不限流。已登录的接口不另外限流：要有有效的会话，额度由预算降级兜底（docs/19-decisions.md 的 D41）。
 */
function limiter(name: LimiterName, keyOf: (c: Context<AppEnv>) => string) {
    return rateLimiter<AppEnv>({
        binding: (c) => (c.env as Env)[name] as RateLimit,
        skip: (c) => !(c.env as Env)[name],
        keyGenerator: (c) => `${name}:${keyOf(c)}`,
        handler: (c) => c.json(errorBody('rate_limited', 'Too many requests; try again later'), 429),
    });
}

/** 分享页读取内容：每个 IP 每分钟 60 次。加载图片和视频的请求不在其内，它们由分享的各项预算约束。 */
export const shareReadRateLimit = limiter('RL_SHARE', (c) => clientIp(c.req.raw));

/** 分享的访问密码校验：每个分享每个 IP 每分钟 5 次。密码错误不记失败次数，暴力尝试只靠它挡。 */
export const shareVerifyRateLimit = limiter(
    'RL_AUTH',
    (c) => `share:${c.req.param('id') ?? ''}:${clientIp(c.req.raw)}`,
);

/** 登录、认领、重置：每个 IP 每分钟 5 次。 */
export const authRateLimit = limiter('RL_AUTH', (c) => clientIp(c.req.raw));
