package dev.securenote.probe;

/**
 * 同一个探针的第二个普通服务（没有声明为辅助工具）。集成测试里用它模拟「私密笔记本开着时又开了一个服务」。
 */
public class SecondProbeService extends ProbeService {
    @Override
    protected String name() {
        return "second";
    }
}
