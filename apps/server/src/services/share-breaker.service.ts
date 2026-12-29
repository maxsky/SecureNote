// 分享熔断（docs/12-sharing.md 第 2.4 节，可选功能）。
//
// 应用内的限额能在超限后停止提供内容，但每个被拒绝的请求仍然要 Worker 运行一次，照样消耗每天的请求额度。
// 熔断解决的是这个问题：分享的请求数到达阈值后，启用一条预先建好的边缘防火墙规则，
// 当天剩下的分享请求在 Cloudflare 的边缘就被拦下，到不了 Worker。第二天由定时任务停用规则。
//
// 没有配置 CF_API_TOKEN 时这里什么都不做，分享照常可用，只是少了这一层。
import type { Env } from '../env';
import { AppError } from '../errors';
import { type Clock, utcDay } from '../infra/clock';
import { EdgeApiError, type EdgeFirewall } from '../infra/edge-firewall';
import type { InstanceRepository } from '../repositories/instance.repository';
import type { CachedInstance, Runtime } from '../runtime';
import { resolveShareBreaker, type ShareBreakerState, shareBreakerThreshold } from '../settings';
import type { BudgetStatus, InstanceService } from './instance.service';
import type { NotifyService } from './notify.service';

/** 同一个 Worker 实例最多多久尝试触发一次。触发要调用 Cloudflare 的接口，失败了也不能每个请求都重试 */
const ATTEMPT_INTERVAL_MS = 60_000;
/** 同样的失败原因最多多久记一次，避免接口一直不通时反复写数据库 */
const ERROR_RECORD_INTERVAL_MS = 60 * 60 * 1000;

export interface ShareBreakerStatus {
    /** 部署里有没有配置 API 令牌。没有配置时熔断不生效 */
    configured: boolean;
    /** 封禁规则已经建好，而且是给当前的规范源建的 */
    ready: boolean;
    /** 封禁规则此刻是否启用：启用时分享的请求到不了 Worker */
    active: boolean;
    /** 规则保护的主机名 */
    host: string | null;
    trippedAt: number | null;
    /** 主人今天手动解除过，今天之内不再自动触发 */
    heldToday: boolean;
    lastError: string | null;
    lastErrorAt: number | null;
    /** 实际生效的阈值 */
    threshold: number;
    shareRequestsToday: number;
}

export class ShareBreakerService {
    constructor(
        private readonly env: Env,
        private readonly clock: Clock,
        private readonly runtime: Runtime,
        private readonly instances: InstanceRepository,
        private readonly instance: InstanceService,
        /** 没有配置 API 令牌时为 null */
        private readonly firewall: EdgeFirewall | null,
        /** 要封禁的路径前缀 */
        private readonly pathPrefix: string,
        private readonly notify: NotifyService,
    ) {}

    async status(): Promise<ShareBreakerStatus> {
        const instance = await this.requireInstance();
        const budget = await this.instance.budgetStatus();
        const state = resolveShareBreaker(instance.settings);
        const today = utcDay(this.clock.now());
        return {
            configured: this.firewall !== null,
            ready: this.firewall !== null && state !== null && state.host === hostOf(instance),
            active: state?.active ?? false,
            host: state?.host ?? null,
            trippedAt: state?.tripped_at ?? null,
            heldToday: state?.hold_day === today,
            lastError: state?.last_error ?? null,
            lastErrorAt: state?.last_error_at ?? null,
            threshold: shareBreakerThreshold(budget.limits),
            shareRequestsToday: budget.usage.share_requests,
        };
    }

    /**
     * 初始化：在域名上建一条停用状态的封禁规则，记下它的位置。可以重复执行。
     * 域名上已有别的自定义规则时只追加一条，不动别的。
     */
    async init(): Promise<ShareBreakerStatus> {
        const firewall = this.requireFirewall();
        const instance = await this.requireInstance();
        const host = hostOf(instance);
        try {
            const zoneId = this.env.CF_ZONE_ID?.trim() || (await firewall.findZone(host));
            if (!zoneId) {
                throw new AppError(
                    400,
                    'invalid_request',
                    host.endsWith('.workers.dev')
                        ? 'The share circuit breaker needs a custom domain: firewall rules do not apply to workers.dev addresses'
                        : 'The instance domain could not be found with this API token; check the token permissions and resources',
                );
            }
            const rule = await firewall.ensureRule(zoneId, host, this.pathPrefix);
            const previous = resolveShareBreaker(instance.settings);
            await this.save({
                zone_id: zoneId,
                ruleset_id: rule.rulesetId,
                rule_id: rule.ruleId,
                host,
                // 规则本来就在而且是启用的（上一次触发后还没解除）：照实记下
                active: rule.enabled,
                tripped_at: rule.enabled ? (previous?.tripped_at ?? this.clock.now()) : null,
                hold_day: previous?.hold_day ?? null,
                last_error: null,
                last_error_at: null,
            });
        } catch (err) {
            throw asAppError(err);
        }
        return this.status();
    }

    /**
     * 主人手动解除。无论记下的状态是什么都去停用一次规则，这样状态和边缘不一致时也能恢复。
     * 解除之后今天之内不再自动触发：请求数还在阈值之上，不然刚解除就又被封上。
     */
    async lift(): Promise<ShareBreakerStatus> {
        const firewall = this.requireFirewall();
        const instance = await this.requireInstance();
        const state = resolveShareBreaker(instance.settings);
        if (!state) throw new AppError(400, 'invalid_request', 'The circuit breaker rule has not been initialized');
        try {
            await firewall.setEnabled(state.zone_id, ruleOf(state), state.host, this.pathPrefix, false);
        } catch (err) {
            throw asAppError(err);
        }
        await this.save({
            ...state,
            active: false,
            hold_day: utcDay(this.clock.now()),
            last_error: null,
            last_error_at: null,
        });
        return this.status();
    }

    /**
     * 每个访客请求都会问一次：该不该触发熔断。判断只用内存里已有的信息，不查数据库。
     * 该触发时返回一个在后台进行的操作（调用 Cloudflare 的接口、记下状态），由调用方交给 waitUntil；
     * 否则返回 null。返回的操作不会抛出异常：失败只记下原因，不影响请求本身。
     */
    tripIfDue(instance: CachedInstance, budget: BudgetStatus): Promise<void> | null {
        const firewall = this.firewall;
        if (!firewall) return null;
        const state = resolveShareBreaker(instance.settings);
        if (!state || state.active || state.host !== hostOf(instance)) return null;
        const now = this.clock.now();
        if (state.hold_day === utcDay(now)) return null;
        if (budget.usage.share_requests < shareBreakerThreshold(budget.limits)) return null;
        // 这个实例刚试过：实例信息有短时缓存，状态还没更新过来；或者上一次失败了，过一会儿再试
        if (now - this.runtime.shares.breakerAttemptAt < ATTEMPT_INTERVAL_MS) return null;
        this.runtime.shares.breakerAttemptAt = now;
        return this.switch(firewall, state, true);
    }

    /**
     * 定时任务调用：封禁是前一天（UTC）触发的，就停用规则。
     * 返回这一次有没有解除。
     */
    async tick(): Promise<boolean> {
        const firewall = this.firewall;
        if (!firewall) return false;
        const instance = await this.instance.getCached();
        const state = resolveShareBreaker(instance?.settings);
        if (!state?.active) return false;
        const now = this.clock.now();
        if (state.tripped_at !== null && utcDay(state.tripped_at) === utcDay(now)) return false;
        await this.switch(firewall, state, false);
        return resolveShareBreaker((await this.instance.getCached())?.settings)?.active === false;
    }

    // ---------------------------------------------------------------- 内部

    /** 启用或停用规则，并记下结果。不抛出异常。 */
    private async switch(firewall: EdgeFirewall, state: ShareBreakerState, enabled: boolean): Promise<void> {
        const now = this.clock.now();
        try {
            await firewall.setEnabled(state.zone_id, ruleOf(state), state.host, this.pathPrefix, enabled);
            await this.save({
                ...state,
                active: enabled,
                tripped_at: enabled ? now : state.tripped_at,
                last_error: null,
                last_error_at: null,
            });
            // 日志里只有发生了什么，没有域名、规则 id 和令牌（docs/16-deployment.md 第 10 节）
            console.log('share breaker', enabled ? 'tripped' : 'lifted');
        } catch (err) {
            const message = err instanceof Error ? err.message : 'unknown error';
            console.error('share breaker failed', message);
            const repeated =
                state.last_error === message &&
                state.last_error_at !== null &&
                now - state.last_error_at < ERROR_RECORD_INTERVAL_MS;
            if (repeated) return;
            try {
                await this.save({ ...state, last_error: message.slice(0, 300), last_error_at: now });
            } catch {
                // 连数据库都写不进去：日志里已经有了，下一次再说
            }
            return;
        }
        if (enabled) {
            // 这个操作本来就在后台（waitUntil）里，直接等邮件发完
            const budget = await this.instance.budgetStatus().catch(() => null);
            if (budget) {
                await this.notify.send({
                    kind: 'breaker_tripped',
                    requests: budget.usage.share_requests,
                    threshold: shareBreakerThreshold(budget.limits),
                });
            }
        }
    }

    private async save(state: ShareBreakerState): Promise<void> {
        await this.instances.setShareBreaker(JSON.stringify(state));
        this.runtime.invalidateInstance();
    }

    private requireFirewall(): EdgeFirewall {
        if (!this.firewall) {
            throw new AppError(
                503,
                'not_configured',
                'CF_API_TOKEN is not configured, so the share circuit breaker is unavailable',
            );
        }
        return this.firewall;
    }

    private async requireInstance(): Promise<CachedInstance> {
        // 不走缓存：状态接口和初始化都应该看到最新的
        const instance = await this.instances.find();
        if (!instance) throw new AppError(404, 'not_found', 'The instance has not been claimed');
        return instance;
    }
}

const hostOf = (instance: CachedInstance): string => new URL(instance.canonical_origin).hostname;

const ruleOf = (state: ShareBreakerState) => ({ rulesetId: state.ruleset_id, ruleId: state.rule_id });

/** 调用 Cloudflare 接口失败时，告诉主人状态码和对方的错误说明。 */
function asAppError(err: unknown): unknown {
    if (err instanceof EdgeApiError) {
        return new AppError(502, 'edge_api_failed', err.message, { status: err.status, errors: err.errors });
    }
    return err;
}
