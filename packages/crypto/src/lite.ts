// @securenote/crypto/lite：不含 libsodium 的部分。
//
// libsodium 体积大，而且一引入就会初始化。主线程只需要参数与下限检查、盐、编解码、
// 恢复密钥的显示格式、附件分块的尺寸换算和各种随机值，从这里引用；
// 真正做派生和加解密的函数在包的主入口里，放在 Web Worker 中使用。
export { fromBase64Url, toBase64Url } from './base64url';
export {
    CHUNK_CIPHER_BYTES,
    CHUNK_PLAIN_BYTES,
    CHUNK_TAG_BYTES,
    chunkCount,
    cipherSize,
    generateNoncePrefix,
    MAX_CHUNK_COUNT,
    NONCE_PREFIX_BYTES,
    plainSize,
} from './chunk-layout';
export { DecryptError, InvalidRecoveryKeyError, type InvalidRecoveryKeyReason } from './errors';
export {
    assertKdfParams,
    DEFAULT_KDF_PARAMS,
    generateSalt,
    KDF_CEILING,
    KDF_FLOOR,
    type KdfParams,
    SALT_BYTES,
    UnsupportedKdfParamsError,
    WeakKdfParamsError,
} from './params';
export { generateDek, generateRecoveryKey, generateVaultKey, KEY_BYTES } from './random';
export {
    formatRecoveryKey,
    parseRecoveryKey,
    RECOVERY_KEY_BYTES,
    RECOVERY_KEY_CHARS,
    RECOVERY_KEY_GROUP_CHARS,
} from './recovery-key';
