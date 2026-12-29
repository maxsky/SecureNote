package cc.maxsky.securenote

import android.content.Context
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.util.Log
import android.util.Size
import android.view.View
import androidx.camera.core.Camera
import androidx.camera.core.CameraSelector
import androidx.camera.core.ImageAnalysis
import androidx.camera.core.ImageProxy
import androidx.camera.core.Preview
import androidx.camera.core.resolutionselector.ResolutionSelector
import androidx.camera.core.resolutionselector.ResolutionStrategy
import androidx.camera.lifecycle.ProcessCameraProvider
import androidx.camera.view.PreviewView
import androidx.core.content.ContextCompat
import androidx.fragment.app.FragmentActivity
import cc.maxsky.otpward.OtpWardJni
import io.flutter.embedding.engine.FlutterEngine
import io.flutter.plugin.common.BinaryMessenger
import io.flutter.plugin.common.MethodCall
import io.flutter.plugin.common.MethodChannel
import io.flutter.plugin.common.StandardMessageCodec
import io.flutter.plugin.platform.PlatformView
import io.flutter.plugin.platform.PlatformViewFactory
import java.lang.ref.WeakReference
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean

/**
 * 验证码器的相机扫码（M13 阶段 7，docs/15-mobile-client.md 第 6.10 节）。
 *
 * 扫码页里嵌一个原生视图（PlatformView）：CameraX 的预览画在 PreviewView 上，分析用的画面只取亮度平面（Y），
 * 原地交给 OTPWard 找二维码（[OtpWardJni.scanFrame]，直接内存，不复制、不经过 Dart）。
 * 找到认得的二维码就停下分析，告诉 Dart「有了」，Dart 再问 OTPWard 是哪一种；
 * 二维码不是验证码的、存不了的，告诉 Dart 一声（每 2 秒最多一次），接着扫。
 *
 * 每个视图一条自己的通道 `securenote/otp-scanner/<id>`。Dart 挂好通道后调 `start` 才打开相机（免得事件比通道先到），
 * 回复有没有手电筒；`torch` 开关手电筒；`resume` 接着扫（扫到的种类现在还不支持时）。
 * 事件：`found`、`rejected`（OTPWard 的状态码）、`failed`（相机打不开）。
 *
 * 相机跟着 Activity 的生命周期：到了后台自动关掉（验证码器那时也上锁了，扫码页随之退出）。视图销毁时解绑、等分析线程停下。
 */
object OtpScanner {
    const val VIEW_TYPE = "securenote/otp-scanner"
    private const val TAG = "SNOtpScan"

    private val factory = Factory()

    /** 每个接上缓存引擎的 Activity 都调一次：视图挂到当前的 Activity 上 */
    fun register(activity: FragmentActivity, engine: FlutterEngine) {
        factory.activity = WeakReference(activity)
        factory.messenger = engine.dartExecutor.binaryMessenger
        // 同一个引擎只能登记一次，之后 Activity 换了只换引用
        engine.platformViewsController.registry.registerViewFactory(VIEW_TYPE, factory)
    }

    private class Factory : PlatformViewFactory(StandardMessageCodec.INSTANCE) {
        var activity: WeakReference<FragmentActivity>? = null
        var messenger: BinaryMessenger? = null

        override fun create(context: Context, viewId: Int, args: Any?): PlatformView {
            val activity = activity?.get() ?: error("no activity")
            return ScanView(activity, messenger ?: error("no engine"), viewId)
        }
    }

    private class ScanView(
        private val activity: FragmentActivity,
        messenger: BinaryMessenger,
        id: Int,
    ) : PlatformView, MethodChannel.MethodCallHandler {
        // TextureView 模式：嵌在 Flutter 里时 SurfaceView 画不出来
        private val preview = PreviewView(activity).apply {
            implementationMode = PreviewView.ImplementationMode.COMPATIBLE
            scaleType = PreviewView.ScaleType.FILL_CENTER
        }
        private val channel = MethodChannel(messenger, "$VIEW_TYPE/$id")
        private val main = Handler(Looper.getMainLooper())
        private val analyzer: ExecutorService = Executors.newSingleThreadExecutor()
        private val paused = AtomicBoolean(false)

        @Volatile
        private var disposed = false
        private var provider: ProcessCameraProvider? = null
        private var camera: Camera? = null
        private var lastRejected = 0L

        init {
            channel.setMethodCallHandler(this)
        }

        override fun getView(): View = preview

        override fun onMethodCall(call: MethodCall, result: MethodChannel.Result) {
            when (call.method) {
                "start" -> start(result)
                "torch" -> {
                    camera?.cameraControl?.enableTorch(call.arguments as Boolean)
                    result.success(null)
                }
                "resume" -> {
                    paused.set(false)
                    result.success(null)
                }
                else -> result.notImplemented()
            }
        }

        private fun start(result: MethodChannel.Result) {
            val future = ProcessCameraProvider.getInstance(activity)
            future.addListener({
                if (disposed) return@addListener result.success(null)
                try {
                    result.success(bind(future.get()))
                } catch (e: Exception) {
                    // 没有相机、相机被别的 App 占着、系统策略禁用
                    Log.w(TAG, "camera failed: $e")
                    result.error("failed", e.toString(), null)
                }
            }, ContextCompat.getMainExecutor(activity))
        }

        /** 打开相机，返回有没有手电筒 */
        private fun bind(provider: ProcessCameraProvider): Map<String, Any> {
            this.provider = provider
            val selector = listOf(CameraSelector.DEFAULT_BACK_CAMERA, CameraSelector.DEFAULT_FRONT_CAMERA)
                .firstOrNull { provider.hasCamera(it) } ?: error("no camera")
            val previewCase = Preview.Builder().build().also { it.surfaceProvider = preview.surfaceProvider }
            // 720p 够认手机屏幕上、纸上的二维码，分析一帧也快；新的一帧来时还没分析完就丢掉旧的
            val analysis = ImageAnalysis.Builder()
                .setResolutionSelector(
                    ResolutionSelector.Builder()
                        .setResolutionStrategy(
                            ResolutionStrategy(
                                Size(1280, 720),
                                ResolutionStrategy.FALLBACK_RULE_CLOSEST_HIGHER_THEN_LOWER,
                            ),
                        )
                        .build(),
                )
                .setBackpressureStrategy(ImageAnalysis.STRATEGY_KEEP_ONLY_LATEST)
                .setOutputImageFormat(ImageAnalysis.OUTPUT_IMAGE_FORMAT_YUV_420_888)
                .build()
            analysis.setAnalyzer(analyzer, ::analyze)
            provider.unbindAll()
            val camera = provider.bindToLifecycle(activity, selector, previewCase, analysis)
            this.camera = camera
            return mapOf("torch" to camera.cameraInfo.hasFlashUnit())
        }

        private fun analyze(image: ImageProxy) {
            image.use {
                if (disposed || paused.get()) return
                val plane = it.planes[0]
                val status = OtpWardJni.scanFrame(plane.buffer, it.width, it.height, plane.rowStride)
                when (status) {
                    OtpWardJni.ERR_NO_CODE -> Unit
                    OtpWardJni.OK -> {
                        paused.set(true)
                        send("found", null)
                    }
                    else -> {
                        val now = SystemClock.elapsedRealtime()
                        if (now - lastRejected >= REJECT_INTERVAL_MS) {
                            lastRejected = now
                            send("rejected", status)
                        }
                    }
                }
            }
        }

        private fun send(event: String, arguments: Any?) {
            main.post { if (!disposed) channel.invokeMethod(event, arguments) }
        }

        override fun dispose() {
            disposed = true
            paused.set(true)
            channel.setMethodCallHandler(null)
            provider?.unbindAll()
            camera = null
            // 等手上的那一帧分析完：之后不会再有扫到的内容放进 OTPWard（Dart 那边离开扫码页时会清掉）
            analyzer.shutdown()
            try {
                analyzer.awaitTermination(1, TimeUnit.SECONDS)
            } catch (_: InterruptedException) {
                Thread.currentThread().interrupt()
            }
        }

        companion object {
            private const val REJECT_INTERVAL_MS = 2000L
        }
    }
}
