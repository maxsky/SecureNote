package cc.maxsky.securenote

import android.Manifest
import android.app.Activity
import android.app.KeyguardManager
import android.content.ClipData
import android.content.ClipDescription
import android.content.ClipboardManager
import android.content.Intent
import android.content.pm.PackageManager
import android.hardware.biometrics.BiometricManager
import android.hardware.biometrics.BiometricPrompt
import android.os.Build
import android.os.CancellationSignal
import android.os.PersistableBundle
import android.provider.DocumentsContract
import android.provider.Settings
import android.security.keystore.KeyPermanentlyInvalidatedException
import android.security.keystore.KeyProperties
import android.net.Uri
import android.util.Log
import cc.maxsky.otpward.OtpWardFiles
import cc.maxsky.otpward.OtpWardJni
import cc.maxsky.securenote.device.KeystoreAes
import cc.maxsky.securenote.device.KeystoreErrors
import io.flutter.plugin.common.MethodCall
import io.flutter.plugin.common.MethodChannel
import java.nio.CharBuffer
import java.util.concurrent.atomic.AtomicBoolean
import javax.crypto.Cipher
import javax.crypto.spec.GCMParameterSpec

/**
 * 验证码器（M13）在这台手机上的设备槽（docs/06-crypto-spec.md 第 9.7 节，docs/15-mobile-client.md 第 6.9 节）：
 * Keystore 里一把 AES-256-GCM 密钥加密根密钥。根密钥只在 OTPWard 的锁定内存和这里一闪而过的数组里，Dart 拿不到：
 * 包好时由 [OtpWardJni.withRootKey] 借出、用完清零；解开后马上 [OtpWardJni.importRootKey] 交进去、清零，Dart 只收到「好了」。
 *
 * - Android 11 起：强生物识别或锁屏凭据（PIN、图案、密码）都行，每次使用都要验证，解密和系统的验证框绑定（CryptoObject）。
 *   允许锁屏凭据时系统的验证框不能放别的按钮，「用恢复密钥」在 App 自己的界面上。
 * - Android 10：系统不支持「允许锁屏凭据又绑定单次操作」，改成验证后 5 秒内可用的密钥，验证框过了马上用。
 * - 加减指纹、改锁屏密码不影响；去掉锁屏、手机重置后密钥失效（invalidated、notFound），这时用恢复密钥或旧手机。
 *   验证通过了却解不开（认证标签对不上，D52：有的手机上 StrongBox 里的密钥解密一律被拒）也报 invalidated。
 *
 * 还有：把新的恢复密钥放到剪贴板（标成敏感，30 秒后清空，[ClipboardClear]）；让主人选一个位置新建文件，把文件描述符交给
 * Dart 再交给 OTPWard 写恢复密钥（内容不经过 Java 和 Dart 的堆）。
 * 阶段 7：粘贴 `otpauth://` 链接（剪贴板的文字转成字节直接交给 OTPWard，字节随即清零；认出来了就清空剪贴板，
 * 剪贴板读出来的那份 String 在 Java 的堆里清不掉）；
 * 选一张图片，把文件描述符交给 Dart 再交给 OTPWard 找二维码；复制验证码（同样标成敏感、30 秒后清空）；
 * 扫码用的相机权限（问一下；永久拒绝了就打开系统设置里本 App 的页面，打开就回复，离开 1 分钟后验证码器上锁）。
 * 相机画面见 [OtpScanner]。
 * 阶段 8：选一个文件导入（文件描述符交给 OTPWard；加密的文件输完密码要重读，记着最近选的那个）；导出时新建的文件
 * 中途失败就删掉写了一半的；写好了、导入结束了就忘掉这两个文件。
 *
 * 错误码：invalidated、notFound、canceled、lockout、lockoutPermanent、noCredential（手机没设锁屏）、hwUnavailable、
 * error（其它验证错误）、otpward（OTPWard 返回的状态码在 details 里）、failed（其它异常）。
 */
class OtpChannel(private val activity: Activity) : MethodChannel.MethodCallHandler {
    companion object {
        const val NAME = "securenote/otp"
        const val CREATE_DOCUMENT = 0x07F1
        const val OPEN_IMAGE = 0x07F2
        const val OPEN_DOCUMENT = 0x07F3
        const val CAMERA_REQUEST = 0x07F4
        private const val TAG = "SNOtp"

        // Android 10 的密钥：验证后这么多秒内可用
        private const val LEGACY_VALIDITY_SECONDS = 5

        // 恢复密钥放进剪贴板后多久清空
        private const val CLIPBOARD_SECONDS = 30L

        // 粘贴的文字最多交给 OTPWard 这么多：它放扫到的内容的地方就这么大（SCAN_MAX，二维码最多装的字节数），
        // 再长的它也回 ERR_TOO_LARGE。按字符数先拦下，不把一大段文字转成字节
        private const val PASTE_MAX = 2953

        // 待回复的系统界面（选位置新建文件、选文件、选图片、相机权限）和最近的文件放在这里，跟着进程和缓存的引擎，
        // 不跟着 Activity：系统界面开着时换壁纸、改主题色会重建 Activity，结果交给新的 Activity 的通道
        // （每个 Activity 一份），放在通道里就丢了，Dart 那边一直等着（安全审查 A-10）。都在主线程上用
        private var pendingDocument: MethodChannel.Result? = null
        private var pendingOpen: MethodChannel.Result? = null
        private var pendingImage: MethodChannel.Result? = null
        private var pendingCamera: MethodChannel.Result? = null

        // 最近选来导入的文件（加密的要输完密码再读一次）、最近新建的文件（导出失败时删掉写了一半的）。
        // 导出、存好恢复密钥、导入结束时 Dart 叫忘掉（forgetDocuments），之后不会删错、读错
        private var openedUri: Uri? = null
        private var createdUri: Uri? = null

        /**
         * Activity 真的要结束了（不是重建）：系统界面的结果不会再来，待回复的都按取消回复（相机权限按没给），
         * Dart 那边不一直等着（等着的话验证码器、应用锁一直当作开着系统界面）
         */
        fun abandonPending() {
            pendingDocument?.success(null)
            pendingOpen?.success(null)
            pendingImage?.success(null)
            pendingCamera?.success("denied")
            pendingDocument = null
            pendingOpen = null
            pendingImage = null
            pendingCamera = null
        }
    }

    override fun onMethodCall(call: MethodCall, result: MethodChannel.Result) {
        try {
            when (call.method) {
                "status" -> result.success(
                    mapOf(
                        "sdk" to Build.VERSION.SDK_INT,
                        "deviceSecure" to keyguard().isDeviceSecure,
                        "canAuthenticate" to canAuthenticate(),
                    ),
                )
                "seal" -> seal(call, result)
                "open" -> open(call, result)
                "delete" -> {
                    KeystoreAes.keyStore().deleteEntry(call.argument<String>("alias")!!)
                    result.success(null)
                }
                "copyRecoveryKey" -> copyRecoveryKey(result)
                "createDocument" -> createDocument(call, result)
                "deleteCreatedDocument" -> deleteCreatedDocument(result)
                "openDocument" -> openDocument(result)
                "reopenDocument" -> reopenDocument(result)
                "forgetDocuments" -> {
                    openedUri = null
                    createdUri = null
                    result.success(null)
                }
                "pasteScan" -> pasteScan(result)
                "pickImage" -> pickImage(result)
                "copyCode" -> copyCode(call, result)
                "requestCamera" -> requestCamera(result)
                "openAppSettings" -> openAppSettings(result)
                else -> result.notImplemented()
            }
        } catch (e: Exception) {
            // 只记方法名和异常（排查用），不记参数
            Log.w(TAG, "${call.method} failed: $e")
            result.error("failed", e.toString(), null)
        }
    }

    private fun keyguard(): KeyguardManager = activity.getSystemService(KeyguardManager::class.java)

    private val legacy get() = Build.VERSION.SDK_INT < Build.VERSION_CODES.R

    /** BiometricManager 的结果：0 可用（有锁屏），11 没录，12 没有硬件，1 暂时用不了。Android 10 只看有没有锁屏 */
    private fun canAuthenticate(): Int = if (!legacy) {
        activity.getSystemService(BiometricManager::class.java).canAuthenticate(
            BiometricManager.Authenticators.BIOMETRIC_STRONG or BiometricManager.Authenticators.DEVICE_CREDENTIAL,
        )
    } else if (keyguard().isDeviceSecure) {
        0
    } else {
        11
    }

    /**
     * 新建（覆盖）一把密钥，建在 TEE（[KeystoreAes]，D52：以前建在 StrongBox 里的照旧用，下次重新包根密钥时新建在 TEE）。
     * 和私密笔记本的那把一样，Android 12、12L 上不设「手机解锁着才能用」（VaultKeyChannel 里写了原因）。
     */
    private fun createKey(alias: String) {
        KeystoreAes.create(alias) {
            setUserAuthenticationRequired(true)
            setInvalidatedByBiometricEnrollment(false)
            setUnlockedDeviceRequired(Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU)
            if (!legacy) {
                setUserAuthenticationParameters(
                    0,
                    KeyProperties.AUTH_BIOMETRIC_STRONG or KeyProperties.AUTH_DEVICE_CREDENTIAL,
                )
            } else {
                @Suppress("DEPRECATION")
                setUserAuthenticationValidityDurationSeconds(LEGACY_VALIDITY_SECONDS)
            }
        }
    }

    /** 包好已经在 OTPWard 里的根密钥（启用、换手机收到之后）。返回 iv、密文和用没用上 StrongBox（现在总是 false） */
    private fun seal(call: MethodCall, result: MethodChannel.Result) {
        if (!keyguard().isDeviceSecure) return result.error("noCredential", "no lock screen", null)
        val alias = call.argument<String>("alias")!!
        val aad = call.argument<ByteArray>("aad")!!
        try {
            createKey(alias)
        } catch (e: Exception) {
            // 没有锁屏时建不了要求验证的密钥
            val noCredential = generateSequence(e as Throwable) { it.cause }.any { it is IllegalStateException }
            Log.w(TAG, "create failed: $e")
            return result.error(if (noCredential) "noCredential" else "failed", e.toString(), null)
        }
        val key = KeystoreAes.key(alias) ?: return result.error("notFound", "no key", null)
        val init = { Cipher.getInstance(KeystoreAes.TRANSFORMATION).apply { init(Cipher.ENCRYPT_MODE, key) } }
        withCipher(call, result, init) { cipher, reply ->
            cipher.updateAAD(aad)
            val (status, sealed) = OtpWardJni.withRootKey { root -> cipher.doFinal(root) }
            if (status != OtpWardJni.OK || sealed == null) {
                reply { result.error("otpward", "export failed", status) }
            } else {
                reply { result.success(mapOf("iv" to cipher.iv, "ciphertext" to sealed, "strongBox" to false)) }
            }
        }
    }

    /** 解开根密钥，直接交给 OTPWard。成功时回复 null */
    private fun open(call: MethodCall, result: MethodChannel.Result) {
        val alias = call.argument<String>("alias")!!
        val key = KeystoreAes.key(alias) ?: return result.error("notFound", "no key", null)
        val iv = call.argument<ByteArray>("iv")!!
        val ciphertext = call.argument<ByteArray>("ciphertext")!!
        val aad = call.argument<ByteArray>("aad")!!
        val init = {
            Cipher.getInstance(KeystoreAes.TRANSFORMATION).apply {
                init(Cipher.DECRYPT_MODE, key, GCMParameterSpec(KeystoreAes.TAG_BITS, iv))
            }
        }
        withCipher(call, result, init) { cipher, reply ->
            cipher.updateAAD(aad)
            val root = cipher.doFinal(ciphertext)
            // importRootKey 拷进锁定内存后自己清零 root，失败时也清
            val status = OtpWardJni.importRootKey(root)
            reply { if (status == OtpWardJni.OK) result.success(null) else result.error("otpward", "import failed", status) }
        }
    }

    /**
     * 弹系统的验证框，通过后用 cipher 做 [finish]。Android 11 起 cipher 先初始化、和验证框绑定；Android 10 验证过了
     * 再初始化（5 秒内有效）。每个调用恰好回复一次。
     */
    private fun withCipher(
        call: MethodCall,
        result: MethodChannel.Result,
        init: () -> Cipher,
        finish: (Cipher, (() -> Unit) -> Unit) -> Unit,
    ) {
        val replied = AtomicBoolean(false)
        fun reply(block: () -> Unit) {
            if (replied.compareAndSet(false, true)) block()
        }
        val bound: Cipher? = if (!legacy) {
            try {
                init()
            } catch (e: KeyPermanentlyInvalidatedException) {
                return result.error("invalidated", e.toString(), null)
            }
        } else {
            null
        }
        fun done(cipher: Cipher) {
            try {
                finish(cipher, ::reply)
            } catch (e: Exception) {
                // 解密时认证标签对不上：这把密钥解不开这个设备槽，按失效处理（KeystoreErrors）
                val code = KeystoreErrors.afterAuthentication(e, decrypting = call.method == "open")
                Log.w(TAG, "${call.method} after authentication failed: $code $e")
                reply { result.error(code, e.toString(), null) }
            }
        }
        val executor = activity.mainExecutor
        val builder = BiometricPrompt.Builder(activity)
            .setTitle(call.argument<String>("title") ?: "")
            .setConfirmationRequired(false)
        call.argument<String>("subtitle")?.let { builder.setSubtitle(it) }
        call.argument<String>("description")?.let { builder.setDescription(it) }
        if (!legacy) {
            builder.setAllowedAuthenticators(
                BiometricManager.Authenticators.BIOMETRIC_STRONG or BiometricManager.Authenticators.DEVICE_CREDENTIAL,
            )
        } else {
            @Suppress("DEPRECATION")
            builder.setDeviceCredentialAllowed(true)
        }
        val callback = object : BiometricPrompt.AuthenticationCallback() {
            override fun onAuthenticationSucceeded(r: BiometricPrompt.AuthenticationResult) {
                if (replied.get()) return
                if (bound != null) {
                    val cipher = r.cryptoObject?.cipher ?: return reply { result.error("failed", "no cipher", null) }
                    done(cipher)
                    return
                }
                val cipher = try {
                    init()
                } catch (e: KeyPermanentlyInvalidatedException) {
                    return reply { result.error("invalidated", e.toString(), null) }
                } catch (e: Exception) {
                    Log.w(TAG, "${call.method} init failed: $e")
                    return reply { result.error("failed", e.toString(), null) }
                }
                done(cipher)
            }

            override fun onAuthenticationError(code: Int, message: CharSequence) {
                reply { result.error(errorName(code), "$code: $message", code) }
            }
        }
        val prompt = builder.build()
        if (bound != null) {
            prompt.authenticate(BiometricPrompt.CryptoObject(bound), CancellationSignal(), executor, callback)
        } else {
            prompt.authenticate(CancellationSignal(), executor, callback)
        }
    }

    private fun errorName(code: Int): String = when (code) {
        BiometricPrompt.BIOMETRIC_ERROR_USER_CANCELED, BiometricPrompt.BIOMETRIC_ERROR_CANCELED -> "canceled"
        BiometricPrompt.BIOMETRIC_ERROR_LOCKOUT -> "lockout"
        BiometricPrompt.BIOMETRIC_ERROR_LOCKOUT_PERMANENT -> "lockoutPermanent"
        BiometricPrompt.BIOMETRIC_ERROR_NO_DEVICE_CREDENTIAL -> "noCredential"
        BiometricPrompt.BIOMETRIC_ERROR_HW_UNAVAILABLE -> "hwUnavailable"
        else -> "error"
    }

    /** 新的恢复密钥放进剪贴板，标成敏感，30 秒后清空。返回系统是不是自己会提示「已复制」 */
    private fun copyRecoveryKey(result: MethodChannel.Result) {
        val clipboard = activity.getSystemService(ClipboardManager::class.java)
        val (status, _) = OtpWardJni.withRecoveryKeyText { text ->
            clipboard.setPrimaryClip(sensitiveClip(CharBuffer.wrap(text)))
        }
        if (status != OtpWardJni.OK) return result.error("otpward", "no recovery key", status)
        ClipboardClear.schedule(activity, CLIPBOARD_SECONDS)
        result.success(Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU)
    }

    /** 标成敏感的一段文字（不进系统的剪贴板历史、预览里不显示），带上「到时清空」的记号（[ClipboardClear.MARK]） */
    private fun sensitiveClip(text: CharSequence): ClipData = ClipData.newPlainText("", text).apply {
        description.extras = PersistableBundle().apply {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                putBoolean(ClipDescription.EXTRA_IS_SENSITIVE, true)
            } else {
                putBoolean("android.content.extra.IS_SENSITIVE", true)
            }
            putBoolean(ClipboardClear.MARK, true)
        }
    }

    /** 复制验证码：标成敏感，30 秒后清空。返回系统是不是自己会提示「已复制」 */
    private fun copyCode(call: MethodCall, result: MethodChannel.Result) {
        val code = call.argument<String>("code") ?: return result.error("failed", "no code", null)
        activity.getSystemService(ClipboardManager::class.java).setPrimaryClip(sensitiveClip(code))
        ClipboardClear.schedule(activity, CLIPBOARD_SECONDS)
        result.success(Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU)
    }

    /**
     * 剪贴板里的文字交给 OTPWard（它认得出是不是 `otpauth://` 链接、Google Authenticator 的导出码、换手机的码）。
     * 认出来了就马上清空剪贴板：这些都带着种子或密钥，不能留给别的 App、输入法和剪贴板历史；认不出的文字不动。
     * 只取文字本身，不用 coerceToText：剪贴板里是别的 App 放的 content URI 时，它会在主线程上把整个流读进内存
     * （安全审查 A-11）。回复 OTPWard 的状态码；剪贴板里没有文字时回复 null
     */
    private fun pasteScan(result: MethodChannel.Result) {
        val clipboard = activity.getSystemService(ClipboardManager::class.java)
        val clip = clipboard.primaryClip
        val text = clip?.takeIf { it.itemCount > 0 }?.getItemAt(0)?.text
        if (text.isNullOrEmpty()) return result.success(null)
        // 太长的不转成字节，照 OTPWard 的说法回 ERR_TOO_LARGE
        if (text.length > PASTE_MAX) return result.success(OtpWardJni.ERR_TOO_LARGE)
        // scanText 用完（成功失败都）把字节清零
        val status = OtpWardJni.scanText(text.toString().trim().toByteArray(Charsets.UTF_8))
        if (status == OtpWardJni.OK) clipboard.clearPrimaryClip()
        result.success(status)
    }

    /** 让主人选一张图片，回复打开它得到的文件描述符（交给 OTPWard，由它读完关掉）；取消时回复 null */
    private fun pickImage(result: MethodChannel.Result) {
        pendingImage?.success(null)
        pendingImage = result
        val intent = Intent(Intent.ACTION_OPEN_DOCUMENT).apply {
            addCategory(Intent.CATEGORY_OPENABLE)
            type = "image/*"
            putExtra(Intent.EXTRA_MIME_TYPES, arrayOf("image/png", "image/jpeg"))
        }
        @Suppress("DEPRECATION")
        activity.startActivityForResult(intent, OPEN_IMAGE)
    }

    /**
     * 相机权限：有了回复 granted；没有就弹系统的框，回复 granted、denied（还能再问）或 blocked（系统不再弹框，
     * 要到系统设置里打开）。框被关掉、没有选（结果为空）算 denied
     */
    private fun requestCamera(result: MethodChannel.Result) {
        if (activity.checkSelfPermission(Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED) {
            return result.success("granted")
        }
        pendingCamera?.success("denied")
        pendingCamera = result
        activity.requestPermissions(arrayOf(Manifest.permission.CAMERA), CAMERA_REQUEST)
    }

    /** MainActivity 转来的授权结果。返回是不是这里问的 */
    fun onPermissionResult(requestCode: Int, grantResults: IntArray): Boolean {
        if (requestCode != CAMERA_REQUEST) return false
        val result = pendingCamera ?: return true
        pendingCamera = null
        result.success(
            when {
                grantResults.isEmpty() -> "denied"
                grantResults[0] == PackageManager.PERMISSION_GRANTED -> "granted"
                activity.shouldShowRequestPermissionRationale(Manifest.permission.CAMERA) -> "denied"
                else -> "blocked"
            },
        )
        return true
    }

    /** 打开系统设置里本 App 的页面（相机权限被永久拒绝时），打开就回复 */
    private fun openAppSettings(result: MethodChannel.Result) {
        val intent = Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.fromParts("package", activity.packageName, null))
        activity.startActivity(intent)
        result.success(null)
    }

    /** MainActivity 转来的结果 */
    fun onImagePicked(resultCode: Int, data: Intent?) {
        val result = pendingImage ?: return
        pendingImage = null
        val uri = data?.data
        if (resultCode != Activity.RESULT_OK || uri == null) return result.success(null)
        val fd = OtpWardFiles.openForReading(activity, uri)
        if (fd < 0) result.error("failed", "cannot open the file", null) else result.success(fd)
    }

    /** 让主人选位置新建一个文件，回复打开它得到的文件描述符（交给 OTPWard，由它写完关掉）；取消时回复 null */
    private fun createDocument(call: MethodCall, result: MethodChannel.Result) {
        pendingDocument?.success(null)
        pendingDocument = result
        val intent = Intent(Intent.ACTION_CREATE_DOCUMENT).apply {
            addCategory(Intent.CATEGORY_OPENABLE)
            type = call.argument<String>("mime") ?: "text/plain"
            putExtra(Intent.EXTRA_TITLE, call.argument<String>("name") ?: "")
        }
        @Suppress("DEPRECATION")
        activity.startActivityForResult(intent, CREATE_DOCUMENT)
    }

    /** MainActivity 转来的结果 */
    fun onDocumentCreated(resultCode: Int, data: Intent?) {
        val result = pendingDocument ?: return
        pendingDocument = null
        val uri = data?.data
        if (resultCode != Activity.RESULT_OK || uri == null) return result.success(null)
        createdUri = uri
        val fd = OtpWardFiles.openForWriting(activity, uri)
        if (fd < 0) result.error("failed", "cannot open the file", null) else result.success(fd)
    }

    /** 删掉最近新建的那个文件（导出中途失败、取消时，OTPWard 关掉了它，写了一半）。删不掉不报错 */
    private fun deleteCreatedDocument(result: MethodChannel.Result) {
        val uri = createdUri
        createdUri = null
        if (uri != null) {
            try {
                DocumentsContract.deleteDocument(activity.contentResolver, uri)
            } catch (e: Exception) {
                Log.w(TAG, "cannot delete the partial export: ${e.javaClass.simpleName}")
            }
        }
        result.success(null)
    }

    /**
     * 让主人选一个文件导入，回复打开它得到的文件描述符（交给 OTPWard，由它读完关掉）；取消时回复 null。
     * 不限类型：Aegis、2FAS、Ente 的导出各用各的扩展名，有的系统还认不出 MIME
     */
    private fun openDocument(result: MethodChannel.Result) {
        pendingOpen?.success(null)
        pendingOpen = result
        val intent = Intent(Intent.ACTION_OPEN_DOCUMENT).apply {
            addCategory(Intent.CATEGORY_OPENABLE)
            type = "*/*"
        }
        @Suppress("DEPRECATION")
        activity.startActivityForResult(intent, OPEN_DOCUMENT)
    }

    /** MainActivity 转来的结果 */
    fun onDocumentOpened(resultCode: Int, data: Intent?) {
        val result = pendingOpen ?: return
        pendingOpen = null
        val uri = data?.data
        if (resultCode != Activity.RESULT_OK || uri == null) return result.success(null)
        openedUri = uri
        val fd = OtpWardFiles.openForReading(activity, uri)
        if (fd < 0) result.error("failed", "cannot open the file", null) else result.success(fd)
    }

    /** 再打开一次最近选的文件（OTPWard 读完关掉了，加密的输完密码要重读）；没有时回复 null */
    private fun reopenDocument(result: MethodChannel.Result) {
        val uri = openedUri ?: return result.success(null)
        val fd = OtpWardFiles.openForReading(activity, uri)
        if (fd < 0) result.error("failed", "cannot open the file", null) else result.success(fd)
    }
}
