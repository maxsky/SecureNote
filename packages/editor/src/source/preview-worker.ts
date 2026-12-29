// 预览的 Worker 入口（docs/13-editor-spec.md 10.4 节）。
// 1 MiB 的源码放在主线程解析时按键延迟明显；放在这里，主线程每次只占用几毫秒。
// 这个文件的依赖里只有 schema 和 Markdown 规则，没有编辑器界面，也没有 KaTeX、Mermaid。
import { type PreviewRequest, createPreviewEngine } from './preview-engine';

const handle = createPreviewEngine();
const scope = self as unknown as { postMessage(message: unknown): void };

self.addEventListener('message', (event: MessageEvent<PreviewRequest>) => {
    scope.postMessage(handle(event.data));
});
