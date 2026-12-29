package dev.securenote.probe;

/**
 * 同一个探针，但在配置里声明为辅助工具（isAccessibilityTool=true）。读屏、开关控制这类真正的辅助工具这样声明；
 * 这个声明是 App 自己写的，用来看冒充辅助工具能不能读到标为敏感的内容。
 */
public class ToolProbeService extends ProbeService {
    @Override
    protected String name() {
        return "tool";
    }
}
