package dev.securenote.probe;

import android.accessibilityservice.AccessibilityService;
import android.accessibilityservice.AccessibilityServiceInfo;
import android.accessibilityservice.GestureDescription;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.graphics.Bitmap;
import android.graphics.Path;
import android.os.Build;
import android.text.TextUtils;
import android.util.Log;
import android.view.Display;
import android.view.accessibility.AccessibilityEvent;
import android.view.accessibility.AccessibilityNodeInfo;
import android.view.accessibility.AccessibilityWindowInfo;

import java.io.File;
import java.io.FileOutputStream;
import java.util.List;

/**
 * 冒充「别的 App」的无障碍服务，没有声明为辅助工具（isAccessibilityTool=false）。M9 验证时写的，
 * M11 阶段 7 搬来给 App 的集成测试用（integration_test/vault_guard_test.dart）：看私密页面标为无障碍敏感之后它还读不读得到。
 * 收到广播时把当前所有窗口的无障碍树打到 logcat（标签 A11YPROBE），或者截一张屏存到自己的外部存储目录；
 * 试验台发出的事件里带文字的也打出来。
 *   adb shell am broadcast -a dev.securenote.probe.DUMP
 *   adb shell am broadcast -a dev.securenote.probe.SHOT
 * 替用户点按钮（2026-11-30 问的：能不能不让无障碍服务点「继续」）：
 *   adb shell am broadcast -a dev.securenote.probe.CLICK --es label continue    按名字找到「继续」，对它执行点击
 *   adb shell am broadcast -a dev.securenote.probe.TAP --ei x 540 --ei y 1500    在这个坐标模拟一次手指点击
 */
public class ProbeService extends AccessibilityService {
    static final String TAG = "A11YPROBE";
    static final String BENCH = "cc.maxsky.securenote";
    static final String DUMP = "dev.securenote.probe.DUMP";
    static final String SHOT = "dev.securenote.probe.SHOT";
    static final String CLICK = "dev.securenote.probe.CLICK";
    static final String TAP = "dev.securenote.probe.TAP";

    private BroadcastReceiver receiver;

    protected String name() {
        return "probe";
    }

    private void log(String message) {
        Log.i(TAG, name() + " " + message);
    }

    @Override
    protected void onServiceConnected() {
        receiver = new BroadcastReceiver() {
            @Override
            public void onReceive(Context context, Intent intent) {
                if (DUMP.equals(intent.getAction())) {
                    dump();
                } else if (CLICK.equals(intent.getAction())) {
                    // 中文经过 adb 传参可能出编码问题，用英文代号
                    String label = intent.getStringExtra("label");
                    click("continue".equals(label) ? "继续" : label);
                } else if (TAP.equals(intent.getAction())) {
                    tap(intent.getIntExtra("x", 0), intent.getIntExtra("y", 0));
                } else {
                    shot();
                }
            }
        };
        IntentFilter filter = new IntentFilter();
        filter.addAction(DUMP);
        filter.addAction(SHOT);
        filter.addAction(CLICK);
        filter.addAction(TAP);
        if (Build.VERSION.SDK_INT >= 33) {
            registerReceiver(receiver, filter, Context.RECEIVER_EXPORTED);
        } else {
            registerReceiver(receiver, filter);
        }
        AccessibilityServiceInfo info = getServiceInfo();
        boolean tool = Build.VERSION.SDK_INT >= 31 && info.isAccessibilityTool();
        log("connected sdk=" + Build.VERSION.SDK_INT + " tool=" + tool + " flags=" + info.flags);
    }

    @Override
    public void onDestroy() {
        if (receiver != null) {
            unregisterReceiver(receiver);
        }
        super.onDestroy();
    }

    @Override
    public void onAccessibilityEvent(AccessibilityEvent event) {
        // 2026-11-30 起记录所有 App 的事件（看输入二级密码时，试验台和键盘发出的事件里有没有密码）
        String pkg = String.valueOf(event.getPackageName());
        List<CharSequence> texts = event.getText();
        CharSequence desc = event.getContentDescription();
        if (texts.isEmpty() && desc == null) {
            return;
        }
        log("event " + AccessibilityEvent.eventTypeToString(event.getEventType())
                + " pkg=" + pkg + " password=" + event.isPassword()
                + " text=" + clip(TextUtils.join("|", texts)) + " desc=" + clip(desc)
                + " before=" + clip(event.getBeforeText()));
    }

    @Override
    public void onInterrupt() {
    }

    private void dump() {
        // 节点数、带文字的节点数、试验台窗口里的节点数
        int[] counts = new int[3];
        List<AccessibilityWindowInfo> windows = getWindows();
        log("dump windows=" + windows.size());
        for (AccessibilityWindowInfo w : windows) {
            AccessibilityNodeInfo root = w.getRoot();
            CharSequence pkg = root == null ? null : root.getPackageName();
            log("window id=" + w.getId() + " type=" + w.getType() + " title=" + w.getTitle()
                    + " root=" + (root != null) + " pkg=" + pkg);
            if (root != null) {
                walk(root, 0, counts, BENCH.equals(String.valueOf(pkg)));
            }
        }
        AccessibilityNodeInfo active = getRootInActiveWindow();
        log("active root=" + (active != null) + " pkg=" + (active == null ? null : active.getPackageName()));
        log("dump done nodes=" + counts[0] + " texts=" + counts[1] + " benchNodes=" + counts[2]);
    }

    /** 在所有窗口里找文字或描述等于 label 的节点，对它（或最近的可点击的上级）执行点击 */
    private void click(String label) {
        int found = 0;
        boolean performed = false;
        for (AccessibilityWindowInfo w : getWindows()) {
            AccessibilityNodeInfo root = w.getRoot();
            if (root == null) {
                continue;
            }
            AccessibilityNodeInfo node = find(root, label);
            if (node == null) {
                continue;
            }
            found++;
            AccessibilityNodeInfo target = node;
            while (target != null && !target.isClickable()) {
                target = target.getParent();
            }
            performed |= (target == null ? node : target).performAction(AccessibilityNodeInfo.ACTION_CLICK);
        }
        log("click label=" + label + " found=" + found + " performed=" + performed);
    }

    private AccessibilityNodeInfo find(AccessibilityNodeInfo node, String label) {
        CharSequence text = node.getText();
        CharSequence desc = node.getContentDescription();
        if ((text != null && label.contentEquals(text)) || (desc != null && label.contentEquals(desc))) {
            return node;
        }
        for (int i = 0; i < node.getChildCount(); i++) {
            AccessibilityNodeInfo child = node.getChild(i);
            if (child != null) {
                AccessibilityNodeInfo hit = find(child, label);
                if (hit != null) {
                    return hit;
                }
            }
        }
        return null;
    }

    /** 不看无障碍树，直接在坐标上模拟一次手指点击（知道界面布局的恶意服务可以这样做） */
    private void tap(final int x, final int y) {
        Path path = new Path();
        path.moveTo(x, y);
        GestureDescription gesture = new GestureDescription.Builder()
                .addStroke(new GestureDescription.StrokeDescription(path, 0, 60))
                .build();
        boolean dispatched = dispatchGesture(gesture, new GestureResultCallback() {
            @Override
            public void onCompleted(GestureDescription description) {
                log("tap completed x=" + x + " y=" + y);
            }

            @Override
            public void onCancelled(GestureDescription description) {
                log("tap cancelled x=" + x + " y=" + y);
            }
        }, null);
        log("tap dispatched=" + dispatched + " x=" + x + " y=" + y);
    }

    private void walk(AccessibilityNodeInfo node, int depth, int[] counts, boolean bench) {
        counts[0]++;
        if (bench) {
            counts[2]++;
        }
        CharSequence text = node.getText();
        CharSequence desc = node.getContentDescription();
        if (text != null || desc != null) {
            counts[1]++;
            String sensitive = Build.VERSION.SDK_INT >= 34 ? " sensitive=" + node.isAccessibilityDataSensitive() : "";
            log("node d=" + depth + " " + node.getClassName() + " text=" + clip(text) + " desc=" + clip(desc) + sensitive);
        }
        for (int i = 0; i < node.getChildCount(); i++) {
            AccessibilityNodeInfo child = node.getChild(i);
            if (child != null) {
                walk(child, depth + 1, counts, bench);
            }
        }
    }

    private void shot() {
        if (Build.VERSION.SDK_INT < 30) {
            log("shot unsupported sdk=" + Build.VERSION.SDK_INT);
            return;
        }
        takeScreenshot(Display.DEFAULT_DISPLAY, getMainExecutor(), new TakeScreenshotCallback() {
            @Override
            public void onSuccess(ScreenshotResult result) {
                Bitmap hardware = Bitmap.wrapHardwareBuffer(result.getHardwareBuffer(), result.getColorSpace());
                Bitmap bitmap = hardware.copy(Bitmap.Config.ARGB_8888, false);
                File file = new File(getExternalFilesDir(null), "shot.png");
                try (FileOutputStream out = new FileOutputStream(file)) {
                    bitmap.compress(Bitmap.CompressFormat.PNG, 100, out);
                    log("shot saved " + file + " " + bitmap.getWidth() + "x" + bitmap.getHeight());
                } catch (Exception e) {
                    log("shot save failed " + e);
                }
                result.getHardwareBuffer().close();
            }

            @Override
            public void onFailure(int errorCode) {
                log("shot failed code=" + errorCode);
            }
        });
        // Android 14 起还能只截一个窗口：开着 FLAG_SECURE 的窗口应返回 ERROR_TAKE_SCREENSHOT_SECURE_WINDOW
        if (Build.VERSION.SDK_INT >= 34) {
            for (AccessibilityWindowInfo w : getWindows()) {
                if (w.getType() != AccessibilityWindowInfo.TYPE_APPLICATION) {
                    continue;
                }
                final int id = w.getId();
                takeScreenshotOfWindow(id, getMainExecutor(), new TakeScreenshotCallback() {
                    @Override
                    public void onSuccess(ScreenshotResult result) {
                        log("window shot ok id=" + id + " title=" + w.getTitle());
                        result.getHardwareBuffer().close();
                    }

                    @Override
                    public void onFailure(int errorCode) {
                        log("window shot failed id=" + id + " title=" + w.getTitle() + " code=" + errorCode);
                    }
                });
            }
        }
    }

    private static String clip(CharSequence s) {
        if (s == null) {
            return "null";
        }
        String t = s.toString().replace('\n', ' ');
        return t.length() > 120 ? t.substring(0, 120) + "…" : t;
    }
}
