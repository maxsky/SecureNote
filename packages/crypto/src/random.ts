// 随机密钥的生成。只用 WebCrypto 的随机数发生器，不引用 libsodium（见 lite.ts）。
// 规范见 docs/06-crypto-spec.md 第 2、4.1 节。

/** 对称密钥的长度（字节）：Vault Key、DEK、各种 KEK、恢复密钥都是这个长度。 */
export const KEY_BYTES = 32;

/** 取 length 个密码学随机字节。 */
export function randomBytes(length: number): Uint8Array<ArrayBuffer> {
    return crypto.getRandomValues(new Uint8Array(length));
}

/** 生成一把新的 Vault Key。只在创建私密笔记本（以及将来轮换）时调用。 */
export function generateVaultKey(): Uint8Array<ArrayBuffer> {
    return randomBytes(KEY_BYTES);
}

/** 生成一把新的 DEK。每条笔记、每个文件夹、每个附件各有一把。 */
export function generateDek(): Uint8Array<ArrayBuffer> {
    return randomBytes(KEY_BYTES);
}

/** 生成一把新的恢复密钥（32 字节随机数）。显示给主人看的写法见 recovery-key.ts。 */
export function generateRecoveryKey(): Uint8Array<ArrayBuffer> {
    return randomBytes(KEY_BYTES);
}
