import { buildApp } from './app';
import { loopbackOf } from './container';
import type { Env } from './env';
import { systemClock } from './infra/clock';
import { Runtime } from './runtime';
import { runScheduled } from './scheduled';

// 接口请求和定时任务共用一份跨请求的内存状态（用量的累计、实例信息的缓存）
const runtime = new Runtime();
const app = buildApp({ runtime });

export default {
    fetch: app.fetch,
    scheduled(_controller, env, ctx) {
        ctx.waitUntil(runScheduled(env, runtime, systemClock, false, undefined, loopbackOf(ctx)));
    },
} satisfies ExportedHandler<Env>;
