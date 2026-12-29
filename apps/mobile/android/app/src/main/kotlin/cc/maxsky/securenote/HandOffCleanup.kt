package cc.maxsky.securenote

import android.app.AlarmManager
import android.app.KeyguardManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.os.PowerManager
import android.os.SystemClock
import android.util.Log
import java.io.File

/**
 * 交给别的 App 打开的附件明文副本（缓存目录 open/ 下，attachment_actions.dart）的兜底清理（M12 阶段 5，2026-12-06 定的）。
 *
 * Android 14 起退到后台的 App 会被冻住（Android 17 的模拟器上实测：回到桌面约 1 分钟后）：之后的息屏通知要等解冻才送到，
 * Dart 里 15 秒的计时器也不走，副本会一直留到下次打开 App。这里排唤醒设备的闹钟（[AlarmManager.setAndAllowWhileIdle]，
 * 不精确、不要特别的权限），到时系统唤醒 App、交给 [HandOffAlarmReceiver]（不启动 Dart）：
 * - 普通附件的副本（open/files/<随机>/）：手机锁着或息屏时，删掉交出去超过 15 秒的；没锁就过一会儿再看。删完就不再排；
 * - 私密附件的副本（open/vault/<随机>/）：上锁时还在 15 秒宽限期里的，记下到期的时间（目录里的 [EXPIRES] 文件），到时删掉。
 *
 * 一开始用的是 WorkManager：实测息屏后任务的延时到了也不跑（JobScheduler 的计时不唤醒设备），要等手机醒来，晚了好几分钟。
 * 闹钟不精确，系统可能推迟一会儿；省电的打盹模式（Doze）里这类闹钟每个 App 约 9 分钟最多一次。App 没被冻住时 Dart 那边
 * 照常 15 秒删，App 启动时整个 open/ 也会删掉（main.dart）。
 */
object HandOffCleanup {
    /** logcat 里的标签：只记个数，不记文件名（排查、集成测试看是谁删的） */
    const val TAG = "SecureNoteHandOffs"
    const val GRACE_MS = 15_000L

    /** 手机没锁时隔多久再看一次 */
    const val POLL_MS = 60_000L

    /** 私密附件的副本到期的时间（毫秒，System.currentTimeMillis） */
    const val EXPIRES = ".securenote-expires"

    /** 交出了一个普通附件的副本：看一遍、排好下一次 */
    fun watch(context: Context) = sweep(context)

    /** 这几个私密附件的副本目录过 [delayMs] 之后删掉 */
    fun expire(context: Context, paths: List<String>, delayMs: Long) {
        val at = System.currentTimeMillis() + delayMs.coerceAtLeast(0L)
        for (path in paths) {
            val dir = File(path)
            if (dir.isDirectory && insideOpen(context, dir)) File(dir, EXPIRES).writeText(at.toString())
        }
        sweep(context)
    }

    /** 删掉该删的，还有留着的就排下一次闹钟（同一个闹钟，后排的换掉先排的） */
    @Synchronized
    fun sweep(context: Context) {
        val open = File(context.cacheDir, "open")
        val keyguard = context.getSystemService(KeyguardManager::class.java)
        val power = context.getSystemService(PowerManager::class.java)
        val locked = keyguard.isKeyguardLocked || !power.isInteractive
        val now = System.currentTimeMillis()
        var next = Long.MAX_VALUE
        var removed = 0
        var left = 0
        for (dir in File(open, "files").listFiles()?.filter { it.isDirectory } ?: emptyList()) {
            val age = now - writtenAt(dir)
            if (locked && age >= GRACE_MS) {
                dir.deleteRecursively()
                removed++
            } else {
                left++
                next = minOf(next, if (locked) GRACE_MS - age else POLL_MS)
            }
        }
        for (dir in File(open, "vault").listFiles()?.filter { it.isDirectory } ?: emptyList()) {
            // 没有到期时间的：私密笔记本还开着，上锁时由 Dart 那边删
            val at = File(dir, EXPIRES).takeIf { it.exists() }?.readText()?.trim()?.toLongOrNull() ?: continue
            if (now >= at) {
                dir.deleteRecursively()
                removed++
            } else {
                left++
                next = minOf(next, at - now)
            }
        }
        val pending = pendingIntent(context)
        val alarms = context.getSystemService(AlarmManager::class.java)
        if (next == Long.MAX_VALUE) {
            alarms.cancel(pending)
        } else {
            alarms.setAndAllowWhileIdle(
                AlarmManager.ELAPSED_REALTIME_WAKEUP,
                SystemClock.elapsedRealtime() + next.coerceAtLeast(1_000L),
                pending,
            )
        }
        if (removed > 0 || left > 0) Log.i(TAG, "sweep: locked=$locked removed=$removed left=$left")
    }

    private fun pendingIntent(context: Context): PendingIntent = PendingIntent.getBroadcast(
        context,
        0,
        Intent(context, HandOffAlarmReceiver::class.java),
        PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
    )

    /** 只认缓存目录 open/ 下面的 */
    private fun insideOpen(context: Context, file: File): Boolean {
        val open = File(context.cacheDir, "open").canonicalPath + File.separator
        return file.canonicalPath.startsWith(open)
    }

    /** 副本最后一次写入的时间：目录和里面的文件，取最新的（大文件解密要一会儿） */
    private fun writtenAt(dir: File): Long =
        maxOf(dir.lastModified(), dir.listFiles()?.maxOfOrNull { it.lastModified() } ?: 0L)
}

/** 闹钟到了：看一遍（只在自己的 App 里用，不导出） */
class HandOffAlarmReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) = HandOffCleanup.sweep(context)
}
