package cc.maxsky.securenote

import android.app.Activity
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.PackageInfo
import android.content.pm.PackageManager
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.PowerManager
import android.util.Log
import androidx.core.content.FileProvider
import io.flutter.plugin.common.BinaryMessenger
import io.flutter.plugin.common.MethodChannel
import java.io.File
import java.lang.ref.WeakReference

/**
 * 更新 App（docs/15-mobile-client.md 第 9 节，D57）：Dart 查到新版本、用户点了「更新」之后，下载、核对、叫系统安装都在这里。
 * 下载在前台服务自己的线程上（[UpdateService]、[UpdateDownload]），不靠 Flutter 的界面：切到后台、锁屏、从最近任务划掉都接着下。
 *
 * 核对：SHA-256 和清单一致、包名是自己、签名证书和装着的一样、版本名是说好的那个、versionCode 更高。系统安装时还会再核对签名，
 * 这里先核对，是为了不把别的东西交给安装界面。
 *
 * 下好时 App 在前台就直接打开安装界面；在后台开不了界面，留一条通知，点了进安装界面。
 */
object UpdateChannel {
    private const val NAME = "securenote/update"
    private const val TAG = "SecureNoteUpdate"
    private const val CHANNEL = "updates"
    private const val PROGRESS_ID = 1002
    private const val RESULT_ID = 1003
    private const val APK_TYPE = "application/vnd.android.package-archive"
    private const val PROGRESS_EVERY_MS = 500L

    private val main = Handler(Looper.getMainLooper())
    private var channel: MethodChannel? = null
    private var activity = WeakReference<Activity>(null)
    private var visible = false

    /** 通知里的说法，Dart 按界面语言给 */
    private var texts: Map<String, String> = emptyMap()

    // 下面这些只在主线程上改
    private var request: UpdateRequest? = null
    private var download: UpdateDownload? = null
    private var phase = "idle"
    private var reason: String? = null
    private var received = 0L
    private var apk: File? = null

    fun register(activity: Activity, messenger: BinaryMessenger) {
        this.activity = WeakReference(activity)
        val context = activity.applicationContext
        sweep(context)
        channel = MethodChannel(messenger, NAME).also {
            it.setMethodCallHandler { call, result ->
                when (call.method) {
                    "state" -> result.success(state())
                    "sdk" -> result.success(Build.VERSION.SDK_INT)
                    "start" -> {
                        if (phase != "downloading") {
                            texts = call.argument<Map<String, String>>("texts")!!
                            begin(
                                context,
                                UpdateRequest(
                                    url = call.argument<String>("url")!!,
                                    headers = call.argument<Map<String, String>>("headers")!!,
                                    version = call.argument<String>("version")!!,
                                    size = call.argument<Number>("size")!!.toLong(),
                                    sha256 = call.argument<String>("sha256")!!,
                                ),
                            )
                        }
                        result.success(null)
                    }
                    "cancel" -> {
                        cancel()
                        result.success(null)
                    }
                    // 已经下好的，再打开一次安装界面（上次在安装界面里点了取消）
                    "install" -> {
                        install(context)
                        result.success(null)
                    }
                    else -> result.notImplemented()
                }
            }
        }
    }

    fun onStart() {
        visible = true
    }

    fun onStop() {
        visible = false
    }

    fun cancel() {
        download?.stop(discard = true)
    }

    private fun state(): Map<String, Any?> = mapOf(
        "phase" to phase,
        "version" to request?.version,
        "received" to received,
        "total" to (request?.size ?: 0L),
        "reason" to reason,
    )

    private fun changed(phase: String, reason: String? = null) {
        this.phase = phase
        this.reason = reason
        channel?.invokeMethod("changed", state())
    }

    private fun begin(context: Context, next: UpdateRequest) {
        request = next
        received = 0
        apk = null
        manager(context).cancel(RESULT_ID)
        changed("downloading")
        try {
            context.startForegroundService(Intent(context, UpdateService::class.java))
        } catch (error: RuntimeException) {
            // Android 12 起 App 在后台时开不了前台服务。用户刚点了「更新」，一般不会在后台
            Log.w(TAG, "download not started: ${error.javaClass.simpleName}")
            request = null
            changed("failed", "stopped")
        }
    }

    /** 服务开起来了：在它的线程上下载 */
    fun onServiceStarted(service: UpdateService) {
        val next = request
        if (phase != "downloading" || next == null) {
            service.finish()
            return
        }
        if (download != null) return
        val context = service.applicationContext
        val job = UpdateDownload(next, File(context.filesDir, "updates"))
        download = job
        val lock = context.getSystemService(PowerManager::class.java)
            .newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "securenote:update")
        // 息屏时 CPU 不睡。dataSync 服务一天最多 6 小时，唤醒锁照着设上限，正常情况下完就放开
        lock.acquire(6 * 60 * 60 * 1000L)
        Thread({
            var reportedAt = 0L
            val outcome = runCatching {
                val file = job.run { bytes ->
                    val now = System.nanoTime() / 1_000_000
                    if (reportedAt == 0L || now - reportedAt >= PROGRESS_EVERY_MS) {
                        reportedAt = now
                        main.post { onProgress(context, job, bytes) }
                    }
                }
                problemOf(context, file, next.version)?.let { problem ->
                    file.delete()
                    throw UpdateException(problem)
                }
                file
            }
            main.post {
                if (lock.isHeld) lock.release()
                download = null
                service.finish()
                finished(context, next, outcome)
            }
        }, "securenote-update").start()
    }

    /** 系统让服务停下（Android 15 起一天最多 6 小时）：下到一半的留着，下次接着下 */
    fun onServiceTimeout() {
        download?.stop(discard = false)
    }

    private fun onProgress(context: Context, job: UpdateDownload, bytes: Long) {
        if (download !== job) return
        received = bytes
        manager(context).notify(PROGRESS_ID, progressNotification(context))
        changed("downloading")
    }

    private fun finished(context: Context, done: UpdateRequest, outcome: Result<File>) {
        val file = outcome.getOrNull()
        // 令牌用完就不留
        request = UpdateRequest("", emptyMap(), done.version, done.size, done.sha256)
        if (file != null) {
            apk = file
            received = done.size
            changed("ready")
            if (visible) install(context) else notifyResult(context, "ready", installIntent(context, file))
            return
        }
        val error = outcome.exceptionOrNull()
        val why = (error as? UpdateException)?.reason ?: "storage"
        if (error !is UpdateException) Log.w(TAG, "download failed: ${error?.javaClass?.simpleName}")
        if (why == "cancelled") {
            changed("idle")
            return
        }
        changed("failed", why)
        if (!visible) notifyResult(context, "failed", null)
    }

    private fun install(context: Context) {
        val file = apk ?: return
        manager(context).cancel(RESULT_ID)
        val intent = installIntent(context, file)
        try {
            (activity.get() ?: context).startActivity(intent)
        } catch (error: RuntimeException) {
            Log.w(TAG, "installer not opened: ${error.javaClass.simpleName}")
            changed("failed", "installer")
        }
    }

    /** 装好新版本之后，上次更新之前下载的都用不着了 */
    private fun sweep(context: Context) {
        if (download != null) return
        val updatedAt = context.packageManager.getPackageInfo(context.packageName, 0).lastUpdateTime
        File(context.filesDir, "updates").listFiles()?.filter { it.lastModified() < updatedAt }?.forEach { it.delete() }
    }

    private fun manager(context: Context) = context.getSystemService(NotificationManager::class.java)

    private fun builder(context: Context): Notification.Builder {
        // 同一个 id 再建只会更新名字（换了界面语言）
        manager(context).createNotificationChannel(
            NotificationChannel(CHANNEL, texts["channel"] ?: "App updates", NotificationManager.IMPORTANCE_LOW)
                .apply { setShowBadge(false) },
        )
        return Notification.Builder(context, CHANNEL).setSmallIcon(R.drawable.ic_stat_download)
    }

    fun progressNotification(context: Context): Notification {
        val total = request?.size ?: 0L
        val percent = if (total > 0) (received * 100 / total).toInt() else 0
        val cancel = Intent(context, UpdateService::class.java).setAction(UpdateService.CANCEL)
        return builder(context)
            .setContentTitle(texts["title"])
            .setContentText("$percent%")
            .setProgress(100, percent, false)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setCategory(Notification.CATEGORY_PROGRESS)
            .setContentIntent(openApp(context))
            .addAction(
                Notification.Action.Builder(
                    null,
                    texts["cancel"],
                    PendingIntent.getService(context, 0, cancel, PendingIntent.FLAG_IMMUTABLE),
                ).build(),
            )
            .apply {
                // 用户自己点的更新，进度马上就要看得到（Android 12 起默认推迟约 10 秒）
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                    setForegroundServiceBehavior(Notification.FOREGROUND_SERVICE_IMMEDIATE)
                }
            }
            .build()
    }

    fun startForeground(service: Service) = service.startForeground(
        PROGRESS_ID,
        progressNotification(service),
        ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC,
    )

    /** [target] 为空时点了回到 App */
    private fun notifyResult(context: Context, kind: String, target: Intent?) {
        val flags = PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
        manager(context).notify(
            RESULT_ID,
            builder(context)
                .setContentTitle(texts["${kind}Title"])
                .setContentText(texts["${kind}Text"])
                .setAutoCancel(true)
                .setContentIntent(
                    if (target == null) openApp(context) else PendingIntent.getActivity(context, 1, target, flags),
                )
                .build(),
        )
    }

    private fun openApp(context: Context): PendingIntent? =
        context.packageManager.getLaunchIntentForPackage(context.packageName)?.let {
            PendingIntent.getActivity(context, 0, it, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        }

    private fun installIntent(context: Context, apk: File): Intent =
        Intent(Intent.ACTION_VIEW)
            .setDataAndType(FileProvider.getUriForFile(context, "${context.packageName}.files", apk), APK_TYPE)
            .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)

    /** 安装包哪里不对；可以装时为 null */
    private fun problemOf(context: Context, apk: File, version: String): String? {
        val packages = context.packageManager
        // Android 10 读安装包文件时，只有带着旧的 GET_SIGNATURES 才会去读证书，否则 signingInfo 是空的（模拟器上撞到的）
        @Suppress("DEPRECATION")
        val flags = PackageManager.GET_SIGNING_CERTIFICATES or PackageManager.GET_SIGNATURES
        val next = packages.getPackageArchiveInfo(apk.path, flags) ?: return "corrupt"
        val current = packages.getPackageInfo(context.packageName, flags)
        val signers = signersOf(next)
        return when {
            next.packageName != context.packageName -> "signature"
            signers.isEmpty() || signers != signersOf(current) -> "signature"
            next.versionName != version || next.longVersionCode <= current.longVersionCode -> "version"
            else -> null
        }
    }

    private fun signersOf(info: PackageInfo): Set<String> =
        info.signingInfo?.apkContentsSigners?.map { it.toCharsString() }?.toSet() ?: emptySet()
}

/** 下载新版本的前台服务（dataSync） */
class UpdateService : Service() {
    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        // 通知上的「取消」也走这里；没在下载时（进程重启过）直接收掉
        if (intent?.action == CANCEL) UpdateChannel.cancel()
        UpdateChannel.startForeground(this)
        UpdateChannel.onServiceStarted(this)
        // 进程被结束后不自己重启：会话令牌只在内存里。下次点「更新」从断的地方接着下
        return START_NOT_STICKY
    }

    // Android 15 起 dataSync 一天最多 6 小时，到了系统让停：几秒之内要停下，不等下载线程
    override fun onTimeout(startId: Int, fgsType: Int) {
        UpdateChannel.onServiceTimeout()
        finish()
    }

    fun finish() {
        stopForeground(STOP_FOREGROUND_REMOVE)
        stopSelf()
    }

    companion object {
        const val CANCEL = "cc.maxsky.securenote.CANCEL_UPDATE"
    }
}
