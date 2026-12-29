package cc.maxsky.securenote

import android.app.Activity
import android.content.Intent
import android.graphics.Bitmap
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.provider.OpenableColumns
import android.util.Size
import android.webkit.MimeTypeMap
import android.widget.Toast
import io.flutter.plugin.common.BinaryMessenger
import io.flutter.plugin.common.MethodChannel
import java.io.ByteArrayOutputStream
import java.io.File
import java.lang.ref.WeakReference
import java.util.UUID
import java.util.concurrent.Executors

/**
 * 别的 App 分享来的内容（M12 阶段 6，docs/15-mobile-client.md 第 5.10 节）：[ShareReceiverActivity] 转交给 [MainActivity]，
 * 这里记下来、通知 Dart（securenote/share 通道的 shared），Dart 来取。平台这一侧只做非调系统不可的：
 * 读文件的名称、大小、类型，生成预览的小图（只在内存里），用户点「保存」时把内容复制到 Dart 给的路径（暂存目录，
 * Dart 加密进缓存后删掉）。复制在后台线程，超过上限就停。
 *
 * 文件的读权限是转交时授给 MainActivity 的，MainActivity 在就有效；取走的分享留着地址，直到 Dart 说不要了（release）。
 */
object ShareChannel {
    const val NAME = "securenote/share"
    const val ACTION_SHARE = "cc.maxsky.securenote.action.SHARE"
    const val EXTRA_TEXT = "cc.maxsky.securenote.extra.TEXT"
    const val EXTRA_SUBJECT = "cc.maxsky.securenote.extra.SUBJECT"
    const val EXTRA_TYPE = "cc.maxsky.securenote.extra.TYPE"
    const val EXTRA_URIS = "cc.maxsky.securenote.extra.URIS"
    const val EXTRA_TOKEN = "cc.maxsky.securenote.extra.TOKEN"

    /**
     * 只认 [ShareReceiverActivity] 转交的意图：它带上这个进程里随机生成的标记。入口的别名（启动图标）是导出的，
     * 别的 App 可以用显式意图直接带着 [ACTION_SHARE] 启动它，绕过 ShareReceiverActivity 的过滤（2026-12-08 安全自查）
     */
    val forwardToken: String = UUID.randomUUID().toString()

    /** 一次最多收这么多个文件（多出来的不要） */
    const val MAX_ITEMS = 50

    /** 文字最长这么多个字符（笔记正文的上限是 768 KiB，超过的保存时由编辑器的检查拦下） */
    const val MAX_TEXT = 1_000_000
    const val MAX_SUBJECT = 1_000

    private const val MAX_NAME = 255
    private const val COPY_BUFFER = 64 * 1024

    private class Share(val id: String, val text: String?, val subject: String?, val type: String?, val uris: List<Uri>)

    /** 收到了、Dart 还没取的（新的换掉旧的） */
    private var pending: Share? = null

    /** Dart 取走、还在用的（最多留几个，最早的丢掉） */
    private val taken = LinkedHashMap<String, Share>()

    private var channel: MethodChannel? = null
    private var activity = WeakReference<Activity>(null)
    private val worker = Executors.newSingleThreadExecutor()
    private val main = Handler(Looper.getMainLooper())

    fun register(activity: Activity, messenger: BinaryMessenger) {
        this.activity = WeakReference(activity)
        channel = MethodChannel(messenger, NAME).also { it.setMethodCallHandler { call, result -> handle(call.method, call, result) } }
    }

    /** MainActivity 收到的意图（onCreate、onNewIntent）：是转交来的分享就记下、通知 Dart。返回是不是 */
    fun receive(context: android.content.Context, intent: Intent?): Boolean {
        if (intent?.action != ACTION_SHARE) return false
        if (intent.getStringExtra(EXTRA_TOKEN) != forwardToken) {
            // 不是 ShareReceiverActivity 转交的：不收，也别让系统重建时再交一次
            intent.action = null
            return false
        }
        val uris = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            intent.getParcelableArrayListExtra(EXTRA_URIS, Uri::class.java)
        } else {
            @Suppress("DEPRECATION")
            intent.getParcelableArrayListExtra(EXTRA_URIS)
        } ?: emptyList()
        pending = Share(
            UUID.randomUUID().toString(),
            intent.getStringExtra(EXTRA_TEXT),
            intent.getStringExtra(EXTRA_SUBJECT),
            intent.getStringExtra(EXTRA_TYPE),
            // 再过滤一次（转交前 ShareReceiverActivity 已经过滤过）：读文件之前最后一道
            uris.filter { acceptableSource(context, it) }.take(MAX_ITEMS),
        )
        // 用过了：Activity 被系统重建时 getIntent() 还是它，不能再收一次
        intent.action = null
        channel?.invokeMethod("shared", null)
        return true
    }

    /**
     * 分享来的文件地址能不能收：只收 content://，而且提供它的不能是 SecureNote 自己（自己的 FileProvider 里是交给别的 App
     * 打开的副本，插件的 provider 能映射到整个缓存目录）。file:// 能指到 App 的私有目录（本地库、密钥），被别的 App 骗着
     * 读出来放进笔记，就传到服务器上去了。authority 按系统的规则先去掉「用户号@」的前缀（content://0@<authority>/…
     * 照样会解析到同一个 provider），再问系统它属于哪个包；查不到的不收
     */
    fun acceptableSource(context: android.content.Context, uri: Uri): Boolean {
        if (!uri.scheme.equals("content", ignoreCase = true)) return false
        val authority = uri.authority?.substringAfterLast('@')?.takeIf { it.isNotEmpty() } ?: return false
        val provider = try {
            context.packageManager.resolveContentProvider(authority, 0)
        } catch (_: Exception) {
            null
        } ?: return false
        return provider.packageName != context.packageName
    }

    private fun handle(method: String, call: io.flutter.plugin.common.MethodCall, result: MethodChannel.Result) {
        when (method) {
            "take" -> {
                val share = pending
                pending = null
                if (share == null) {
                    result.success(null)
                    return
                }
                taken[share.id] = share
                while (taken.size > 3) taken.remove(taken.keys.first())
                background(result) { describe(share) }
            }
            "thumbnail" -> {
                val uri = uriOf(call.argument("id"), call.argument("index"))
                val size = call.argument<Int>("size") ?: 192
                if (uri == null) {
                    result.success(null)
                    return
                }
                background(result) { thumbnail(uri, size) }
            }
            "copy" -> {
                val uri = uriOf(call.argument("id"), call.argument("index"))
                val path = call.argument<String>("path")!!
                val maxBytes = call.argument<Number>("maxBytes")?.toLong() ?: Long.MAX_VALUE
                if (uri == null) {
                    result.error("gone", null, null)
                    return
                }
                worker.execute {
                    val outcome = copy(uri, File(path), maxBytes)
                    main.post {
                        if (outcome >= 0) result.success(outcome) else result.error(if (outcome == -2L) "too_large" else "unreadable", null, null)
                    }
                }
            }
            "release" -> {
                taken.remove(call.argument<String>("id"))
                result.success(null)
            }
            // 保存或取消之后回到分享来的那个 App（SecureNote 的任务退到后面，不结束）
            "toBack" -> result.success(activity.get()?.moveTaskToBack(true) ?: false)
            // 回到对方 App 之后的提示：Flutter 画的提示条看不到了，用系统的
            "toast" -> {
                val context = activity.get()?.applicationContext
                if (context != null) Toast.makeText(context, call.arguments as String, Toast.LENGTH_SHORT).show()
                result.success(null)
            }
            else -> result.notImplemented()
        }
    }

    private fun background(result: MethodChannel.Result, work: () -> Any?) {
        worker.execute {
            val value = try {
                work()
            } catch (_: Throwable) {
                null
            }
            main.post { result.success(value) }
        }
    }

    private fun uriOf(id: String?, index: Int?): Uri? = taken[id]?.uris?.getOrNull(index ?: -1)

    private fun context() = activity.get()?.applicationContext

    /** 交给 Dart 的：文字、标题，每个文件的名称、类型、大小（不知道是 -1） */
    private fun describe(share: Share): Map<String, Any?> {
        val resolver = context()?.contentResolver
        val single = share.uris.size == 1
        val items = share.uris.map { uri ->
            var name: String? = null
            var size = -1L
            try {
                resolver?.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE), null, null, null)?.use { cursor ->
                    if (cursor.moveToFirst()) {
                        val nameColumn = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME)
                        val sizeColumn = cursor.getColumnIndex(OpenableColumns.SIZE)
                        if (nameColumn >= 0 && !cursor.isNull(nameColumn)) name = cursor.getString(nameColumn)
                        if (sizeColumn >= 0 && !cursor.isNull(sizeColumn)) size = cursor.getLong(sizeColumn)
                    }
                }
            } catch (_: Throwable) {
                // 对方的 provider 不给查：名称、大小不知道，复制时再说
            }
            val mime = try {
                resolver?.getType(uri)
            } catch (_: Throwable) {
                null
            }?.takeUnless { it.isBlank() || it == "application/octet-stream" }
                ?: share.type?.takeIf { single && !it.contains('*') }
            mapOf("name" to cleanName(name, mime), "mime" to mime, "size" to size)
        }
        return mapOf("id" to share.id, "text" to share.text, "subject" to share.subject, "items" to items)
    }

    /**
     * 文件名：去掉路径分隔符、控制字符，太长的截断。没有扩展名时按类型补上（附件的类型按扩展名判断，
     * AttachmentChannels.mimeOf）；没有名称的叫 shared
     */
    private fun cleanName(raw: String?, mime: String?): String {
        var name = (raw ?: "").replace(Regex("[/\\\\\\p{Cntrl}]"), "_").trim().trimStart('.')
        if (name.isEmpty()) name = "shared"
        if (!name.contains('.') && mime != null) {
            MimeTypeMap.getSingleton().getExtensionFromMimeType(mime)?.let { name = "$name.$it" }
        }
        return if (name.length > MAX_NAME) name.substring(name.length - MAX_NAME) else name
    }

    /** 预览用的小图（JPEG）：系统按类型取（图片缩小、视频取一帧）；取不到返回 null */
    private fun thumbnail(uri: Uri, size: Int): ByteArray? {
        val resolver = context()?.contentResolver ?: return null
        val bitmap = resolver.loadThumbnail(uri, Size(size, size), null)
        return ByteArrayOutputStream().use { out ->
            bitmap.compress(Bitmap.CompressFormat.JPEG, 85, out)
            bitmap.recycle()
            out.toByteArray()
        }
    }

    /** 复制到 [target]，返回字节数；超过 [maxBytes] 返回 -2，读不出来返回 -1。没复制完的删掉 */
    private fun copy(uri: Uri, target: File, maxBytes: Long): Long {
        val resolver = context()?.contentResolver ?: return -1
        var written = 0L
        try {
            target.parentFile?.mkdirs()
            val input = resolver.openInputStream(uri) ?: return -1
            input.use {
                target.outputStream().use { output ->
                    val buffer = ByteArray(COPY_BUFFER)
                    while (true) {
                        val read = input.read(buffer)
                        if (read < 0) break
                        written += read
                        if (written > maxBytes) {
                            target.delete()
                            return -2
                        }
                        output.write(buffer, 0, read)
                    }
                }
            }
            return written
        } catch (_: Throwable) {
            target.delete()
            return -1
        }
    }
}
