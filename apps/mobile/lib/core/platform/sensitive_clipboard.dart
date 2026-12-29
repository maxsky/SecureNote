// 复制敏感的文字（分享链接，docs/15-mobile-client.md 第 5.9 节）：Android 上经 MainActivity 的 securenote/clipboard
// 把剪贴板的内容标成敏感，Android 13 起复制后的预览里不显示内容（2026-12-01 定的，D37）。
// 平台那一侧不在时（部件测试，以后还没接上的平台）退回 Flutter 自带的复制。
import 'package:flutter/services.dart';

const _channel = MethodChannel('securenote/clipboard');

/// 复制 [text]。返回系统是不是自己会提示「已复制」（Android 13 起会，App 就不用再提示）
Future<bool> copySensitive(String text) async {
  try {
    return await _channel.invokeMethod<bool>('copySensitive', text) ?? false;
  } on MissingPluginException {
    await Clipboard.setData(ClipboardData(text: text));
    return false;
  }
}
