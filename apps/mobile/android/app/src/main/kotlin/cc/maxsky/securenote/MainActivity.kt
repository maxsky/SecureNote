package cc.maxsky.securenote

import android.app.Activity
import android.app.ActivityOptions
import android.content.ClipData
import android.content.ClipDescription
import android.content.ClipboardManager
import android.content.ComponentName
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.graphics.Canvas
import android.os.Build
import android.os.PersistableBundle
import android.view.View
import android.view.ViewGroup
import android.view.WindowManager
import android.webkit.WebView
import androidx.lifecycle.Lifecycle
import io.flutter.embedding.android.FlutterFragmentActivity
import io.flutter.embedding.android.FlutterView
import io.flutter.embedding.engine.FlutterEngine
import io.flutter.embedding.engine.FlutterEngineCache
import io.flutter.embedding.engine.dart.DartExecutor
import io.flutter.plugin.common.MethodChannel
import java.io.ByteArrayOutputStream

/**
 * 平台适配层：只放非调系统不可的功能，前面是同一个 Dart 接口（docs/15-mobile-client.md 第 2 节）。
 *
 * - 继承 FlutterFragmentActivity：local_auth 要求 FragmentActivity。
 * - Flutter 引擎放进 FlutterEngineCache，不随 Activity 销毁（第 2 节）：换壁纸、改主题色时系统会重建
 *   Activity，清单里的 configChanges 管不了；引擎跟着销毁的话 App 整个重启，私密笔记本要重新解锁、
 *   编辑页的 WebView 要重新预热。不能用 provideFlutterEngine：Activity 销毁时它给的引擎也会被一起销毁，
 *   新的 Activity 接上后崩溃（M9 实测）。
 */
class MainActivity : FlutterFragmentActivity() {
    companion object {
        const val ENGINE_ID = "main"

        // 启动图标（第 2.1 节）：名字（和 Dart 的 AppIcon 一致）→ 清单里的入口、图标资源。第一个是默认的，
        // 清单里只有它是启用的
        private val LAUNCHER_ICONS = linkedMapOf(
            "nib" to ("LauncherNib" to R.mipmap.ic_launcher_nib),
            "noteLock" to ("LauncherNoteLock" to R.mipmap.ic_launcher_note_lock),
        )

        // 分享面板上的入口（M12 阶段 6，ShareReceiverActivity）：和启动图标一起切换，图标一样
        private val SHARE_TARGETS = mapOf("nib" to "ShareNib", "noteLock" to "ShareNoteLock")
        private val DEFAULT_ICON = LAUNCHER_ICONS.keys.first()

        // 窗口的保护（私密页面，M11 阶段 7）：Dart 要的状态记在这里，每个新的 Activity 接上时照着设一遍。
        // 这些都是 Activity、窗口自己的设置，换壁纸、改主题色时系统重建 Activity，新的不带
        private var secure = false
        private var recentsScreenshot = true
        private var sensitive = false

        // 屏幕常亮（M11 阶段 8：普通区和私密笔记本之间移动的时候，屏幕超时熄灭会让私密笔记本上锁、移动停在半路）
        private var keepScreenOn = false

        /** 内容的根视图标为无障碍敏感（Android 14 起）。返回设好之后的状态，更早的系统返回 null */
        fun applySensitive(activity: Activity, on: Boolean): Boolean? {
            sensitive = on
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.UPSIDE_DOWN_CAKE) return null
            val root = activity.contentRoot()
            root.setAccessibilityDataSensitive(
                if (on) View.ACCESSIBILITY_DATA_SENSITIVE_YES else View.ACCESSIBILITY_DATA_SENSITIVE_AUTO,
            )
            return root.isAccessibilityDataSensitive
        }

        /**
         * 编辑页的 WebView 常驻、反复使用，离开笔记页时从界面上摘下来。摘下来的视图收不到根视图的变化，
         * 挂回来时还带着上一页算出来的敏感与否：普通笔记之后打开私密笔记，私密的文字会随无障碍事件发给没有声明为辅助工具的服务；
         * 反过来，普通笔记的正文它们读不到。所以每次挂上来都按现在的界面重算一遍（设成 AUTO，连同它里面的视图）
         */
        private fun recalculateSensitiveOnAttach(view: View) {
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.UPSIDE_DOWN_CAKE || view !is ViewGroup) return
            if (view !is FlutterView) {
                for (i in 0 until view.childCount) recalculateSensitiveOnAttach(view.getChildAt(i))
                return
            }
            view.setOnHierarchyChangeListener(object : ViewGroup.OnHierarchyChangeListener {
                override fun onChildViewAdded(parent: View, child: View) {
                    child.setAccessibilityDataSensitive(View.ACCESSIBILITY_DATA_SENSITIVE_AUTO)
                }

                override fun onChildViewRemoved(parent: View, child: View) = Unit
            })
        }
    }

    private var window_: MethodChannel? = null
    private var accessibility: AccessibilityChannel? = null
    private var otp: OtpChannel? = null

    // 排序用的比较规则（securenote/collator）。只在主线程上用（通道的处理函数都在主线程），不用考虑并发
    private val collator: android.icu.text.Collator by lazy {
        (android.icu.text.Collator.getInstance(android.icu.util.ULocale.SIMPLIFIED_CHINESE)
            as android.icu.text.RuleBasedCollator).apply {
            numericCollation = true
            strength = android.icu.text.Collator.PRIMARY
        }
    }

    override fun getCachedEngineId(): String {
        val cache = FlutterEngineCache.getInstance()
        if (cache.get(ENGINE_ID) == null) {
            // 构造时自动注册插件（GeneratedPluginRegistrant）
            val engine = FlutterEngine(applicationContext)
            // 息屏的广播跟着引擎登记（ScreenEvents.kt）
            ScreenEvents.attach(applicationContext, engine.dartExecutor.binaryMessenger)
            engine.dartExecutor.executeDartEntrypoint(DartExecutor.DartEntrypoint.createDefault())
            cache.put(ENGINE_ID, engine)
        }
        return ENGINE_ID
    }

    override fun shouldDestroyEngineWithHost(): Boolean = false

    // 分享来的内容（ShareReceiverActivity 转交的）：冷启动时在 onCreate 的意图里，App 在跑时走 onNewIntent
    override fun onCreate(savedInstanceState: android.os.Bundle?) {
        super.onCreate(savedInstanceState)
        ShareChannel.receive(this, intent)
        syncShareTargets()
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        ShareChannel.receive(this, intent)
    }

    // 验证码器新建文件（保存恢复密钥、导出）、选图片（找二维码）、选文件（导入）的结果交给 OtpChannel；别的交给插件
    @Deprecated("Deprecated in Java")
    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        if (requestCode == OtpChannel.CREATE_DOCUMENT) {
            otp?.onDocumentCreated(resultCode, data)
            return
        }
        if (requestCode == OtpChannel.OPEN_DOCUMENT) {
            otp?.onDocumentOpened(resultCode, data)
            return
        }
        if (requestCode == OtpChannel.OPEN_IMAGE) {
            otp?.onImagePicked(resultCode, data)
            return
        }
        @Suppress("DEPRECATION")
        super.onActivityResult(requestCode, resultCode, data)
    }

    // 显示通知的授权（UploadKeepAlive 问的）、相机的授权（OtpChannel 问的，扫码用）；别的交给插件
    @Deprecated("Deprecated in Java")
    override fun onRequestPermissionsResult(requestCode: Int, permissions: Array<out String>, grantResults: IntArray) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)
        if (UploadKeepAlive.onPermissionResult(requestCode, grantResults)) return
        otp?.onPermissionResult(requestCode, grantResults)
    }

    // Android 14 起：用户截屏（系统截屏，不含 adb screencap）之后回调，Dart 那边收到 screenCaptured
    private val screenCaptureCallback: Any? =
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
            Activity.ScreenCaptureCallback { window_?.invokeMethod("screenCaptured", null) }
        } else {
            null
        }

    override fun onStart() {
        super.onStart()
        UploadKeepAlive.onStart()
        UpdateChannel.onStart()
        applyWindowState()
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
            registerScreenCaptureCallback(mainExecutor, screenCaptureCallback as Activity.ScreenCaptureCallback)
        }
    }

    override fun onStop() {
        super.onStop()
        UploadKeepAlive.onStop(applicationContext)
        UpdateChannel.onStop()
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
            unregisterScreenCaptureCallback(screenCaptureCallback as Activity.ScreenCaptureCallback)
        }
    }

    // 照着记下的状态设窗口：截屏保护、最近任务里的缩略图、无障碍敏感
    private fun applyWindowState() {
        if (secure) {
            window.addFlags(WindowManager.LayoutParams.FLAG_SECURE)
        } else {
            window.clearFlags(WindowManager.LayoutParams.FLAG_SECURE)
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) setRecentsScreenshotEnabled(recentsScreenshot)
        if (sensitive) applySensitive(this, true)
        recalculateSensitiveOnAttach(contentRoot())
        if (keepScreenOn) {
            window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        } else {
            window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        }
    }

    // 每个新的 Activity 接上缓存里的引擎时都会调用：通道的处理函数换成指向当前的 Activity
    override fun configureFlutterEngine(flutterEngine: FlutterEngine) {
        super.configureFlutterEngine(flutterEngine)
        val messenger = flutterEngine.dartExecutor.binaryMessenger
        // 新的 Activity 一出来就带上截屏保护，不等 Dart 再说一遍（其余的在 onStart 里设：那时内容的根视图已经有了）
        if (secure) window.addFlags(WindowManager.LayoutParams.FLAG_SECURE)

        // 系统 WebView 的包名和版本（第 5 节）。在创建 WebView 之前读；没有可用的 WebView 时返回 null。
        MethodChannel(messenger, "securenote/webview").setMethodCallHandler { call, result ->
            when (call.method) {
                "packageInfo" -> {
                    val info = WebView.getCurrentWebViewPackage()
                    result.success(info?.let { mapOf("packageName" to it.packageName, "versionName" to it.versionName) })
                }
                else -> result.notImplemented()
            }
        }

        // 跟随手机配色（第 2.1 节）：Android 12 起读系统调色板 accent1 的 600（浅色的主色）和 200（深色的主色）。
        // 读 Activity 的 resources：改了壁纸配色之后它会跟着变。更早的系统返回 null，用默认的主色
        MethodChannel(messenger, "securenote/theme").setMethodCallHandler { call, result ->
            when (call.method) {
                "accent" -> {
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                        result.success(
                            mapOf(
                                "light" to resources.getColor(android.R.color.system_accent1_600, null),
                                "dark" to resources.getColor(android.R.color.system_accent1_200, null),
                            ),
                        )
                    } else {
                        result.success(null)
                    }
                }
                else -> result.notImplemented()
            }
        }

        // 复制敏感的文字（分享链接，第 5.9 节）：剪贴板的内容标成敏感，Android 13 起复制后左下角的预览里不显示内容，
        // 输入法的剪贴板记录一般也不收。更早的系统认同名的字符串（Android 文档的建议），认不认看各家。
        // 返回系统是不是自己会提示「已复制」
        MethodChannel(messenger, "securenote/clipboard").setMethodCallHandler { call, result ->
            when (call.method) {
                "copySensitive" -> {
                    val clip = ClipData.newPlainText("", call.arguments<String>() ?: "")
                    clip.description.extras = PersistableBundle().apply {
                        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                            putBoolean(ClipDescription.EXTRA_IS_SENSITIVE, true)
                        } else {
                            putBoolean("android.content.extra.IS_SENSITIVE", true)
                        }
                    }
                    getSystemService(ClipboardManager::class.java).setPrimaryClip(clip)
                    // Android 13 起系统自己会显示「已复制」的预览，App 不用再提示（Android 文档的建议）
                    result.success(Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU)
                }
                else -> result.notImplemented()
            }
        }

        // 按名称排序（文件夹名、笔记标题，第 2.1 节）：和 Web 的 Intl.Collator('zh-CN', {numeric: true, sensitivity: 'base'})
        // 一样，中文按拼音、数字按数值、不分大小写。给 Dart 每个字符串的排序键，Dart 那边逐字节比较
        MethodChannel(messenger, "securenote/collator").setMethodCallHandler { call, result ->
            when (call.method) {
                "keys" -> {
                    val texts = call.arguments<List<String>>() ?: emptyList()
                    result.success(texts.map { collator.getCollationKey(it).toByteArray() })
                }
                else -> result.notImplemented()
            }
        }

        // 启动图标：查当前用的哪套、切换、画出预览（设置页给用户挑）
        MethodChannel(messenger, "securenote/appIcon").setMethodCallHandler { call, result ->
            when (call.method) {
                "current" -> result.success(currentLauncherIcon())
                "set" -> {
                    val icon = call.arguments as String
                    if (icon in LAUNCHER_ICONS) {
                        val changed = icon != currentLauncherIcon()
                        if (changed) setLauncherIcon(icon)
                        result.success(null)
                        if (changed) reopenFrom(LAUNCHER_ICONS.getValue(icon).first)
                    } else {
                        result.error("unknown_icon", icon, null)
                    }
                }
                "preview" -> {
                    val icon = LAUNCHER_ICONS[call.argument<String>("icon")]
                    if (icon == null) {
                        result.error("unknown_icon", call.argument<String>("icon"), null)
                    } else {
                        result.success(renderIcon(icon.second, call.argument<Int>("size")!!))
                    }
                }
                else -> result.notImplemented()
            }
        }

        // 附件：文件的信息和缩略图、交给系统打开、网络是否计流量（AttachmentChannels.kt）
        AttachmentChannels.register(this, messenger)

        // 别的 App 分享来的内容（M12 阶段 6，ShareChannel.kt）
        ShareChannel.register(this, messenger)

        // 附件上传时让 App 活着（M12 阶段 6，UploadKeepAlive.kt）
        UploadKeepAlive.register(this, messenger)

        // 更新 App：下载、核对安装包、叫系统安装（UpdateChannel.kt）
        UpdateChannel.register(this, messenger)

        // 指纹解锁私密笔记本（M11，VaultKeyChannel.kt）：指纹框要挂在当前的 Activity 上
        MethodChannel(messenger, VaultKeyChannel.NAME).setMethodCallHandler(VaultKeyChannel(this))

        // 验证码器（M13，OtpChannel.kt）：Keystore 包好、解开根密钥（直接交给 OTPWard），复制恢复密钥，新建文件
        otp = OtpChannel(this).also { MethodChannel(messenger, OtpChannel.NAME).setMethodCallHandler(it) }

        // 验证码器的相机扫码（M13 阶段 7，OtpScanner.kt）：扫码页里嵌的原生视图
        OtpScanner.register(this, flutterEngine)

        // 窗口：私密页面的截屏保护（M11 阶段 7）。打开后截屏、录屏得到的是黑屏，最近任务里也不显示内容。
        // 状态记在 companion 里，Activity 重建后照样生效
        window_ = MethodChannel(messenger, "securenote/window").also { channel ->
            channel.setMethodCallHandler { call, result ->
                when (call.method) {
                    "setSecure" -> {
                        secure = call.arguments as Boolean
                        applyWindowState()
                        result.success(null)
                    }
                    // Android 13 起：只关掉最近任务里的缩略图，不影响截屏
                    "setRecentsScreenshotEnabled" -> {
                        recentsScreenshot = call.arguments as Boolean
                        applyWindowState()
                        result.success(Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU)
                    }
                    // 屏幕常亮（M11 阶段 8，移动的时候）
                    "setKeepScreenOn" -> {
                        keepScreenOn = call.arguments as Boolean
                        applyWindowState()
                        result.success(null)
                    }
                    else -> result.notImplemented()
                }
            }
        }

        // 无障碍服务的检查、私密页面标为无障碍敏感（AccessibilityChannel.kt）
        accessibility?.detach()
        accessibility = AccessibilityChannel(this, messenger).also { it.attach() }
    }

    override fun cleanUpFlutterEngine(flutterEngine: FlutterEngine) {
        accessibility?.detach()
        accessibility = null
        // 真的结束了（不是重建）：验证码器打开的系统界面的结果不会再来，等着的都按取消回复
        if (isFinishing) OtpChannel.abandonPending()
        super.cleanUpFlutterEngine(flutterEngine)
    }

    // 回到 App：复制的验证码、恢复密钥该清了而延时任务被推迟时，补清一次（ClipboardClear.kt）。
    // 要等窗口拿到焦点才能读剪贴板（Android 10 起），所以不放在 onResume 里
    override fun onWindowFocusChanged(hasFocus: Boolean) {
        super.onWindowFocusChanged(hasFocus)
        if (hasFocus) ClipboardClear.catchUp(this)
    }

    private fun launcherComponent(alias: String) = ComponentName(this, "${MainActivity::class.java.`package`!!.name}.$alias")

    // 入口的状态是「默认」时按清单来：只有默认那套是启用的
    private fun currentLauncherIcon(): String =
        LAUNCHER_ICONS.entries.firstOrNull { (name, icon) ->
            when (packageManager.getComponentEnabledSetting(launcherComponent(icon.first))) {
                PackageManager.COMPONENT_ENABLED_STATE_ENABLED -> true
                PackageManager.COMPONENT_ENABLED_STATE_DEFAULT -> name == DEFAULT_ICON
                else -> false
            }
        }?.key ?: DEFAULT_ICON

    // 选中的那套启用，其余停用（分享面板上的入口跟着一起）。和清单一致的就写回「默认」，换回默认那套时等于清空设置。
    // 先启用新的、再停用旧的，任何时候桌面上都至少有一个入口；DONT_KILL_APP：不结束正在运行的 App
    private fun setLauncherIcon(chosen: String) {
        val changes = LAUNCHER_ICONS.entries
            .sortedBy { it.key != chosen }
            .flatMap { (name, icon) ->
                val enabled = name == chosen
                val state = when {
                    enabled == (name == DEFAULT_ICON) -> PackageManager.COMPONENT_ENABLED_STATE_DEFAULT
                    enabled -> PackageManager.COMPONENT_ENABLED_STATE_ENABLED
                    else -> PackageManager.COMPONENT_ENABLED_STATE_DISABLED
                }
                listOf(launcherComponent(icon.first) to state, launcherComponent(SHARE_TARGETS.getValue(name)) to state)
            }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            // Android 13 起可以一次提交，中途不会有两个都停用或都启用的时刻
            packageManager.setComponentEnabledSettings(
                changes.map { (component, state) ->
                    PackageManager.ComponentEnabledSetting(component, state, PackageManager.DONT_KILL_APP)
                },
            )
        } else {
            for ((component, state) in changes) {
                packageManager.setComponentEnabledSetting(component, state, PackageManager.DONT_KILL_APP)
            }
        }
    }

    // 分享面板上的入口跟上当前的启动图标：分享的入口是后来加的，之前换过图标的，清单里默认启用的那个不对
    private fun syncShareTargets() {
        val current = currentLauncherIcon()
        for ((name, alias) in SHARE_TARGETS) {
            val component = launcherComponent(alias)
            val wanted = when {
                (name == current) == (name == DEFAULT_ICON) -> PackageManager.COMPONENT_ENABLED_STATE_DEFAULT
                name == current -> PackageManager.COMPONENT_ENABLED_STATE_ENABLED
                else -> PackageManager.COMPONENT_ENABLED_STATE_DISABLED
            }
            if (packageManager.getComponentEnabledSetting(component) != wanted) {
                packageManager.setComponentEnabledSetting(component, wanted, PackageManager.DONT_KILL_APP)
            }
        }
    }

    // 当前界面是从旧入口打开的：旧入口停用后，系统约 1 秒后就结束它（事件日志 wm_finish_activity 的原因是
    // disabled-package，DONT_KILL_APP 只保住进程），用户看到的是 App 自己关了。所以换完立刻从新入口重新打开：
    // 引擎常驻，新的 Activity 接上同一个引擎，页面原样还在；旧的任务自己结束，不留在最近任务里。两边都不要切换动画
    private fun reopenFrom(alias: String) {
        if (!lifecycle.currentState.isAtLeast(Lifecycle.State.STARTED)) return
        val intent = Intent(Intent.ACTION_MAIN)
            .addCategory(Intent.CATEGORY_LAUNCHER)
            .setComponent(launcherComponent(alias))
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        // 先结束旧任务再启动：两个入口指向同一个 MainActivity（singleTop），系统比较的是入口指向的类。
        // 旧界面还在栈顶时启动，意图会直接交给它（START_DELIVERED_TO_TOP，加 MULTIPLE_TASK 也一样），
        // 随后旧任务结束，App 就整个关了。正在结束的界面不算栈顶，这样才会建新的
        finishAndRemoveTask()
        startActivity(intent, ActivityOptions.makeCustomAnimation(this, 0, 0).toBundle())
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
            overrideActivityTransition(OVERRIDE_TRANSITION_CLOSE, 0, 0)
        } else {
            @Suppress("DEPRECATION")
            overridePendingTransition(0, 0)
        }
    }

    // 自适应图标画到位图上时，按系统的图标形状裁切，和桌面上看到的一致
    private fun renderIcon(resource: Int, size: Int): ByteArray {
        val drawable = getDrawable(resource)!!
        val bitmap = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888)
        drawable.setBounds(0, 0, size, size)
        drawable.draw(Canvas(bitmap))
        return ByteArrayOutputStream().use { stream ->
            bitmap.compress(Bitmap.CompressFormat.PNG, 100, stream)
            stream.toByteArray()
        }
    }
}
