// Cloudflare 边缘的自定义防火墙规则，分享熔断用（docs/12-sharing.md 第 2.4 节）。
//
// 只做三件事：按域名查到区域、在区域里建一条自己的规则、启用或停用这条规则。
// 接口的用法在真实环境里验证过，要点：
// - 令牌的权限是「区域 WAF：编辑」，资源只限这一个域名。
// - 域名上没有自定义规则集时，读取入口返回 404，要先创建；已经有的话只追加一条，绝不整体替换。
// - 修改规则要带上规则的完整内容，不能只传 enabled。

const API = 'https://api.cloudflare.com/client/v4';
const PHASE = 'http_request_firewall_custom';

interface ApiResult<T> {
    success: boolean;
    errors?: { code: number; message: string }[];
    result: T | null;
}

interface Rule {
    id: string;
    description?: string;
    enabled?: boolean;
}

interface Ruleset {
    id: string;
    rules?: Rule[];
}

/** 调用 Cloudflare 接口失败。message 里只有状态码和对方给的错误说明，没有令牌。 */
export class EdgeApiError extends Error {
    constructor(
        readonly status: number,
        readonly errors: string[],
    ) {
        super(`Cloudflare API returned ${status}${errors.length > 0 ? `: ${errors.join('; ')}` : ''}`);
        this.name = 'EdgeApiError';
    }
}

export interface EdgeRule {
    rulesetId: string;
    ruleId: string;
    enabled: boolean;
}

/** 封禁规则的内容：只匹配这个主机名上的访客接口，主人自己用的接口和页面不在其内。 */
export function breakerRule(host: string, pathPrefix: string, enabled: boolean) {
    return {
        description: `SecureNote share breaker (${host})`,
        expression: `(http.host eq "${host}" and starts_with(http.request.uri.path, "${pathPrefix}"))`,
        action: 'block',
        enabled,
    };
}

export class EdgeFirewall {
    constructor(
        private readonly token: string,
        private readonly fetcher: typeof fetch = fetch,
    ) {}

    /**
     * 按主机名找到它所在的区域。主机名可能是区域的子域名（note.example.com 在 example.com 这个区域里），
     * 所以从完整的主机名开始，逐级去掉最左边的一段再查。查不到返回 null。
     */
    async findZone(host: string): Promise<string | null> {
        const labels = host.split('.');
        for (let i = 0; i + 2 <= labels.length; i++) {
            const name = labels.slice(i).join('.');
            const { status, data } = await this.call<{ id: string }[]>(
                'GET',
                `/zones?name=${encodeURIComponent(name)}`,
            );
            if (!data.success) throw new EdgeApiError(status, describe(data));
            const zone = data.result?.[0];
            if (zone) return zone.id;
        }
        return null;
    }

    /**
     * 确保区域里有自己的那条封禁规则，没有就建一条停用状态的。
     * 域名上已经有别的规则时只追加，不动别的。
     */
    async ensureRule(zoneId: string, host: string, pathPrefix: string): Promise<EdgeRule> {
        const rule = breakerRule(host, pathPrefix, false);
        const entry = await this.call<Ruleset>('GET', `/zones/${zoneId}/rulesets/phases/${PHASE}/entrypoint`);

        let ruleset: Ruleset | null;
        if (entry.status === 404) {
            // 域名上还没有任何自定义规则：创建入口规则集，里面只有这一条
            const created = await this.call<Ruleset>('PUT', `/zones/${zoneId}/rulesets/phases/${PHASE}/entrypoint`, {
                rules: [rule],
            });
            if (!created.data.success) throw new EdgeApiError(created.status, describe(created.data));
            ruleset = created.data.result;
        } else if (!entry.data.success) {
            throw new EdgeApiError(entry.status, describe(entry.data));
        } else {
            ruleset = entry.data.result;
            const existing = ruleset?.rules?.find((item) => item.description === rule.description);
            if (ruleset && !existing) {
                const added = await this.call<Ruleset>('POST', `/zones/${zoneId}/rulesets/${ruleset.id}/rules`, rule);
                if (!added.data.success) throw new EdgeApiError(added.status, describe(added.data));
                ruleset = added.data.result;
            }
        }

        const mine = ruleset?.rules?.find((item) => item.description === rule.description);
        if (!ruleset || !mine) throw new EdgeApiError(502, ['the rule was not found in the ruleset after creating it']);
        return { rulesetId: ruleset.id, ruleId: mine.id, enabled: mine.enabled === true };
    }

    /** 启用或停用这条规则。约 1–2 秒后在边缘生效。 */
    async setEnabled(
        zoneId: string,
        rule: Pick<EdgeRule, 'rulesetId' | 'ruleId'>,
        host: string,
        pathPrefix: string,
        enabled: boolean,
    ): Promise<void> {
        const { status, data } = await this.call<Ruleset>(
            'PATCH',
            `/zones/${zoneId}/rulesets/${rule.rulesetId}/rules/${rule.ruleId}`,
            breakerRule(host, pathPrefix, enabled),
        );
        if (!data.success) throw new EdgeApiError(status, describe(data));
    }

    private async call<T>(
        method: string,
        path: string,
        body?: unknown,
    ): Promise<{ status: number; data: ApiResult<T> }> {
        let response: Response;
        try {
            // 先取出来再调用：Workers 里的 fetch 不能带着别的 this 调用（this.fetcher(...) 会抛 Illegal invocation）
            const send = this.fetcher;
            response = await send(API + path, {
                method,
                headers: { authorization: `Bearer ${this.token}`, 'content-type': 'application/json' },
                body: body === undefined ? undefined : JSON.stringify(body),
            });
        } catch {
            throw new EdgeApiError(0, ['could not reach the Cloudflare API']);
        }
        let data: ApiResult<T>;
        try {
            data = (await response.json()) as ApiResult<T>;
        } catch {
            data = {
                success: false,
                errors: [{ code: response.status, message: 'the response was not JSON' }],
                result: null,
            };
        }
        return { status: response.status, data };
    }
}

const describe = (data: ApiResult<unknown>): string[] =>
    (data.errors ?? []).map((error) => `${error.code} ${error.message}`.slice(0, 200)).slice(0, 5);
