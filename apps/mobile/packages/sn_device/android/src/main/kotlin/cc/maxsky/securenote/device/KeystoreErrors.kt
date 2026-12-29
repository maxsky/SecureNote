package cc.maxsky.securenote.device

import javax.crypto.AEADBadTagException

/**
 * 要求验证的 Keystore 密钥，验证通过之后加密、解密出错时回给 Dart 的错误名：私密笔记本的指纹解锁（App 的
 * VaultKeyChannel.kt）、验证码器的设备槽（App 的 OtpChannel.kt）共用。纯 JVM，单元测试在电脑上跑（KeystoreErrorsTest）。
 */
object KeystoreErrors {
    /**
     * 验证通过之后出错。解密时 GCM 的认证标签对不上（异常链里有 AEADBadTagException）报 invalidated：这把密钥解不开这份数据，
     * 再验证也一样（D52：有的手机上建在 StrongBox 里的 AES-GCM 密钥加密成功、解密一律被拒），Dart 那边走「钥匙失效了」。
     * 别的（包括加密时出错）报 failed
     */
    fun afterAuthentication(e: Throwable, decrypting: Boolean): String =
        if (decrypting && badTag(e)) "invalidated" else "failed"

    /** 异常链里有 GCM 认证标签对不上 */
    fun badTag(e: Throwable): Boolean = generateSequence(e) { it.cause }.any { it is AEADBadTagException }
}
