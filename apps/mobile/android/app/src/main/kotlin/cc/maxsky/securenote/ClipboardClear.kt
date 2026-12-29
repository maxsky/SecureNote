package cc.maxsky.securenote

import android.content.ClipboardManager
import android.content.Context
import androidx.work.ExistingWorkPolicy
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.Worker
import androidx.work.WorkerParameters
import java.util.concurrent.TimeUnit

/**
 * 复制了验证码器的敏感内容（恢复密钥、验证码）之后，过一会儿清空剪贴板（M13，维护者定的 30 秒）。
 * 标成敏感只让系统的预览不显示内容、建议输入法不收进历史；剪贴板里当前这一条还在，在前台的 App 和输入法照样读得到。
 *
 * 用 WorkManager：App 进了后台、进程被结束也照样执行。再复制一次时重新计时（同名任务替换掉旧的）。
 * 后台不能读剪贴板（Android 10 起），所以不看里面是什么，到时间就清。
 * 30 秒是尽力而为：手机进了 Doze、App 被系统归到受限的分组时，WorkManager 的延时任务会推迟。所以还记下到期的时间，
 * 回到 App（窗口拿到焦点、能读剪贴板）时过了时间、剪贴板里还是我们放的那一条（带着 [MARK]），就补清一次。
 */
class ClipboardClear(context: Context, params: WorkerParameters) : Worker(context, params) {
    companion object {
        private const val WORK = "securenote.clipboard.clear"
        private const val PREFS = "securenote.clipboard"
        private const val DUE = "clear_at"

        /** 我们放进剪贴板、到时要清的那一条在描述的 extras 里带着这个记号 */
        const val MARK = "cc.maxsky.securenote.clipboard.clear"

        fun schedule(context: Context, seconds: Long) {
            context.applicationContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit()
                .putLong(DUE, System.currentTimeMillis() + TimeUnit.SECONDS.toMillis(seconds))
                .apply()
            val request = OneTimeWorkRequestBuilder<ClipboardClear>()
                .setInitialDelay(seconds, TimeUnit.SECONDS)
                .build()
            WorkManager.getInstance(context.applicationContext)
                .enqueueUniqueWork(WORK, ExistingWorkPolicy.REPLACE, request)
        }

        /**
         * 窗口拿到焦点时（MainActivity）：过了清空的时间、延时任务还没清（被推迟了），剪贴板里还是我们放的那一条，
         * 就现在清。主人之后自己复制的别的内容不动
         */
        fun catchUp(context: Context) {
            val prefs = context.applicationContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
            val due = prefs.getLong(DUE, 0L)
            if (due == 0L || System.currentTimeMillis() < due) return
            prefs.edit().remove(DUE).apply()
            val clipboard = context.getSystemService(ClipboardManager::class.java)
            val ours = clipboard.primaryClipDescription?.extras?.getBoolean(MARK, false) == true
            if (ours) clipboard.clearPrimaryClip()
        }
    }

    override fun doWork(): Result {
        val clipboard = applicationContext.getSystemService(ClipboardManager::class.java)
        clipboard.clearPrimaryClip()
        applicationContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().remove(DUE).apply()
        return Result.success()
    }
}
