// XChaCha20-Poly1305（IETF）的薄封装。规范见 docs/06-crypto-spec.md 第 1 节。
//
// 【内部文件】不从包的入口导出。这里的函数由调用方传入 nonce，正式代码只能通过
// envelope.ts（随机 nonce）和 chunks.ts（前缀 ‖ 序号 ‖ 末块标志）间接使用。
import sodium from 'libsodium-wrappers-sumo';
import { DecryptError } from '../errors';
import { KEY_BYTES } from '../random';

/** nonce 的长度（字节）。 */
export const AEAD_NONCE_BYTES = 24;

/** 认证标签的长度（字节）。 */
export const AEAD_TAG_BYTES = 16;

function assertKeyAndNonce(key: Uint8Array, nonce: Uint8Array): void {
    if (key.length !== KEY_BYTES) throw new TypeError(`The key must be ${KEY_BYTES} bytes`);
    if (nonce.length !== AEAD_NONCE_BYTES) throw new TypeError(`The nonce must be ${AEAD_NONCE_BYTES} bytes`);
}

/** 加密，返回「密文 ‖ 16 字节标签」。密钥或 nonce 的长度不对时抛出 TypeError。 */
export async function aeadEncrypt(
    key: Uint8Array,
    nonce: Uint8Array,
    plaintext: Uint8Array,
    aad: Uint8Array,
): Promise<Uint8Array> {
    assertKeyAndNonce(key, nonce);
    await sodium.ready;
    return sodium.crypto_aead_xchacha20poly1305_ietf_encrypt(plaintext, aad, null, nonce, key);
}

/**
 * 解密「密文 ‖ 16 字节标签」。认证不通过时抛出 DecryptError；
 * 密钥或 nonce 的长度不对同样是 DecryptError，带着说明原因的 cause。
 */
export async function aeadDecrypt(
    key: Uint8Array,
    nonce: Uint8Array,
    ciphertextAndTag: Uint8Array,
    aad: Uint8Array,
): Promise<Uint8Array> {
    try {
        assertKeyAndNonce(key, nonce);
    } catch (cause) {
        throw new DecryptError({ cause });
    }
    if (ciphertextAndTag.length < AEAD_TAG_BYTES) throw new DecryptError();
    await sodium.ready;
    try {
        return sodium.crypto_aead_xchacha20poly1305_ietf_decrypt(null, ciphertextAndTag, aad, nonce, key);
    } catch {
        // libsodium 的报错不往外带：认证失败只有一种说法
        throw new DecryptError();
    }
}
