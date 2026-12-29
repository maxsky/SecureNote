package cc.maxsky.securenote

import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Matrix
import android.media.ExifInterface
import android.media.MediaMetadataRetriever
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.os.Handler
import android.os.Looper
import android.webkit.MimeTypeMap
import androidx.core.content.FileProvider
import io.flutter.plugin.common.BinaryMessenger
import io.flutter.plugin.common.MethodChannel
import java.io.File
import java.io.ByteArrayOutputStream
import java.util.concurrent.Executors

/**
 * 附件用的平台功能（docs/15-mobile-client.md 第 2 节，M10 阶段 7）。只放非调系统不可的：
 *
 * - securenote/media：文件的类型（按扩展名）、图片和视频的宽高、视频的时长，生成最长边 480 像素的 JPEG 缩略图
 *   （docs/11-attachments.md 第 2 节：图片缩小，视频取第一帧），字节交回 Dart、由它加密后存（不写明文的文件）。
 *   解码在后台线程，不卡界面；
 * - securenote/files：把文件交给系统里能打开它的 App（FileProvider 给出临时的读权限），交出去的副本排好兜底的清理
 *   （HandOffCleanup.kt）；
 * - securenote/network：当前网络是不是不计流量的（「Wi-Fi 下预先下载图片」）。
 */
object AttachmentChannels {
    private const val THUMB = 480
    private val worker = Executors.newSingleThreadExecutor()
    private val main = Handler(Looper.getMainLooper())

    fun register(activity: Activity, messenger: BinaryMessenger) {
        MethodChannel(messenger, "securenote/media").setMethodCallHandler { call, result ->
            when (call.method) {
                "inspect" -> {
                    val path = call.argument<String>("path")!!
                    val name = call.argument<String>("name") ?: ""
                    // 要不要缩略图：要的话 JPEG 的字节放在结果里交回去，不写文件（缓存里的都是加密的，M12 阶段 5）
                    val thumb = call.argument<Boolean>("thumb") == true
                    worker.execute {
                        val info = try {
                            inspect(path, name, thumb)
                        } catch (_: Throwable) {
                            // 读不出来（文件坏了、格式不认识）不妨碍上传：只是没有尺寸和缩略图
                            mapOf("mime" to mimeOf(name))
                        }
                        main.post { result.success(info) }
                    }
                }
                else -> result.notImplemented()
            }
        }

        MethodChannel(messenger, "securenote/files").setMethodCallHandler { call, result ->
            when (call.method) {
                "open" -> {
                    val file = File(call.argument<String>("path")!!)
                    val mime = call.argument<String>("mime") ?: "application/octet-stream"
                    val uri = FileProvider.getUriForFile(activity, "${activity.packageName}.files", file)
                    val intent = Intent(Intent.ACTION_VIEW)
                        .setDataAndType(uri, mime)
                        .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                    try {
                        activity.startActivity(intent)
                        result.success(true)
                    } catch (_: ActivityNotFoundException) {
                        // 手机上没有能打开这种文件的 App
                        result.success(false)
                    }
                }
                // 交出去的明文副本：App 被冻住时 Dart 删不了，由闹钟兜底（HandOffCleanup.kt）
                "watchHandOffs" -> {
                    HandOffCleanup.watch(activity.applicationContext)
                    result.success(null)
                }
                "expireHandOffs" -> {
                    val paths = call.argument<List<String>>("paths") ?: emptyList()
                    val delay = call.argument<Number>("delayMs")?.toLong() ?: HandOffCleanup.GRACE_MS
                    HandOffCleanup.expire(activity.applicationContext, paths, delay)
                    result.success(null)
                }
                else -> result.notImplemented()
            }
        }

        MethodChannel(messenger, "securenote/network").setMethodCallHandler { call, result ->
            when (call.method) {
                "unmetered" -> {
                    val manager = activity.getSystemService(ConnectivityManager::class.java)
                    val caps = manager?.getNetworkCapabilities(manager.activeNetwork)
                    result.success(
                        caps != null &&
                            caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET) &&
                            caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_NOT_METERED),
                    )
                }
                else -> result.notImplemented()
            }
        }
    }

    private fun mimeOf(name: String): String {
        val extension = name.substringAfterLast('.', "").lowercase()
        return MimeTypeMap.getSingleton().getMimeTypeFromExtension(extension) ?: "application/octet-stream"
    }

    private fun inspect(path: String, name: String, thumb: Boolean): Map<String, Any?> {
        val mime = mimeOf(name)
        val info = mutableMapOf<String, Any?>("mime" to mime)
        when {
            mime.startsWith("image/") -> {
                val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
                BitmapFactory.decodeFile(path, bounds)
                if (bounds.outWidth <= 0 || bounds.outHeight <= 0) return info
                // 照片的方向记在 EXIF 里：宽高按转正之后的算，缩略图也转正
                val rotation = exifRotation(path)
                val turned = rotation % 180 == 90
                info["width"] = if (turned) bounds.outHeight else bounds.outWidth
                info["height"] = if (turned) bounds.outWidth else bounds.outHeight
                if (thumb) {
                    // 先按 2 的幂缩小着解码（省内存），再精确缩到 480
                    var sample = 1
                    while (maxOf(bounds.outWidth, bounds.outHeight) / (sample * 2) >= THUMB) sample *= 2
                    val bitmap = BitmapFactory.decodeFile(path, BitmapFactory.Options().apply { inSampleSize = sample })
                    if (bitmap != null) info["thumb"] = thumbOf(bitmap, rotation)
                }
            }
            mime.startsWith("video/") -> {
                val retriever = MediaMetadataRetriever()
                try {
                    retriever.setDataSource(path)
                    val width = retriever.extractMetadata(MediaMetadataRetriever.METADATA_KEY_VIDEO_WIDTH)?.toIntOrNull()
                    val height = retriever.extractMetadata(MediaMetadataRetriever.METADATA_KEY_VIDEO_HEIGHT)?.toIntOrNull()
                    val rotation =
                        retriever.extractMetadata(MediaMetadataRetriever.METADATA_KEY_VIDEO_ROTATION)?.toIntOrNull() ?: 0
                    if (width != null && height != null) {
                        val turned = rotation % 180 == 90
                        info["width"] = if (turned) height else width
                        info["height"] = if (turned) width else height
                    }
                    info["durationMs"] = retriever.extractMetadata(MediaMetadataRetriever.METADATA_KEY_DURATION)?.toLongOrNull()
                    if (thumb) {
                        // 取出来的帧已经按视频的旋转转正了
                        val frame = retriever.getFrameAtTime(0, MediaMetadataRetriever.OPTION_CLOSEST_SYNC)
                        if (frame != null) info["thumb"] = thumbOf(frame, 0)
                    }
                } finally {
                    retriever.release()
                }
            }
        }
        return info
    }

    private fun exifRotation(path: String): Int =
        try {
            when (ExifInterface(path).getAttributeInt(ExifInterface.TAG_ORIENTATION, ExifInterface.ORIENTATION_NORMAL)) {
                ExifInterface.ORIENTATION_ROTATE_90, ExifInterface.ORIENTATION_TRANSPOSE -> 90
                ExifInterface.ORIENTATION_ROTATE_180 -> 180
                ExifInterface.ORIENTATION_ROTATE_270, ExifInterface.ORIENTATION_TRANSVERSE -> 270
                else -> 0
            }
        } catch (_: Exception) {
            0
        }

    /** 缩到最长边 480、转正，压成 JPEG（透明的地方铺白底），返回它的字节 */
    private fun thumbOf(source: Bitmap, rotation: Int): ByteArray {
        val scale = THUMB.toFloat() / maxOf(source.width, source.height)
        val matrix = Matrix().apply {
            if (scale < 1f) postScale(scale, scale)
            if (rotation != 0) postRotate(rotation.toFloat())
        }
        val scaled = Bitmap.createBitmap(source, 0, 0, source.width, source.height, matrix, true)
        val opaque = Bitmap.createBitmap(scaled.width, scaled.height, Bitmap.Config.ARGB_8888)
        Canvas(opaque).apply {
            drawColor(Color.WHITE)
            drawBitmap(scaled, 0f, 0f, null)
        }
        val out = ByteArrayOutputStream()
        opaque.compress(Bitmap.CompressFormat.JPEG, 80, out)
        return out.toByteArray()
    }
}
