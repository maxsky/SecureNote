// 服务端用到的密码学原语，全部基于 WebCrypto。
// 服务端只做 HMAC、SHA-256、HKDF 和随机数；不做 Argon2id，也不做任何解密（docs/06-crypto-spec.md）。

const encoder = new TextEncoder();

export const utf8 = (text: string): Uint8Array => encoder.encode(text);

/** 字节 → Base64URL（无填充）。二进制数据在接口和数据库里一律是这种形式。 */
export function toBase64Url(bytes: Uint8Array): string {
    let binary = '';
    for (const b of bytes) binary += String.fromCharCode(b);
    return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** Base64URL → 字节。输入不合法时返回 null，由调用方决定如何报错。 */
export function fromBase64Url(text: string): Uint8Array | null {
    if (!/^[A-Za-z0-9_-]*$/.test(text)) return null;
    try {
        const binary = atob(text.replace(/-/g, '+').replace(/_/g, '/'));
        const bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
        return bytes;
    } catch {
        return null;
    }
}

export function randomBytes(length: number): Uint8Array {
    return crypto.getRandomValues(new Uint8Array(length));
}

export async function sha256(data: Uint8Array): Promise<Uint8Array> {
    return new Uint8Array(await crypto.subtle.digest('SHA-256', data));
}

export async function hmacSha256(key: Uint8Array, data: Uint8Array): Promise<Uint8Array> {
    const cryptoKey = await crypto.subtle.importKey('raw', key, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
    return new Uint8Array(await crypto.subtle.sign('HMAC', cryptoKey, data));
}

/**
 * HKDF-SHA256，盐为空，用标签区分用途，输出 32 字节。
 * 标签的完整形式是 `securenote/v1/<label>`（docs/06-crypto-spec.md 第 3 节）。
 */
export async function hkdf(secret: Uint8Array, label: string): Promise<Uint8Array> {
    const key = await crypto.subtle.importKey('raw', secret, 'HKDF', false, ['deriveBits']);
    const bits = await crypto.subtle.deriveBits(
        { name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(0), info: utf8(`securenote/v1/${label}`) },
        key,
        256,
    );
    return new Uint8Array(bits);
}

/**
 * 恒定时间比较。两边先各做一次 SHA-256，这样长度不同的输入也不会通过耗时泄露长度。
 */
export async function timingSafeEqual(a: Uint8Array, b: Uint8Array): Promise<boolean> {
    const [da, db] = await Promise.all([sha256(a), sha256(b)]);
    let diff = 0;
    for (let i = 0; i < da.length; i++) diff |= (da[i] ?? 0) ^ (db[i] ?? 0);
    return diff === 0;
}

/**
 * 看起来是不是一个密文信封（docs/06-crypto-spec.md 第 5.1 节）：Base64URL 文本，
 * 解开后以 "SN"、版本 1、指定的种类编号开头。服务端不解密，这只是为了挡住放错地方的内容，
 * 例如把明文或者另一种密文放进了这个字段。
 */
export function isEnvelope(text: string, kind: number, minChars: number, maxChars: number): boolean {
    if (text.length < minChars || text.length > maxChars || !/^[A-Za-z0-9_-]+$/.test(text)) return false;
    const head = fromBase64Url(text.slice(0, 8));
    return head !== null && head[0] === 0x53 && head[1] === 0x4e && head[2] === 1 && head[3] === kind;
}
