// Passkey 的 challenge：无状态，放在一个签了名的 cookie 里（docs/07-auth.md 第 5.3 节）。
//
// 通常的做法是把 challenge 存进数据库，验证时取出来比对。这里不存：匿名请求不写库是硬性的原则，
// 否则任何人都可以靠不停地请求 challenge 把每日的写入额度耗光。
// 做法是服务端生成随机 challenge，连同用途和过期时间一起签名，放进 cookie；验证时从 cookie 里取出来核对签名。
// 代价是在有效期内同一个断言理论上可以重放，前提是对方已经截获了 HTTPS 流量（docs/05-threat-model.md 第 7 节）。
import { hmacSha256, randomBytes, timingSafeEqual, toBase64Url, fromBase64Url, utf8 } from './crypto';
import type { ServerKeys } from './secrets';

/** challenge 用在哪里。一个用途的 challenge 不能拿去做另一件事。 */
export type ChallengePurpose = 'register' | 'login' | 'unlock';

export const CHALLENGE = {
    /** __Host- 前缀要求 Secure、Path=/、不带 Domain */
    cookieName: '__Host-sn_wa',
    ttlMs: 2 * 60_000,
    bytes: 32,
} as const;

const sign = async (keys: ServerKeys, purpose: string, challenge: string, expiresAt: number): Promise<Uint8Array> =>
    hmacSha256(await keys.signChallenge(), utf8(`webauthn\n${purpose}\n${challenge}\n${expiresAt}`));

/** 生成一个 challenge，以及要放进 cookie 的值。 */
export async function issueChallenge(
    keys: ServerKeys,
    purpose: ChallengePurpose,
    now: number,
): Promise<{ challenge: Uint8Array; cookie: string; expiresAt: number }> {
    const challenge = randomBytes(CHALLENGE.bytes);
    const text = toBase64Url(challenge);
    const expiresAt = now + CHALLENGE.ttlMs;
    const signature = toBase64Url(await sign(keys, purpose, text, expiresAt));
    return { challenge, cookie: `${purpose}.${text}.${expiresAt.toString(36)}.${signature}`, expiresAt };
}

/**
 * 核对 cookie：签名对、用途对、没过期。通过时返回 challenge（Base64URL），否则返回 null。
 */
export async function readChallenge(
    keys: ServerKeys,
    cookie: string | undefined,
    purpose: ChallengePurpose,
    now: number,
): Promise<string | null> {
    const parts = cookie?.split('.') ?? [];
    if (parts.length !== 4) return null;
    const [claimed, challenge, expires, signature] = parts as [string, string, string, string];
    const expiresAt = Number.parseInt(expires, 36);
    if (claimed !== purpose || !Number.isSafeInteger(expiresAt) || expiresAt <= now) return null;
    const given = fromBase64Url(signature);
    if (!given) return null;
    return (await timingSafeEqual(given, await sign(keys, purpose, challenge, expiresAt))) ? challenge : null;
}
