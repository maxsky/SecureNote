package cc.maxsky.securenote

import android.app.Activity
import android.content.ClipData
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Parcelable

/**
 * 别的 App 里「分享 → SecureNote」的入口（M12 阶段 6，docs/15-mobile-client.md 第 5.10 节）。不显示界面，只转交：
 * 整理好意图，交给已经在跑的 [MainActivity]（没有就新建），自己马上结束。
 *
 * 不直接让 MainActivity 接分享：分享默认在对方 App 的任务里启动，会多出一个 MainActivity，和原来的抢同一个常驻的
 * Flutter 引擎（FlutterEngineCache），原来的那个就断开了。转交时带 NEW_TASK、CLEAR_TOP、SINGLE_TOP：回到 SecureNote
 * 自己的任务，交给已有的 MainActivity（onNewIntent）。
 *
 * 读文件的授权跟着意图走：对方给这里的临时授权，随转交的意图（ClipData 加读权限）再授给 MainActivity，
 * MainActivity 在就一直有效，用户点「保存」时才复制。
 *
 * 只收 content:// 的文件，而且不收 App 自己的 provider 提供的（[ShareChannel.acceptableSource]）：file:// 的地址能指到 App
 * 自己的私有目录（本地库、密钥），被别的 App 骗着读出来放进笔记，就传到服务器上去了。转交的意图带着进程内的标记
 * （[ShareChannel.forwardToken]），MainActivity 只认带标记的，别的 App 直接启动入口也送不进来。
 */
class ShareReceiverActivity : Activity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val forward = forwardOf(intent)
        if (forward != null) startActivity(forward)
        finish()
    }

    private fun forwardOf(source: Intent?): Intent? {
        if (source == null) return null
        val uris = when (source.action) {
            Intent.ACTION_SEND -> listOfNotNull(source.parcelable<Uri>(Intent.EXTRA_STREAM))
            Intent.ACTION_SEND_MULTIPLE -> source.parcelableList<Uri>(Intent.EXTRA_STREAM)
            else -> return null
        }.ifEmpty { clipUris(source.clipData) }
            .filter { acceptable(it) }
            .distinct()
            .take(ShareChannel.MAX_ITEMS)
        val text = when (source.action) {
            Intent.ACTION_SEND -> source.getCharSequenceExtra(Intent.EXTRA_TEXT)?.toString()
            // 多个的时候 EXTRA_TEXT 可能是一串文字（每个文件一条），也可能只有一条
            else -> source.getCharSequenceArrayListExtra(Intent.EXTRA_TEXT)?.joinToString("\n\n") { it.toString() }
                ?: source.getCharSequenceExtra(Intent.EXTRA_TEXT)?.toString()
        }
        val subject = source.getStringExtra(Intent.EXTRA_SUBJECT) ?: source.getStringExtra(Intent.EXTRA_TITLE)
        if (uris.isEmpty() && text.isNullOrBlank()) return null
        val forward = Intent(this, MainActivity::class.java)
            .setAction(ShareChannel.ACTION_SHARE)
            .putExtra(ShareChannel.EXTRA_TOKEN, ShareChannel.forwardToken)
            .putExtra(ShareChannel.EXTRA_TEXT, text?.take(ShareChannel.MAX_TEXT))
            .putExtra(ShareChannel.EXTRA_SUBJECT, subject?.take(ShareChannel.MAX_SUBJECT))
            .putExtra(ShareChannel.EXTRA_TYPE, source.type)
            .addFlags(
                Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP,
            )
        if (uris.isNotEmpty()) {
            val clip = ClipData.newRawUri("", uris.first())
            for (uri in uris.drop(1)) clip.addItem(ClipData.Item(uri))
            forward.clipData = clip
            forward.putParcelableArrayListExtra(ShareChannel.EXTRA_URIS, ArrayList(uris))
            forward.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        }
        return forward
    }

    private fun clipUris(clip: ClipData?): List<Uri> =
        if (clip == null) emptyList() else (0 until clip.itemCount).mapNotNull { clip.getItemAt(it).uri }

    private fun acceptable(uri: Uri): Boolean = ShareChannel.acceptableSource(this, uri)

    private inline fun <reified T : Parcelable> Intent.parcelable(key: String): T? =
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            getParcelableExtra(key, T::class.java)
        } else {
            @Suppress("DEPRECATION")
            getParcelableExtra(key) as? T
        }

    private inline fun <reified T : Parcelable> Intent.parcelableList(key: String): List<T> =
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            getParcelableArrayListExtra(key, T::class.java)
        } else {
            @Suppress("DEPRECATION")
            getParcelableArrayListExtra(key)
        } ?: emptyList()
}
