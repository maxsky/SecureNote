// @securenote/crypto：客户端的密码学实现。规范见 docs/06-crypto-spec.md。
//
//   - 密钥派生：主密码 → 登录认证值；二级密码、恢复密钥、Passkey 的 PRF 输出 → 各自的 KEK 和认证值
//   - 密文信封：XChaCha20-Poly1305，附加认证数据把密文绑定到它所属的位置
//   - 密钥槽与 DEK 的包裹
//   - 附件内容的分块加解密
//   - 恢复密钥的显示格式
//
// 这个入口会引入 libsodium，体积大，要按需加载：口令派生（Argon2id）放在 Web Worker 里，
// 加解密在主线程用，但只在用到私密笔记本时才动态引入，不能出现在首屏的包里。
// 只需要参数、盐、编解码、恢复密钥格式和尺寸换算的地方用 @securenote/crypto/lite。
//
// src/internal/ 下的东西不从这里导出：那里有能指定 nonce 的加密函数，只给测试和生成测试向量的脚本用。
export * from './lite';
export { type ChunkAad, decryptBytes, decryptChunk, encryptBytes, encryptChunk } from './chunks';
export {
    ENVELOPE_OVERHEAD_BYTES,
    envelopeFromText,
    envelopeToText,
    openEnvelope,
    openJson,
    sealEnvelope,
    sealJson,
} from './envelope';
export { ENVELOPE_KIND, ENVELOPE_VERSION, type EnvelopeAad, type EnvelopeKind } from './envelope-format';
export {
    argon2id,
    deriveLoginAuth,
    derivePrfKek,
    deriveRecoveryKeys,
    deriveVaultPasswordKeys,
    HKDF_INFO_PREFIX,
    hkdfSha256,
    LOGIN_AUTH_LABEL,
    PRF_KEK_LABEL,
    RECOVERY_AUTH_LABEL,
    RECOVERY_KEK_LABEL,
    type UnlockKeys,
    VAULT_AUTH_LABEL,
    VAULT_KEK_LABEL,
} from './kdf';
export { type KeyslotAad, unwrapDek, unwrapVaultKey, wrapDek, type WrappedDekAad, wrapVaultKey } from './keyslot';
