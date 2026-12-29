package cc.maxsky.securenote.device

import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import java.security.KeyStore
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey

/**
 * Keystore 里 AES-256-GCM 密钥的共同写法。三处都从这里建：本地库（本插件的 [SnDevicePlugin]）、私密笔记本的指纹解锁
 * （App 的 VaultKeyChannel.kt）、验证码器的设备槽（App 的 OtpChannel.kt）。App 经 Flutter 的插件依赖用到这里。
 *
 * 一律建在 TEE，不放进 StrongBox（D52，docs/15-mobile-client.md 第 4.7 节）：一台 Android 16 的手机（StrongBox 是
 * JavaCard 的安全芯片）上，建在 StrongBox 里的 AES-GCM 密钥加密成功、解密一律被拒（Keystore 报 VERIFICATION_FAILED，
 * Java 这边是 AEADBadTagException），三处都解不开；别的项目在别的手机上也碰到过 StrongBox 里的 AES-GCM 用着用着就解不开。
 * 以前建在 StrongBox 里的照旧用原来的别名读，下次新建时到 TEE；解不开的照旧按密钥失效处理。
 */
object KeystoreAes {
    const val PROVIDER = "AndroidKeyStore"
    const val TRANSFORMATION = "AES/GCM/NoPadding"

    /** GCM 认证标签的长度（位） */
    const val TAG_BITS = 128

    fun keyStore(): KeyStore = KeyStore.getInstance(PROVIDER).apply { load(null) }

    /** 别名 [alias] 的密钥；没有时为 null */
    fun key(alias: String): SecretKey? = keyStore().getKey(alias, null) as SecretKey?

    /**
     * 新建（覆盖）别名 [alias] 的密钥：AES-256、GCM、不填充，建在 TEE。[configure] 加上各自的要求（要不要验证、
     * 手机解锁着才能用、新增指纹后失效）。建不出来时抛出（比如要求验证、手机却没有锁屏密码或没录指纹）
     */
    fun create(alias: String, configure: KeyGenParameterSpec.Builder.() -> Unit = {}): SecretKey {
        keyStore().deleteEntry(alias)
        val spec = KeyGenParameterSpec.Builder(alias, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
            .setKeySize(256)
            .apply(configure)
            .setIsStrongBoxBacked(false)
            .build()
        val generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, PROVIDER)
        generator.init(spec)
        return generator.generateKey()
    }
}
