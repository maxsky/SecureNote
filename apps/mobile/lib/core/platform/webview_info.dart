// 系统 WebView 的版本和编辑页的门槛（docs/15-mobile-client.md 第 5 节）。
// 版本要在创建 WebView 之前知道，所以不从网页的 userAgent 读，走平台通道（MainActivity 的 securenote/webview）。
import 'package:flutter/services.dart';

/// 编辑页和阅读视图要求的 Chromium 主版本（D35）。低于它时编辑停用，阅读只显示纯文本。
const editorMinChromium = 126;

const _channel = MethodChannel('securenote/webview');

class WebViewInfo {
  const WebViewInfo(this.packageName, this.versionName);

  final String packageName;
  final String versionName;

  /// versionName 开头的主版本号，比如 149.0.7827.5 → 149
  int? get major => int.tryParse(versionName.split('.').first);

  /// 编辑页能不能用
  bool get supported => (major ?? 0) >= editorMinChromium;
}

/// 读系统 WebView 的包名和版本。没有可用的 WebView（被停用、没装）时返回 null，按低于门槛处理。
Future<WebViewInfo?> readWebViewInfo() async {
  final info = await _channel.invokeMapMethod<String, Object?>('packageInfo');
  if (info == null) return null;
  return WebViewInfo(info['packageName'] as String? ?? '', info['versionName'] as String? ?? '');
}
