package cc.maxsky.securenote

import android.content.Context
import android.hardware.biometrics.BiometricManager
import android.hardware.biometrics.BiometricPrompt
import android.os.Build
import android.os.CancellationSignal
import android.security.keystore.KeyPermanentlyInvalidatedException
import android.security.keystore.KeyProperties
import android.util.Log
import cc.maxsky.securenote.device.KeystoreAes
import cc.maxsky.securenote.device.KeystoreErrors
import io.flutter.plugin.common.MethodCall
import io.flutter.plugin.common.MethodChannel
import java.util.concurrent.atomic.AtomicBoolean
import javax.crypto.Cipher
import javax.crypto.spec.GCMParameterSpec

/**
 * 指纹解锁私密笔记本（docs/15-mobile-client.md 第 6.1 节，D35）：Keystore 里一把 AES-256-GCM 密钥，每次加密、解密都要
 * 强生物识别，系统的指纹框和解密操作绑定（BiometricPrompt + CryptoObject）。不存数据：Dart 拿到 iv 和密文自己保存。
 * 从 M9 的试验台搬来（refs/spikes/m9 的 spikes/m9/bench），改动：没录指纹时建密钥报 noBiometrics；
 * 明文用完清零。
 *
 * 每个调用恰好回复一次：验证通过、出错、点按钮（「改用二级密码」「取消」）都会回复；没认出的手指不回复，指纹框继续等。
 * 错误码：invalidated（新增指纹后密钥失效；或者按过指纹却解不开，D52：有的手机上 StrongBox 里的密钥解密一律被拒）、
 * notFound（密钥没了，比如去掉了锁屏密码）、canceled、negative、lockout、lockoutPermanent、noBiometrics、hwUnavailable、
 * noHardware、error（其它验证错误）、failed（其它异常）。
 */
class VaultKeyChannel(private val context: Context) : MethodChannel.MethodCallHandler {
    companion object {
        const val NAME = "securenote/vaultKey"
        private const val TAG = "SNVaultKey"
    }

    override fun onMethodCall(call: MethodCall, result: MethodChannel.Result) {
        try {
            when (call.method) {
                "status" -> result.success(
                    mapOf(
                        "sdk" to Build.VERSION.SDK_INT,
                        "canAuthenticate" to canAuthenticate(),
                    ),
                )
                "create" -> result.success(create(call.argument<String>("alias")!!))
                "delete" -> {
                    KeystoreAes.keyStore().deleteEntry(call.argument<String>("alias")!!)
                    result.success(null)
                }
                "seal" -> seal(call, result)
                "open" -> open(call, result)
                else -> result.notImplemented()
            }
        } catch (e: Exception) {
            // 要求每次都验证的密钥，系统里一个生物识别都没录时建不了（IllegalStateException，可能包在
            // InvalidAlgorithmParameterException 里）
            val noBiometrics = generateSequence(e as Throwable) { it.cause }.any { it is IllegalStateException }
            // 只记方法名和异常（排查用），不记参数
            Log.w(TAG, "${call.method} failed: $e")
            result.error(if (call.method == "create" && noBiometrics) "noBiometrics" else "failed", e.toString(), null)
        }
    }

    /**
     * BiometricManager 的结果：0 可用，11 没录，12 没有硬件，1 暂时用不了，15 要先装安全更新。
     * Android 10 只有不分强弱的 canAuthenticate()。
     */
    private fun canAuthenticate(): Int = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
        context.getSystemService(BiometricManager::class.java)
            .canAuthenticate(BiometricManager.Authenticators.BIOMETRIC_STRONG)
    } else {
        @Suppress("DEPRECATION")
        context.getSystemService(BiometricManager::class.java).canAuthenticate()
    }

    /**
     * 新建（覆盖）一把密钥：每次使用都要强生物识别，新增指纹后失效，手机解锁着才能用（Android 13 起）；建在 TEE
     * （[KeystoreAes]，D52：以前建在 StrongBox 里的照旧用，关掉再开启指纹解锁时新建在 TEE）。
     *
     * Android 12、12L（API 31、32）上不设「手机解锁着才能用」：那两版的 Keystore 对这样的密钥（每次都要生物识别 +
     * 只在解锁时可用）要求开机以来有过一次生物识别留下的验证凭据，只用锁屏密码解过锁时加密就报
     * UserNotAuthenticatedException，指纹框都不出来（2026-12-08 在 Android 12 的模拟器上用探针比过：只用 PIN 解锁时失败，
     * 在锁屏界面用指纹解过一次之后就好；不设这一项时一直正常；13 起没有这个问题）。重启后第一次解锁必须用锁屏密码，
     * 这两版的用户经常会碰上。这把密钥每次使用都要按指纹，App 的指纹框弹不到锁屏界面上面去，少这一层影响很小。
     *
     * 回复里的 strongBox（用没用上 StrongBox）照旧给，现在总是 false。
     */
    private fun create(alias: String): Map<String, Any> {
        KeystoreAes.create(alias) {
            setUserAuthenticationRequired(true)
            setInvalidatedByBiometricEnrollment(true)
            setUnlockedDeviceRequired(Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU)
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                setUserAuthenticationParameters(0, KeyProperties.AUTH_BIOMETRIC_STRONG)
            } else {
                @Suppress("DEPRECATION")
                setUserAuthenticationValidityDurationSeconds(-1)
            }
        }
        return mapOf("strongBox" to false)
    }

    private fun seal(call: MethodCall, result: MethodChannel.Result) {
        val plaintext = call.argument<ByteArray>("plaintext")!!
        val key = KeystoreAes.key(call.argument<String>("alias")!!)
        if (key == null) {
            plaintext.fill(0)
            return result.error("notFound", "no key", null)
        }
        val cipher = Cipher.getInstance(KeystoreAes.TRANSFORMATION)
        try {
            cipher.init(Cipher.ENCRYPT_MODE, key)
        } catch (e: KeyPermanentlyInvalidatedException) {
            plaintext.fill(0)
            return result.error("invalidated", e.toString(), null)
        }
        authenticate(cipher, call, result, onDone = { plaintext.fill(0) }) { c, reply ->
            reply(mapOf("iv" to c.iv, "ciphertext" to c.doFinal(plaintext)))
        }
    }

    private fun open(call: MethodCall, result: MethodChannel.Result) {
        val key = KeystoreAes.key(call.argument<String>("alias")!!) ?: return result.error("notFound", "no key", null)
        val iv = call.argument<ByteArray>("iv")!!
        val ciphertext = call.argument<ByteArray>("ciphertext")!!
        val cipher = Cipher.getInstance(KeystoreAes.TRANSFORMATION)
        try {
            cipher.init(Cipher.DECRYPT_MODE, key, GCMParameterSpec(KeystoreAes.TAG_BITS, iv))
        } catch (e: KeyPermanentlyInvalidatedException) {
            return result.error("invalidated", e.toString(), null)
        }
        authenticate(cipher, call, result) { c, reply ->
            val plain = c.doFinal(ciphertext)
            // 回复时同步编码进消息，之后这一份就可以清零了
            try {
                reply(plain)
            } finally {
                plain.fill(0)
            }
        }
    }

    /**
     * 弹系统的指纹框，验证通过后用解锁了的 cipher 做 [finish]。[onDone]：不管结果如何，结束时做一次（清零明文）。
     */
    private fun authenticate(
        cipher: Cipher,
        call: MethodCall,
        result: MethodChannel.Result,
        onDone: () -> Unit = {},
        finish: (Cipher, (Any) -> Unit) -> Unit,
    ) {
        val replied = AtomicBoolean(false)
        fun reply(block: () -> Unit) {
            if (replied.compareAndSet(false, true)) {
                try {
                    block()
                } finally {
                    onDone()
                }
            }
        }
        val executor = context.mainExecutor
        val builder = BiometricPrompt.Builder(context)
            .setTitle(call.argument<String>("title") ?: "")
            .setNegativeButton(call.argument<String>("negative") ?: "Cancel", executor) { _, _ ->
                reply { result.error("negative", "negative button", null) }
            }
        call.argument<String>("subtitle")?.let { builder.setSubtitle(it) }
        call.argument<String>("description")?.let { builder.setDescription(it) }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            builder.setAllowedAuthenticators(BiometricManager.Authenticators.BIOMETRIC_STRONG)
        }
        builder.setConfirmationRequired(false)
        builder.build().authenticate(
            BiometricPrompt.CryptoObject(cipher),
            CancellationSignal(),
            executor,
            object : BiometricPrompt.AuthenticationCallback() {
                override fun onAuthenticationSucceeded(r: BiometricPrompt.AuthenticationResult) {
                    reply {
                        try {
                            finish(r.cryptoObject!!.cipher!!) { value -> result.success(value) }
                        } catch (e: Exception) {
                            // 解密时认证标签对不上：这把密钥解不开这个数据块，按失效处理（KeystoreErrors）
                            val code = KeystoreErrors.afterAuthentication(e, decrypting = call.method == "open")
                            Log.w(TAG, "${call.method} after authentication failed: $code $e")
                            result.error(code, e.toString(), null)
                        }
                    }
                }

                override fun onAuthenticationError(code: Int, message: CharSequence) {
                    reply { result.error(errorName(code), "$code: $message", code) }
                }
            },
        )
    }

    private fun errorName(code: Int): String = when (code) {
        BiometricPrompt.BIOMETRIC_ERROR_USER_CANCELED, BiometricPrompt.BIOMETRIC_ERROR_CANCELED -> "canceled"
        // 点指纹框上的按钮时不走这里（走 setNegativeButton 的回调），没有公开的错误码
        BiometricPrompt.BIOMETRIC_ERROR_LOCKOUT -> "lockout"
        BiometricPrompt.BIOMETRIC_ERROR_LOCKOUT_PERMANENT -> "lockoutPermanent"
        BiometricPrompt.BIOMETRIC_ERROR_NO_BIOMETRICS -> "noBiometrics"
        BiometricPrompt.BIOMETRIC_ERROR_HW_UNAVAILABLE -> "hwUnavailable"
        BiometricPrompt.BIOMETRIC_ERROR_HW_NOT_PRESENT -> "noHardware"
        else -> "error"
    }
}
