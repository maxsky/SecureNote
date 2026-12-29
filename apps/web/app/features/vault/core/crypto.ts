// 加密包的加载。
//
// @securenote/crypto 的主入口带着 libsodium，体积很大。它只在这里用动态 import() 加载：
// 第一次创建或解锁私密笔记本时才下载，首屏和普通区的代码里没有它（端到端测试会检查）。
// 不含 libsodium 的那部分（参数、盐、编解码、恢复密钥的格式、随机密钥）在 @securenote/crypto/lite 里，可以直接引用。
export type VaultCrypto = typeof import('@securenote/crypto');

let loading: Promise<VaultCrypto> | null = null;

/** 加载加密包。多次调用只加载一次；加载失败（断网）时下一次调用会重试。 */
export function loadVaultCrypto(): Promise<VaultCrypto> {
    loading ??= import('@securenote/crypto').catch((error: unknown) => {
        loading = null;
        throw error;
    });
    return loading;
}
