package cc.maxsky.securenote

import android.Manifest
import android.app.Activity
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import android.util.Log
import io.flutter.plugin.common.BinaryMessenger
import io.flutter.plugin.common.MethodChannel
import java.lang.ref.WeakReference

/**
 * 附件上传时让 App 活着（M12 阶段 6，2026-12-06 定的，docs/15-mobile-client.md 第 5.11 节）：上传还没完、App 退到后台时，
 * 开一个前台服务（dataSync），通知栏里显示进度。有前台服务的进程系统不会冻住，上传由 Dart 那边现有的代码接着做，
 * 这里只管服务和通知。传完了、手机锁上了（本地库关掉，D44）Dart 说一声就停。
 *
 * 什么时候开：Android 12 起 App 在后台时开不了前台服务，所以上传一开始（App 在前台时）就开；系统会把这类通知推迟
 * 约 10 秒再显示，几秒就传完的不会出通知。Android 10、11 没有这项限制，等 App 真的退到后台（onStop）再开，
 * 在 App 里传的时候不出通知。
 *
 * 通知只写个数和进度，不写文件名（私密笔记本的附件名不能露出来），锁屏上不显示。Android 13 起显示通知要用户同意：
 * 第一次加附件时问一次（askNotifications）；不同意时服务照样让 App 活着，只是通知栏里看不到（系统的「活动应用」里有）。
 */
object UploadKeepAlive {
    const val NAME = "securenote/uploads"
    private const val TAG = "SecureNoteUploads"
    private const val CHANNEL = "uploads"
    const val NOTIFICATION_ID = 1001
    private const val PERMISSION_REQUEST = 4301
    private const val PREFS = "securenote.uploads"

    /** Dart 要不要 App 活着（服务开起来时看它：这期间 Dart 已经说不要了，就马上停）、通知里写什么 */
    @Volatile
    var wanted = false
    private var channelName = "Uploads"
    private var title = ""
    private var percent = -1

    /** 服务开着（服务自己在 onStartCommand、onDestroy 里改） */
    @Volatile
    var running = false

    /**
     * 叫系统开服务了、服务还没调 startForeground：这时不能 stopService（系统会以 ForegroundServiceDidNotStartInTimeException
     * 结束 App，续传的集成测试里撞上过：一轮上传马上就结束了）。这期间说不要了，服务开起来之后自己停
     */
    @Volatile
    var starting = false

    /** Activity 在前台（onStart 到 onStop 之间）：Android 10、11 上退到后台时才开服务 */
    private var visible = false
    private var activity = WeakReference<Activity>(null)
    private var permissionResult: MethodChannel.Result? = null

    fun register(activity: Activity, messenger: BinaryMessenger) {
        this.activity = WeakReference(activity)
        MethodChannel(messenger, NAME).setMethodCallHandler { call, result ->
            val context = activity.applicationContext
            when (call.method) {
                // 开着上传：开服务（或者更新通知）。参数：通知渠道的名字、标题（个数和进度）、进度（0 到 100，不知道是 -1）
                "hold" -> {
                    channelName = call.argument<String>("channel") ?: channelName
                    title = call.argument<String>("title") ?: ""
                    percent = call.argument<Int>("percent") ?: -1
                    wanted = true
                    if (running) {
                        notify(context)
                    } else if (starting) {
                        // 开起来时用最新的标题
                    } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S || !visible) {
                        start(context)
                    }
                    result.success(running)
                }
                "release" -> {
                    wanted = false
                    stop(context)
                    result.success(null)
                }
                "askNotifications" -> askNotifications(result)
                else -> result.notImplemented()
            }
        }
    }

    fun onStart() {
        visible = true
    }

    /** Activity 退到后台：Android 10、11 上这时才开服务（12 起上传开始时已经开了） */
    fun onStop(context: Context) {
        visible = false
        if (wanted && !running && !starting) start(context)
    }

    private fun start(context: Context) {
        try {
            starting = true
            context.startForegroundService(Intent(context, UploadService::class.java))
        } catch (error: RuntimeException) {
            // Android 12 起 App 在后台时开不了（ForegroundServiceStartNotAllowedException）：这一轮不保活
            starting = false
            Log.w(TAG, "keep-alive not started: ${error.javaClass.simpleName}")
        }
    }

    private fun stop(context: Context) {
        // 还在开：等它调完 startForeground 自己停
        if (starting) return
        context.stopService(Intent(context, UploadService::class.java))
    }

    private fun ensureChannel(context: Context) {
        val manager = context.getSystemService(NotificationManager::class.java)
        val channel = NotificationChannel(CHANNEL, channelName, NotificationManager.IMPORTANCE_LOW).apply {
            setShowBadge(false)
            lockscreenVisibility = Notification.VISIBILITY_SECRET
        }
        // 同一个 id 再建只会更新名字（换了界面语言）
        manager.createNotificationChannel(channel)
    }

    fun notification(context: Context): Notification {
        ensureChannel(context)
        val launch = context.packageManager.getLaunchIntentForPackage(context.packageName)
        val open = launch?.let {
            PendingIntent.getActivity(context, 0, it, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        }
        return Notification.Builder(context, CHANNEL)
            .setSmallIcon(R.drawable.ic_stat_upload)
            .setContentTitle(title)
            .setProgress(100, percent.coerceIn(0, 100), percent < 0)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setVisibility(Notification.VISIBILITY_SECRET)
            .setCategory(Notification.CATEGORY_PROGRESS)
            .setContentIntent(open)
            .build()
    }

    private fun notify(context: Context) {
        context.getSystemService(NotificationManager::class.java).notify(NOTIFICATION_ID, notification(context))
    }


    /**
     * 问一次能不能显示通知（Android 13 起）。已经同意了、更早的系统返回 true；问过一次（不管同意没有）就不再问，
     * 返回现在的状态
     */
    private fun askNotifications(result: MethodChannel.Result) {
        val current = activity.get()
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU || current == null) {
            result.success(true)
            return
        }
        if (current.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED) {
            result.success(true)
            return
        }
        val prefs = current.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        if (prefs.getBoolean("asked", false) || permissionResult != null) {
            result.success(false)
            return
        }
        prefs.edit().putBoolean("asked", true).apply()
        permissionResult = result
        current.requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS), PERMISSION_REQUEST)
    }

    /** MainActivity 收到授权的结果。返回是不是这里问的 */
    fun onPermissionResult(requestCode: Int, grantResults: IntArray): Boolean {
        if (requestCode != PERMISSION_REQUEST) return false
        val granted = grantResults.firstOrNull() == PackageManager.PERMISSION_GRANTED
        permissionResult?.success(granted)
        permissionResult = null
        return true
    }
}

/** 只为让进程活着的前台服务：通知由 [UploadKeepAlive] 画，上传在 Dart 里 */
class UploadService : Service() {
    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        // startForegroundService 之后必须调 startForeground，哪怕马上就停
        startForeground(
            UploadKeepAlive.NOTIFICATION_ID,
            UploadKeepAlive.notification(this),
            ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC,
        )
        UploadKeepAlive.running = true
        UploadKeepAlive.starting = false
        if (!UploadKeepAlive.wanted) stopSelf()
        // 进程被结束后不要重启：上传要 Dart，重启的服务什么都做不了
        return START_NOT_STICKY
    }

    // Android 15 起 dataSync 一天最多 6 小时，到了系统让停
    override fun onTimeout(startId: Int, fgsType: Int) {
        stopSelf()
    }

    override fun onDestroy() {
        UploadKeepAlive.running = false
        stopForeground(STOP_FOREGROUND_REMOVE)
        super.onDestroy()
    }
}
