// 编辑页的内容安全策略（docs/15-mobile-client.md 第 5.5 节）。
// 构建时写进产物的清单（sn-editor.json），App 的本地回环服务从清单里读出来，用响应头下发；
// 编辑器包的浏览器测试也读同一份清单，测的就是 App 里的策略。
//
// - 脚本、样式、字体只来自安装包（回环服务上的同一个源），Markdown 预览的解析 Worker 也一样；
// - 不发任何接口请求（connect-src 只有本源：附件也从回环服务取）；
// - 唯一放开的外部资源是笔记里 https:// 的图片和音视频，加载与否再按主人设置的策略；
// - frame-src 'none'：Android 上的桥（addJavascriptInterface）对页面里的所有框架都可见。
export const CONTENT_SECURITY_POLICY = [
    "default-src 'none'",
    "script-src 'self'",
    // 编辑器会给元素设行内样式（图片宽度、文字颜色等）
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' blob: data: https:",
    "media-src 'self' blob: https:",
    "font-src 'self'",
    "connect-src 'self'",
    "worker-src 'self'",
    "frame-src 'none'",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'none'",
    "frame-ancestors 'none'",
].join('; ');
