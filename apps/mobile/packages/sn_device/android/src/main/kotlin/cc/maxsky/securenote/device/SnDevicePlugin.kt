package cc.maxsky.securenote.device

import android.app.KeyguardManager
import android.content.Context
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.security.keystore.KeyInfo
import android.security.keystore.KeyPermanentlyInvalidatedException
import android.security.keystore.UserNotAuthenticatedException
import android.util.Log
import io.flutter.embedding.engine.plugins.FlutterPlugin
import io.flutter.plugin.common.MethodCall
import io.flutter.plugin.common.MethodChannel
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors
import javax.crypto.AEADBadTagException
import javax.crypto.Cipher
import javax.crypto.SecretKey
import javax.crypto.SecretKeyFactory
import javax.crypto.spec.GCMParameterSpec

/**
 * 本地库的密钥只在手机解锁时可用（docs/15-mobile-client.md 第 4.2 节，D44）。
 *
 * Keystore 里一把全 App 共用的 AES-256-GCM 密钥 `securenote.localdb`：手机解锁着才能用
 * （setUnlockedDeviceRequired），不要求指纹，建在 TEE（[KeystoreAes]，D52）。它包住每个实例的库密钥，
 * 包好的 iv 和密文由 Dart 存进安全存储。做成插件而不放在 MainActivity 里：后台同步（workmanager）另起的 Flutter 引擎
 * 只注册插件。
 *
 * 方法：status（系统版本、有没有设锁屏密码、现在锁没锁）、wrap、unwrap、deleteKey、keyInfo；rootSignals（root 的原始信号，
 * RootSignals.kt，M13 阶段 1：只在前台用，放在这里是为了和 Keystore 的操作共用后台线程、在 JVM 上单元测试证书链的核对）。
 * 错误码：locked（手机锁着）、notFound（没有这把密钥）、invalidated（系统让它永久失效了）、badData（密文对不上：
 * 包它的是另一把已经删掉的密钥）、failed（其它异常）。App 最低 Android 10，用到的接口都有。
 * Keystore 的操作在后台线程做，回复交回主线程；前台和后台同步两个引擎的插件实例在进程里排队用 Keystore（[keyLock]）。
 * 明文用完清零。
 */
class SnDevicePlugin : FlutterPlugin, MethodChannel.MethodCallHandler {
    companion object {
        const val CHANNEL = "securenote/device"
        const val ALIAS = "securenote.localdb"
        private const val TAG = "SNDevice"

        /**
         * 前台和后台同步的引擎各有一个插件实例（同一个进程），各有各的后台线程：用 Keystore 的操作在这里排队。
         * 不然两边同时发现还没有密钥、各建一把，后建的冲掉先建的，先建的那把包好的就再也解不开
         */
        private val keyLock = Any()
    }

    private var channel: MethodChannel? = null
    private lateinit var context: Context
    private val worker: ExecutorService = Executors.newSingleThreadExecutor()
    private val main = Handler(Looper.getMainLooper())

    override fun onAttachedToEngine(binding: FlutterPlugin.FlutterPluginBinding) {
        context = binding.applicationContext
        channel = MethodChannel(binding.binaryMessenger, CHANNEL).also { it.setMethodCallHandler(this) }
    }

    override fun onDetachedFromEngine(binding: FlutterPlugin.FlutterPluginBinding) {
        channel?.setMethodCallHandler(null)
        channel = null
    }

    private val keyguard: KeyguardManager
        get() = context.getSystemService(KeyguardManager::class.java)

    override fun onMethodCall(call: MethodCall, result: MethodChannel.Result) {
        when (call.method) {
            "status" -> result.success(
                mapOf(
                    "sdk" to Build.VERSION.SDK_INT,
                    "secure" to keyguard.isDeviceSecure,
                    "locked" to keyguard.isDeviceLocked,
                ),
            )
            "wrap", "unwrap", "deleteKey", "keyInfo", "rootSignals" -> worker.execute { run(call, result) }
            else -> result.notImplemented()
        }
    }

    private fun run(call: MethodCall, result: MethodChannel.Result) {
        fun reply(block: () -> Unit) {
            main.post(block)
        }
        try {
            when (call.method) {
                "wrap" -> {
                    val plaintext = call.argument<ByteArray>("plaintext")!!
                    try {
                        val sealed = synchronized(keyLock) { wrap(plaintext) }
                        reply { result.success(sealed) }
                    } finally {
                        plaintext.fill(0)
                    }
                }
                "unwrap" -> {
                    val iv = call.argument<ByteArray>("iv")!!
                    val ciphertext = call.argument<ByteArray>("ciphertext")!!
                    val plain = synchronized(keyLock) { unwrap(iv, ciphertext) }
                    if (plain == null) return reply { result.error("notFound", "no key", null) }
                    // 回复时同步编码进消息，之后这一份就可以清零了
                    reply {
                        try {
                            result.success(plain)
                        } finally {
                            plain.fill(0)
                        }
                    }
                }
                "deleteKey" -> {
                    synchronized(keyLock) { KeystoreAes.keyStore().deleteEntry(ALIAS) }
                    reply { result.success(null) }
                }
                "keyInfo" -> {
                    val info = synchronized(keyLock) { keyInfo() }
                    reply { result.success(info) }
                }
                "rootSignals" -> {
                    val signals = RootSignals(context).collect()
                    reply { result.success(signals) }
                }
            }
        } catch (e: Exception) {
            val code = classify(e)
            // 只记方法名、异常的类型和错误码（排查各版本的表现用），不记参数
            Log.w(TAG, "${call.method} failed: $code ${describe(e)}")
            reply { result.error(code, describe(e), null) }
        }
    }

    private fun key(): SecretKey? = KeystoreAes.key(ALIAS)

    /** 包住 [plaintext]。还没有密钥时先建；系统让它失效了就删掉重建（手里有明文，重新包就行） */
    private fun wrap(plaintext: ByteArray): Map<String, ByteArray> {
        val cipher = Cipher.getInstance(KeystoreAes.TRANSFORMATION)
        try {
            cipher.init(Cipher.ENCRYPT_MODE, key() ?: create())
        } catch (e: KeyPermanentlyInvalidatedException) {
            cipher.init(Cipher.ENCRYPT_MODE, create())
        }
        return mapOf("iv" to cipher.iv, "ciphertext" to cipher.doFinal(plaintext))
    }

    /** 解开；没有这把密钥时返回 null */
    private fun unwrap(iv: ByteArray, ciphertext: ByteArray): ByteArray? {
        val key = key() ?: return null
        val cipher = Cipher.getInstance(KeystoreAes.TRANSFORMATION)
        cipher.init(Cipher.DECRYPT_MODE, key, GCMParameterSpec(KeystoreAes.TAG_BITS, iv))
        return cipher.doFinal(ciphertext)
    }

    /** 新建（覆盖）密钥：手机解锁着才能用，不要求验证，建在 TEE */
    private fun create(): SecretKey = KeystoreAes.create(ALIAS) { setUnlockedDeviceRequired(true) }

    /** 密钥在哪里（排查、验收用）：没有时返回 null */
    private fun keyInfo(): Map<String, Any?>? {
        val key = key() ?: return null
        val factory = SecretKeyFactory.getInstance(key.algorithm, KeystoreAes.PROVIDER)
        val info = factory.getKeySpec(key, KeyInfo::class.java) as KeyInfo
        return mapOf(
            "securityLevel" to if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) info.securityLevel else null,
            "insideSecureHardware" to @Suppress("DEPRECATION") info.isInsideSecureHardware,
        )
    }

    private fun classify(e: Throwable): String {
        val chain = generateSequence(e) { it.cause }.toList()
        return when {
            chain.any { it is KeyPermanentlyInvalidatedException } -> "invalidated"
            chain.any { it is UserNotAuthenticatedException } -> "locked"
            chain.any { it is AEADBadTagException } -> "badData"
            // 各版本锁着时抛的不一样（有的是 KeyStoreException）：手机锁着就算 locked
            keyguard.isDeviceLocked -> "locked"
            else -> "failed"
        }
    }

    /** 异常链上每一层的类型，Android 13 起再带 Keystore 的错误码 */
    private fun describe(e: Throwable): String =
        generateSequence(e) { it.cause }.joinToString(" <- ") { cause ->
            val code = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
                cause is android.security.KeyStoreException
            ) {
                "(${cause.numericErrorCode})"
            } else {
                ""
            }
            cause.javaClass.simpleName + code
        }
}
