// 分享页用到的接口（docs/12-sharing.md 第 4 节）。
//
// 这里不用应用里通用的接口客户端：那一套带着「没登录就去登录页」之类的统一处理，是给主人用的。
// 访客没有会话，分享页只调用 /api/v1/public/ 下的接口，所有的失败都在这里归成访客能看懂的几种。
import { isApiErrorBody, type SharedNote } from '@securenote/api-contract';

/** 打不开分享的几种原因。 */
export type ShareFailure =
    /** 链接不完整，或者令牌不对 */
    | 'invalid_link'
    /** 已过期、已撤销，或者访问次数到了上限 */
    | 'expired'
    /** 今天的访问量已经用完（单个分享的上限、全部分享的预算，或者边缘的熔断） */
    | 'busy'
    /** 操作太频繁，被限流了 */
    | 'rate_limited'
    /** 服务端暂时有问题 */
    | 'unavailable'
    /** 连不上服务器 */
    | 'offline';

export type ShareReadOutcome =
    | { type: 'content'; shared: SharedNote }
    /** 这条分享有访问密码，还没有通过校验 */
    | { type: 'password'; expiresAt: number }
    /** 当前地址不是实例的规范源：带着原来的路径和令牌跳过去 */
    | { type: 'redirect'; origin: string }
    | { type: 'failure'; reason: ShareFailure };

export type ShareVerifyOutcome =
    | { type: 'ok' }
    | { type: 'wrong_password' }
    | { type: 'redirect'; origin: string }
    | { type: 'failure'; reason: ShareFailure };

export interface SharePageGateway {
    read(id: string, token: string): Promise<ShareReadOutcome>;
    verify(id: string, token: string, password: string): Promise<ShareVerifyOutcome>;
}

const base = (id: string): string => `/api/v1/public/shares/${encodeURIComponent(id)}`;

/** 分享里的附件。浏览器加载它时靠的是读取内容时拿到的 cookie，地址里没有任何秘密。 */
export const shareFileUrl = (id: string, attachmentId: string): string =>
    `${base(id)}/files/${encodeURIComponent(attachmentId)}`;
export const shareThumbUrl = (id: string, attachmentId: string): string => `${shareFileUrl(id, attachmentId)}/thumb`;

type Failed =
    { type: 'redirect'; origin: string } | { type: 'failure'; reason: ShareFailure } | { type: 'wrong_password' };

/** 把一个不成功的响应归类。 */
async function classify(response: Response): Promise<Failed> {
    let body: unknown = null;
    try {
        body = await response.json();
    } catch {
        // 不是 JSON
    }
    if (!isApiErrorBody(body)) {
        // 熔断期间，请求在 Cloudflare 的边缘被拦下，返回的是 403 和一个网页，不是接口的 JSON
        return { type: 'failure', reason: response.status === 403 ? 'busy' : 'unavailable' };
    }
    const { code, details } = body.error;
    switch (code) {
        case 'wrong_origin': {
            const origin = details?.canonical_origin;
            return typeof origin === 'string'
                ? { type: 'redirect', origin }
                : { type: 'failure', reason: 'unavailable' };
        }
        case 'invalid_credentials':
            return { type: 'wrong_password' };
        case 'not_found':
        case 'invalid_request':
            return { type: 'failure', reason: 'invalid_link' };
        case 'share_expired':
            return { type: 'failure', reason: 'expired' };
        case 'share_limit_reached':
        case 'budget_exhausted':
            return { type: 'failure', reason: 'busy' };
        case 'rate_limited':
            return { type: 'failure', reason: 'rate_limited' };
        default:
            return { type: 'failure', reason: 'unavailable' };
    }
}

/** `fetcher` 只为测试时替换。 */
export function createSharePageGateway(fetcher: typeof fetch = (...args) => fetch(...args)): SharePageGateway {
    const send = async (path: string, init: RequestInit): Promise<Response | null> => {
        try {
            return await fetcher(path, { ...init, credentials: 'same-origin', cache: 'no-store' });
        } catch {
            return null;
        }
    };

    return {
        async read(id, token) {
            const response = await send(base(id), { headers: { 'X-Share-Token': token } });
            if (!response) return { type: 'failure', reason: 'offline' };
            if (!response.ok) {
                const failed = await classify(response);
                return failed.type === 'wrong_password' ? { type: 'failure', reason: 'unavailable' } : failed;
            }
            let shared: SharedNote;
            try {
                shared = (await response.json()) as SharedNote;
            } catch {
                return { type: 'failure', reason: 'unavailable' };
            }
            if (shared.password_required || !shared.note) return { type: 'password', expiresAt: shared.expires_at };
            return { type: 'content', shared };
        },

        async verify(id, token, password) {
            const response = await send(`${base(id)}/verify`, {
                method: 'POST',
                headers: { 'X-Share-Token': token, 'Content-Type': 'application/json' },
                body: JSON.stringify({ password }),
            });
            if (!response) return { type: 'failure', reason: 'offline' };
            return response.ok ? { type: 'ok' } : classify(response);
        },
    };
}
