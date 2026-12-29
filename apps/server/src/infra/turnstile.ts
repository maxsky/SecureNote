// Cloudflare Turnstile 的服务端校验（siteverify）。
//
// 浏览器里的小部件给出一个一次性的令牌，服务端拿它和机密去问 Cloudflare 这是不是一个真人刚刚通过的挑战。
// 只做这一件事；要不要校验、校验通过的条件由 services/human-check.service.ts 决定。
const SITEVERIFY = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';

export interface TurnstileOutcome {
    success: boolean;
    /** 小部件所在页面的主机名 */
    hostname?: string;
    /** 渲染小部件时给的 action */
    action?: string;
    'error-codes'?: string[];
}

/** 问不到 Cloudflare（网络错误、对方出错）。 */
export class TurnstileUnavailableError extends Error {
    constructor(message: string) {
        super(message);
        this.name = 'TurnstileUnavailableError';
    }
}

export class TurnstileVerifier {
    constructor(
        private readonly secret: string,
        private readonly outbound: typeof fetch = fetch,
    ) {}

    async verify(token: string, remoteIp: string): Promise<TurnstileOutcome> {
        const body = new FormData();
        body.append('secret', this.secret);
        body.append('response', token);
        if (remoteIp && remoteIp !== '0.0.0.0') body.append('remoteip', remoteIp);
        let response: Response;
        try {
            // 先取出来再调用：Workers 里的 fetch 不能带着别的 this 调用（this.outbound(...) 会抛 Illegal invocation）
            const send = this.outbound;
            response = await send(SITEVERIFY, { method: 'POST', body });
        } catch (error) {
            throw new TurnstileUnavailableError(error instanceof Error ? error.message : String(error));
        }
        if (!response.ok) throw new TurnstileUnavailableError(`siteverify returned ${response.status}`);
        return (await response.json()) as TurnstileOutcome;
    }
}
