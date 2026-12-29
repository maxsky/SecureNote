// Base64URL（无填充）的编解码。二进制数据在接口里一律是这种形式（docs/10-api.md 第 1 节）。

const BASE64URL_PATTERN = /^[A-Za-z0-9_-]*$/;

/** 字节 → Base64URL（无填充）。 */
export function toBase64Url(bytes: Uint8Array): string {
    let binary = '';
    for (const byte of bytes) binary += String.fromCharCode(byte);
    return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/**
 * Base64URL → 字节。只接受无填充的 Base64URL 字符集；输入不合法时抛出 TypeError。
 */
export function fromBase64Url(text: string): Uint8Array<ArrayBuffer> {
    // 长度除以 4 余 1 的字符串不对应任何字节序列
    if (!BASE64URL_PATTERN.test(text) || text.length % 4 === 1) {
        throw new TypeError('Not a valid Base64URL string');
    }
    const binary = atob(text.replace(/-/g, '+').replace(/_/g, '/'));
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return bytes;
}
