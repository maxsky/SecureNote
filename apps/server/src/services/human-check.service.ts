// 人机验证（Cloudflare Turnstile）：主密码登录和用 RESET_TOKEN 重置主密码之前要先通过（docs/07-auth.md 第 8.5 节）。
//
// 主人在设置里开启：填站点密钥和机密，并当场通过一次挑战（证明这套密钥能用、小部件的域名对），然后才保存。
// 没开启时不校验，和以前一样。
// 通过的条件：Cloudflare 说成功，小部件所在的主机名就是这次请求的主机名，action 对得上（登录的令牌不能拿去重置）。
// 问不到 Cloudflare 时拒绝：这一关是用来挡自动化的，放行就等于没有。Passkey 登录不经过它，可以用来进门。
import { AppError } from '../errors';
import { TurnstileUnavailableError, TurnstileVerifier } from '../infra/turnstile';
import { resolveTurnstile, TURNSTILE_KEY_PATTERN, type TurnstileConfig } from '../settings';
import type { InstanceService } from './instance.service';

export type HumanCheckAction = 'login' | 'recover' | 'settings';

/** 令牌最长多少字符。官方说明是不超过 2048 */
export const TURNSTILE_TOKEN_MAX = 2048;

interface CheckContext {
    ip: string;
    hostname: string;
    action: HumanCheckAction;
}

export class HumanCheckService {
    constructor(
        private readonly instance: InstanceService,
        private readonly outbound: typeof fetch = fetch,
    ) {}

    private async config(): Promise<TurnstileConfig | null> {
        const cached = await this.instance.getCached();
        return cached ? resolveTurnstile(cached.settings) : null;
    }

    /** 给浏览器的站点密钥。没开启时是 null */
    async siteKey(): Promise<string | null> {
        return (await this.config())?.site_key ?? null;
    }

    /** 没开启时什么都不做；开启了而没通过时抛出 403 turnstile_failed，问不到 Cloudflare 时 503 turnstile_unavailable */
    async require(token: string | undefined, context: CheckContext): Promise<void> {
        const config = await this.config();
        if (!config) return;
        await this.check(config.secret_key, token, context, 403);
    }

    /**
     * 开启（或者换一套密钥）：先用这套密钥核对一次当场通过的挑战，通过了才保存。
     * 这样填错的密钥、域名没加进小部件的情况都会在这里被发现，不会把主人自己挡在门外
     */
    async enable(input: { siteKey: string; secretKey: string; token: string }, context: CheckContext): Promise<void> {
        if (!TURNSTILE_KEY_PATTERN.test(input.siteKey) || !TURNSTILE_KEY_PATTERN.test(input.secretKey)) {
            throw new AppError(400, 'invalid_request', 'The site key or secret is malformed');
        }
        await this.check(input.secretKey, input.token, context, 400);
        await this.instance.setTurnstile({ site_key: input.siteKey, secret_key: input.secretKey });
    }

    async disable(): Promise<void> {
        await this.instance.setTurnstile(null);
    }

    private async check(secret: string, token: string | undefined, context: CheckContext, status: 400 | 403) {
        if (!token)
            throw new AppError(status, 'turnstile_failed', 'Complete the human check first', { reason: 'missing' });
        let outcome;
        try {
            outcome = await new TurnstileVerifier(secret, this.outbound).verify(token, context.ip);
        } catch (error) {
            if (!(error instanceof TurnstileUnavailableError)) throw error;
            throw new AppError(
                503,
                'turnstile_unavailable',
                'The human check is unavailable right now; try again later',
            );
        }
        if (!outcome.success) {
            throw new AppError(status, 'turnstile_failed', 'The human check failed', {
                reason: 'rejected',
                codes: outcome['error-codes'] ?? [],
            });
        }
        if (outcome.hostname !== context.hostname || outcome.action !== context.action) {
            throw new AppError(status, 'turnstile_failed', 'The human check failed', {
                reason: 'mismatch',
                hostname: outcome.hostname ?? null,
            });
        }
    }
}
