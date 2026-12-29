// 「跟随手机配色」的取色（docs/15-mobile-client.md 第 2.1 节）：自写的平台通道（MainActivity 的 securenote/theme），
// 读系统调色板 accent1 的 600 和 200 两档，分别做浅色、深色的主色。Android 12 以下读不到，返回 null。
import 'package:flutter/services.dart';

const _channel = MethodChannel('securenote/theme');

class AccentColors {
  const AccentColors({required this.light, required this.dark});

  final Color light;
  final Color dark;

  @override
  bool operator ==(Object other) => other is AccentColors && other.light == light && other.dark == dark;

  @override
  int get hashCode => Object.hash(light, dark);
}

Future<AccentColors?> readSystemAccent() async {
  try {
    final colors = await _channel.invokeMapMethod<String, int>('accent');
    if (colors == null) return null;
    return AccentColors(light: Color(colors['light']! & 0xFFFFFFFF), dark: Color(colors['dark']! & 0xFFFFFFFF));
  } on MissingPluginException {
    // 部件测试里没有平台那一侧
    return null;
  }
}
