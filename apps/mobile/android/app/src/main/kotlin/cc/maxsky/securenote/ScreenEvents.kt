package cc.maxsky.securenote

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import androidx.core.content.ContextCompat
import io.flutter.plugin.common.BinaryMessenger
import io.flutter.plugin.common.MethodChannel

/**
 * 息屏（M11 阶段 7，docs/15-mobile-client.md 第 6.2 节）：私密笔记本息屏时立即上锁。M12 阶段 4（D44）加了亮屏和手机解锁：
 * 本地库息屏时关掉，手机解锁后再打开。
 *
 * 这几个广播只能在代码里登记。跟着引擎登记一次（不跟着 Activity）：引擎常驻，在首页按返回退出、Activity 销毁之后，
 * 私密笔记本可能还解锁着，这时息屏也要上锁。
 *
 * - Dart 那边收到 screenOff、screenOn、userPresent（手机解锁了）。App 在后台被系统冻结时要等解冻才送到，
 *   所以 Dart 那边回到前台时还要自己再查一次。
 * - ping：什么都不做，原样回一个数。回到前台判断要不要上锁之前调一次：App 在后台被系统冻结时，息屏的广播要等解冻才送到，
 *   一般就排在回到前台的通知后面；这一来一回让排着的先送过去（同一个主线程，按顺序）。
 */
object ScreenEvents {
    private var channel: MethodChannel? = null
    private var count = 0

    fun attach(context: Context, messenger: BinaryMessenger) {
        if (channel != null) return
        val events = MethodChannel(messenger, "securenote/screen")
        events.setMethodCallHandler { call, result ->
            when (call.method) {
                "ping" -> result.success(count)
                else -> result.notImplemented()
            }
        }
        channel = events
        val receiver = object : BroadcastReceiver() {
            override fun onReceive(context: Context, intent: Intent) {
                when (intent.action) {
                    Intent.ACTION_SCREEN_OFF -> {
                        count++
                        events.invokeMethod("screenOff", count)
                    }
                    Intent.ACTION_SCREEN_ON -> events.invokeMethod("screenOn", null)
                    Intent.ACTION_USER_PRESENT -> events.invokeMethod("userPresent", null)
                }
            }
        }
        val filter = IntentFilter().apply {
            addAction(Intent.ACTION_SCREEN_OFF)
            addAction(Intent.ACTION_SCREEN_ON)
            addAction(Intent.ACTION_USER_PRESENT)
        }
        // 系统发的广播，不导出也收得到
        ContextCompat.registerReceiver(context.applicationContext, receiver, filter, ContextCompat.RECEIVER_NOT_EXPORTED)
    }
}
