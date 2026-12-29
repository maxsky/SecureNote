// 验证码器的签名（docs/06-crypto-spec.md 第 9.8 节，docs/07-auth.md 第 12 节）：挑战的签发和核对、Ed25519 签名的核对、
// 签名消息和「内容」的拼法。服务端只核对签名，从不签名，也解不开任何密文。
//
// 挑战和 Passkey 的一样是无状态的（webauthn-challenge.ts）：服务端给出用途、过期时间、随机数和它们的 HMAC，
// 核对时重算一遍。HMAC 的输入里有会话 id，换到别的会话就不认；不写库，所以请求挑战不消耗写入额度。
import { OTP } from '../config';
import { fromBase64Url, hmacSha256, randomBytes, sha256, timingSafeEqual, toBase64Url, utf8 } from './crypto';
import type { ServerKeys } from './secrets';

/** 签名的用途。一个用途的挑战和签名不能拿去做另一件事。 */
export const OTP_PURPOSES = ['enable', 'unlock', 'recovery', 'rekey', 'disable'] as const;
export type OtpPurpose = (typeof OTP_PURPOSES)[number];

const NONCE_BYTES = 16;

const challengeMac = async (
    keys: ServerKeys,
    sessionId: string,
    purpose: OtpPurpose,
    expiresAt: number,
    nonce: string,
): Promise<Uint8Array> =>
    hmacSha256(await keys.signOtpChallenge(), utf8(`otp-challenge\n${sessionId}\n${purpose}\n${expiresAt}\n${nonce}`));

/**
 * 签发一个挑战：`<用途>.<过期时间，36 进制>.<随机数>.<HMAC>`，后两段是 Base64URL。
 * 全是 0x21 到 0x7E 的字符、没有 |，不到 100 个字符，满足 06 第 9.8 节对挑战的要求。
 */
export async function issueOtpChallenge(
    keys: ServerKeys,
    sessionId: string,
    purpose: OtpPurpose,
    now: number,
): Promise<{ challenge: string; expiresAt: number }> {
    const expiresAt = now + OTP.challengeTtlMs;
    const nonce = toBase64Url(randomBytes(NONCE_BYTES));
    const mac = toBase64Url(await challengeMac(keys, sessionId, purpose, expiresAt, nonce));
    return { challenge: `${purpose}.${expiresAt.toString(36)}.${nonce}.${mac}`, expiresAt };
}

/** 这个挑战是不是服务端发给这个会话、这个用途的，而且还没过期。 */
export async function isValidOtpChallenge(
    keys: ServerKeys,
    sessionId: string,
    purpose: OtpPurpose,
    challenge: string,
    now: number,
): Promise<boolean> {
    if (challenge.length > 256) return false;
    const parts = challenge.split('.');
    if (parts.length !== 4) return false;
    const [claimed, expires, nonce, mac] = parts as [string, string, string, string];
    if (claimed !== purpose || !/^[0-9a-z]{1,12}$/.test(expires) || !/^[A-Za-z0-9_-]{22}$/.test(nonce)) return false;
    const expiresAt = Number.parseInt(expires, 36);
    if (!Number.isSafeInteger(expiresAt) || expiresAt <= now) return false;
    const given = fromBase64Url(mac);
    if (!given) return false;
    return timingSafeEqual(given, await challengeMac(keys, sessionId, purpose, expiresAt, nonce));
}

const hex = (bytes: Uint8Array): string => Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');

function concat(parts: readonly Uint8Array[]): Uint8Array {
    const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
    let offset = 0;
    for (const part of parts) {
        out.set(part, offset);
        offset += part.length;
    }
    return out;
}

/**
 * 被签名的消息：`securenote/v1|otp-sign|<用途>|<otp_id>|<挑战>|<内容>`。
 * 内容是几项字节直接拼接后的 SHA-256（64 个小写十六进制字符）；不带内容的用途是空串，末尾的 | 保留。
 */
export async function otpSignedMessage(
    purpose: OtpPurpose,
    otpId: string,
    challenge: string,
    content: readonly Uint8Array[] | null,
): Promise<Uint8Array> {
    const digest = content === null ? '' : hex(await sha256(concat(content)));
    return utf8(`${OTP.domain}|otp-sign|${purpose}|${otpId}|${challenge}|${digest}`);
}

/**
 * 恢复密钥槽的签名消息：`securenote/v1|otp-slot|<otp_id>|<内容>`，内容是槽的完整信封（76 字节原始字节）的
 * SHA-256，64 个小写十六进制字符。这是长期存着的证明，不带挑战，前缀和请求签名的 otp-sign 分开。
 */
export async function otpSlotMessage(otpId: string, slot: Uint8Array): Promise<Uint8Array> {
    return utf8(`${OTP.domain}|otp-slot|${otpId}|${hex(await sha256(slot))}`);
}

/** 用这把根签名公钥核对恢复密钥槽的签名。签名是 Base64URL 文本，写法不对的一律不通过。 */
export async function isValidSlotSignature(
    rootPublicKey: Uint8Array,
    otpId: string,
    slot: Uint8Array,
    signature: string,
): Promise<boolean> {
    const bytes = /^[A-Za-z0-9_-]{86}$/.test(signature) ? fromBase64Url(signature) : null;
    if (!bytes || toBase64Url(bytes) !== signature) return false;
    return verifyEd25519(rootPublicKey, await otpSlotMessage(otpId, slot), bytes);
}

/** 换密钥时请求里的一条（06 第 9.8 节 rekey 的条目清单）。 */
export interface RekeyListEntry {
    id: string;
    version: number;
    /** 信封的 SHA-256 */
    digest: Uint8Array;
}

/**
 * 条目清单的摘要：按 id 的字节序排好，每条拼上 id（36 字节 ASCII）‖ 版本号（8 字节大端）‖ 信封的 SHA-256，
 * 整串再做 SHA-256。id 都是小写的 UUID（纯 ASCII），字符串的大小比较就是字节序。
 */
export async function rekeyListDigest(entries: readonly RekeyListEntry[]): Promise<Uint8Array> {
    const sorted = [...entries].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    const parts: Uint8Array[] = [];
    for (const entry of sorted) {
        const version = new Uint8Array(8);
        new DataView(version.buffer).setBigUint64(0, BigInt(entry.version));
        parts.push(utf8(entry.id), version, entry.digest);
    }
    return sha256(concat(parts));
}

// ---------------------------------------------------------------- Ed25519

/** 群的阶 L，小端序。签名的 S 必须小于它（RFC 8032 第 5.1.7 节） */
const ORDER_L = new Uint8Array([
    0xed, 0xd3, 0xf5, 0x5c, 0x1a, 0x63, 0x12, 0x58, 0xd6, 0x9c, 0xf7, 0xa2, 0xde, 0xf9, 0xde, 0x14, 0, 0, 0, 0, 0, 0, 0,
    0, 0, 0, 0, 0, 0, 0, 0, 0x10,
]);

const fill = (first: number, middle: number, last: number): Uint8Array => {
    const bytes = new Uint8Array(32).fill(middle);
    bytes[0] = first;
    bytes[31] = last;
    return bytes;
};

const fromHex = (text: string): Uint8Array =>
    new Uint8Array(text.match(/../g)!.map((pair) => Number.parseInt(pair, 16)));

/**
 * 小阶点的 y 坐标（阶 1、2、4、8），按 libsodium 的清单：0、1、两个阶 8 的点、p−1、p、p+1。
 * 比较时忽略最高位（x 的符号），所以每个 y 的两种符号、以及 y ≥ p 的不规范写法都在里面。
 * 拿这样的公钥，任何人都能造出能通过核对的签名，启用、换密钥时必须拒绝。
 */
const SMALL_ORDER_Y = [
    fill(0x00, 0x00, 0x00),
    fill(0x01, 0x00, 0x00),
    fromHex('26e8958fc2b227b045c3f489f2ef98f0d5dfac05d3c63339b13802886d53fc05'),
    fromHex('c7176a703d4dd84fba3c0b760d10670f2a2053fa2c39ccc64ec7fd7792ac037a'),
    fill(0xec, 0xff, 0x7f),
    fill(0xed, 0xff, 0x7f),
    fill(0xee, 0xff, 0x7f),
];

/** 这把公钥是不是小阶点（各种写法都算）。 */
export function isSmallOrderPublicKey(publicKey: Uint8Array): boolean {
    if (publicKey.length !== 32) return true;
    return SMALL_ORDER_Y.some((y) => {
        let diff = 0;
        for (let i = 0; i < 31; i++) diff |= publicKey[i]! ^ y[i]!;
        diff |= (publicKey[31]! & 0x7f) ^ y[31]!;
        return diff === 0;
    });
}

/** 签名的后 32 字节（S，小端序）小于 L。 */
function isReducedScalar(s: Uint8Array): boolean {
    for (let i = 31; i >= 0; i--) {
        if (s[i]! < ORDER_L[i]!) return true;
        if (s[i]! > ORDER_L[i]!) return false;
    }
    return false;
}

/**
 * 核对 Ed25519 签名。S ≥ L、公钥是小阶点的，不交给 WebCrypto 直接拒绝：06 第 9.8 节要求服务端自己查，
 * 不依赖底层的库（Workers 的 WebCrypto 会不会拒绝没有核实过）。
 */
export async function verifyEd25519(
    publicKey: Uint8Array,
    message: Uint8Array,
    signature: Uint8Array,
): Promise<boolean> {
    if (publicKey.length !== OTP.publicKeyBytes || signature.length !== OTP.signatureBytes) return false;
    if (isSmallOrderPublicKey(publicKey) || !isReducedScalar(signature.subarray(32))) return false;
    try {
        const key = await crypto.subtle.importKey('raw', publicKey, { name: 'Ed25519' }, false, ['verify']);
        return await crypto.subtle.verify({ name: 'Ed25519' }, key, signature, message);
    } catch {
        // 公钥不在曲线上之类，WebCrypto 直接抛错
        return false;
    }
}
