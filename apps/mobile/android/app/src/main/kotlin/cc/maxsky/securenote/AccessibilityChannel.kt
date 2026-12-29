package cc.maxsky.securenote

import android.accessibilityservice.AccessibilityServiceInfo
import android.app.Activity
import android.content.Intent
import android.content.pm.ApplicationInfo
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.provider.Settings
import android.view.View
import android.view.accessibility.AccessibilityManager
import io.flutter.plugin.common.BinaryMessenger
import io.flutter.plugin.common.MethodCall
import io.flutter.plugin.common.MethodChannel
import java.security.MessageDigest

/**
 * 进入私密笔记本前的无障碍检查（M11 阶段 7，docs/15-mobile-client.md 第 6.3 节）。
 *
 * - services：开着的无障碍服务，带判断来源要用的原始信息（有没有声明为辅助工具、是不是预装的、系统记下的发起安装的 App、
 *   签名）。判断放在 Dart 里（a11y_trust.dart），这里只给原始信息。
 * - setSensitive：内容的根视图标为无障碍敏感（Android 14 起）。没有声明为辅助工具的服务读不到内容、收不到打的字，
 *   声明了的读屏照常可用。更早的系统返回 null。
 * - openSettings：打开系统的无障碍设置。直接打开某一个服务的详情页要系统权限，普通 App 会被拒绝（M9 实测）。
 * - openAppDetails：打开某个 App 的应用信息页（冒充辅助工具的服务：方便卸载）。
 * - 服务有增减时通知 Dart（changed）。Android 13 起有服务增减的回调；更早的系统只在「有没有开着任何服务」变化时回调，
 *   Dart 那边回到前台时另外再读一次。
 *
 * 要查对方的安装来源和签名，清单里声明了 <queries>（带无障碍服务的 App、可信的应用商店），否则 Android 11 起这些包都看不见。
 * 每个新的 Activity 接上引擎时建一个，监听跟着 Activity 走（detach）。
 */
class AccessibilityChannel(private val activity: Activity, messenger: BinaryMessenger) :
    MethodChannel.MethodCallHandler {
    companion object {
        const val NAME = "securenote/accessibility"
    }

    private val channel = MethodChannel(messenger, NAME)
    private val manager = activity.getSystemService(AccessibilityManager::class.java)
    private val stateListener = AccessibilityManager.AccessibilityStateChangeListener { changed() }
    private var servicesListener: Any? = null

    fun attach() {
        channel.setMethodCallHandler(this)
        manager.addAccessibilityStateChangeListener(stateListener)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            val listener = AccessibilityManager.AccessibilityServicesStateChangeListener { changed() }
            manager.addAccessibilityServicesStateChangeListener(activity.mainExecutor, listener)
            servicesListener = listener
        }
    }

    // 处理函数不清掉：下一个 Activity 可能已经接上、换成了它的
    fun detach() {
        manager.removeAccessibilityStateChangeListener(stateListener)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            (servicesListener as AccessibilityManager.AccessibilityServicesStateChangeListener?)?.let {
                manager.removeAccessibilityServicesStateChangeListener(it)
            }
        }
        servicesListener = null
    }

    private fun changed() = channel.invokeMethod("changed", null)

    override fun onMethodCall(call: MethodCall, result: MethodChannel.Result) {
        when (call.method) {
            "services" -> result.success(
                manager.getEnabledAccessibilityServiceList(AccessibilityServiceInfo.FEEDBACK_ALL_MASK).map { describe(it) },
            )
            "setSensitive" -> result.success(MainActivity.applySensitive(activity, call.arguments as Boolean))
            "openSettings" -> result.success(open(Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS)))
            "openAppDetails" -> result.success(
                open(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.fromParts("package", call.arguments as String, null))),
            )
            else -> result.notImplemented()
        }
    }

    private fun open(intent: Intent): Boolean = try {
        activity.startActivity(intent)
        true
    } catch (e: Exception) {
        false
    }

    private fun describe(info: AccessibilityServiceInfo): Map<String, Any?> {
        val service = info.resolveInfo?.serviceInfo
        val pkg = service?.packageName
        val pm = activity.packageManager
        val out = mutableMapOf<String, Any?>(
            "id" to info.id,
            "package" to pkg,
            "label" to info.resolveInfo?.loadLabel(pm)?.toString(),
            // 声明为辅助工具：Android 12（API 31）起才读得到，更早的给 null
            "tool" to if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) info.isAccessibilityTool else null,
            "system" to (((service?.applicationInfo?.flags ?: 0) and ApplicationInfo.FLAG_SYSTEM) != 0),
        )
        if (pkg == null) return out
        // Android 11 起的包可见性：清单里的 <queries> 让这些包看得见，才拿得到应用名、来源和签名
        out["appLabel"] = try {
            pm.getApplicationLabel(pm.getApplicationInfo(pkg, 0)).toString()
        } catch (e: Exception) {
            null
        }
        // 系统记下的「发起安装的 App」，安装方改不了；getInstallingPackageName 能被改（adb install -i），不用
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            val initiator = try {
                pm.getInstallSourceInfo(pkg).initiatingPackageName
            } catch (e: Exception) {
                null
            }
            out["initiator"] = initiator
            // 发起安装的 App 本身是不是预装的：防止有人给自己的 App 起名 com.xiaomi.market 冒充商店
            out["initiatorSystem"] = initiator?.let {
                try {
                    (pm.getApplicationInfo(it, 0).flags and ApplicationInfo.FLAG_SYSTEM) != 0
                } catch (e: PackageManager.NameNotFoundException) {
                    null
                }
            }
        }
        out["certs"] = certificates(pkg)
        return out
    }

    // 签名证书的 SHA-256（十六进制小写）。轮换过签名的给出整段历史
    private fun certificates(pkg: String): List<String> = try {
        val digest = { bytes: ByteArray ->
            MessageDigest.getInstance("SHA-256").digest(bytes).joinToString("") { "%02x".format(it) }
        }
        val info = activity.packageManager.getPackageInfo(pkg, PackageManager.GET_SIGNING_CERTIFICATES).signingInfo
        val signatures = when {
            info == null -> emptyArray()
            info.hasMultipleSigners() -> info.apkContentsSigners
            else -> info.signingCertificateHistory
        }
        signatures.map { digest(it.toByteArray()) }
    } catch (e: Exception) {
        emptyList()
    }
}

/** 内容的根视图（Flutter 的界面和编辑页的 WebView 都在它下面） */
internal fun Activity.contentRoot(): View = findViewById(android.R.id.content)
