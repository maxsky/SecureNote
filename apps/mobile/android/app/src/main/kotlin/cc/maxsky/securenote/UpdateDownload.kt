package cc.maxsky.securenote

import java.io.File
import java.io.FileOutputStream
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import kotlin.random.Random

/** 要下载的安装包。[headers] 里有会话令牌，只在内存里，不写进文件、Intent 和日志 */
class UpdateRequest(
    val url: String,
    val headers: Map<String, String>,
    val version: String,
    val size: Long,
    val sha256: String,
)

/** 下载不下去的原因，和 Dart 的 UpdateFailure 对应 */
class UpdateException(val reason: String) : Exception(reason)

/**
 * 把安装包下载到 [dir]，核对 SHA-256（docs/15-mobile-client.md 第 9 节，D57）。在自己的线程上跑，不碰界面。
 *
 * 先写 `.part`，断了留着，下次从断的地方接着下（Range）；网络出错自动重试，连着 [MAX_FAILURES] 次一点没下到才算失败。
 * 哈希对不上就删掉。取消也删掉。
 */
class UpdateDownload(private val request: UpdateRequest, private val dir: File) {
    private val stopped = CountDownLatch(1)

    @Volatile
    private var connection: HttpURLConnection? = null

    /** 用户取消了（文件要删），不是系统让停的 */
    @Volatile
    private var cancelled = false

    private val base = "${request.version}-${request.sha256.take(8)}"
    private val part = File(dir, "$base.part")
    private val target = File(dir, "$base.apk")

    /** 停下来。[discard] 为真是用户取消，下到一半的也删掉 */
    fun stop(discard: Boolean) {
        cancelled = cancelled || discard
        stopped.countDown()
        // 正在读的地方会抛 IOException。断开会等网络，不能在主线程上做
        Thread { connection?.disconnect() }.start()
    }

    /** 下载到核对完为止，返回安装包。停下、失败时抛 [UpdateException] */
    fun run(onProgress: (Long) -> Unit): File {
        dir.mkdirs()
        // 只留这一个版本的
        dir.listFiles()?.filter { it != part && it != target }?.forEach { it.delete() }
        if (target.length() == request.size && sha256Of(target) == request.sha256) return target
        target.delete()
        try {
            fetch(onProgress)
            if (sha256Of(part) != request.sha256) throw UpdateException("corrupt")
            if (!part.renameTo(target)) throw UpdateException("storage")
            return target
        } catch (error: UpdateException) {
            if (cancelled || error.reason == "corrupt") part.delete()
            throw error
        }
    }

    private fun fetch(onProgress: (Long) -> Unit) {
        var failures = 0
        if (part.length() > request.size) part.delete()
        onProgress(part.length())
        while (part.length() < request.size) {
            checkStopped()
            if (dir.usableSpace < request.size - part.length()) throw UpdateException("space")
            val before = part.length()
            try {
                fetchOnce(onProgress)
            } catch (error: IOException) {
                checkStopped()
                failures = if (part.length() > before) 1 else failures + 1
                if (failures >= MAX_FAILURES) throw UpdateException("network")
                val wait = (1000L shl (failures - 1)).coerceAtMost(MAX_WAIT_MS)
                stopped.await(wait / 2 + Random.nextLong(wait / 2 + 1), TimeUnit.MILLISECONDS)
            }
        }
        checkStopped()
    }

    private fun fetchOnce(onProgress: (Long) -> Unit) {
        val from = part.length()
        val http = URL(request.url).openConnection() as HttpURLConnection
        connection = http
        try {
            http.connectTimeout = CONNECT_TIMEOUT_MS
            http.readTimeout = READ_TIMEOUT_MS
            // 带着会话令牌，不跟着跳到别处
            http.instanceFollowRedirects = false
            http.setRequestProperty("Accept-Encoding", "identity")
            request.headers.forEach { (name, value) -> http.setRequestProperty(name, value) }
            if (from > 0) http.setRequestProperty("Range", "bytes=$from-")
            // stop 可能赶在 connection 赋值之前
            checkStopped()
            val status = http.responseCode
            val append = when {
                status == 200 -> false
                status == 206 && http.getHeaderField("Content-Range")?.startsWith("bytes $from-") == true -> true
                status == 206 || status == 416 -> {
                    part.delete()
                    throw IOException("range not usable")
                }
                status == 401 -> throw UpdateException("session")
                status == 429 || status >= 500 -> throw IOException("HTTP $status")
                else -> throw UpdateException("unavailable")
            }
            var received = if (append) from else 0L
            http.inputStream.use { input ->
                FileOutputStream(part, append).use { output ->
                    val buffer = ByteArray(64 * 1024)
                    while (true) {
                        val count = input.read(buffer)
                        if (count < 0) break
                        received += count
                        if (received > request.size) throw UpdateException("corrupt")
                        output.write(buffer, 0, count)
                        onProgress(received)
                        checkStopped()
                    }
                }
            }
            if (received < request.size) throw IOException("connection closed early")
        } finally {
            connection = null
            http.disconnect()
        }
    }

    private fun checkStopped() {
        if (stopped.count == 0L) throw UpdateException(if (cancelled) "cancelled" else "stopped")
    }

    private companion object {
        const val MAX_FAILURES = 8
        const val MAX_WAIT_MS = 30_000L
        const val CONNECT_TIMEOUT_MS = 15_000
        const val READ_TIMEOUT_MS = 30_000

        fun sha256Of(file: File): String {
            val digest = MessageDigest.getInstance("SHA-256")
            file.inputStream().use { input ->
                val buffer = ByteArray(64 * 1024)
                while (true) {
                    val count = input.read(buffer)
                    if (count < 0) break
                    digest.update(buffer, 0, count)
                }
            }
            return digest.digest().joinToString("") { "%02x".format(it) }
        }
    }
}
