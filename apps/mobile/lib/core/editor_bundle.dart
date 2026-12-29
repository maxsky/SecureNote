// 编辑器离线包的清单（packages/editor/webview 构建时写的 assets/editor/sn-editor.json）：
// 桥协议版本、编辑器的 schema 版本、编辑页的内容安全策略、颜色面板的预设（docs/15-mobile-client.md 第 5 节）。
// 连接实例时要比较编辑器的 schema 版本：实例的比 App 内置的新，就不能带着旧 schema 写入（docs/10-api.md 第 1.1 节）。
import 'dart:convert';

import 'package:flutter/services.dart';

const editorManifestAsset = 'assets/editor/sn-editor.json';

/// 文字颜色和高亮的预设：名字按显示的顺序，色值分明暗两种主题（和 Web 的颜色面板同一份数据）
class EditorColors {
  const EditorColors({required this.text, required this.highlight, required this.swatches});

  factory EditorColors.fromJson(Map<String, Object?> json) {
    List<String> names(Object? value) => [for (final item in value as List<Object?>? ?? const []) item as String];
    final swatches = <String, Map<String, Map<String, String>>>{};
    final raw = json['swatches'] as Map<String, Object?>? ?? const {};
    for (final MapEntry(key: kind, value: themes) in raw.entries) {
      swatches[kind] = {
        for (final MapEntry(key: theme, value: colors) in (themes as Map<String, Object?>).entries)
          theme: (colors as Map<String, Object?>).cast<String, String>(),
      };
    }
    return EditorColors(text: names(json['text']), highlight: names(json['highlight']), swatches: swatches);
  }

  static const empty = EditorColors(text: [], highlight: [], swatches: {});

  final List<String> text;
  final List<String> highlight;

  /// `text` / `highlight` → `light` / `dark` → 预设的名字 → `#rrggbb`
  final Map<String, Map<String, Map<String, String>>> swatches;

  /// 色块的颜色：预设按主题取色值，自定义的 `#rrggbb` 原样用。不认识时为 null
  Color? swatch(String? value, {required String kind, required bool dark}) {
    if (value == null) return null;
    final hex = swatches[kind]?[dark ? 'dark' : 'light']?[value] ?? value;
    if (!RegExp(r'^#[0-9a-fA-F]{6}$').hasMatch(hex)) return null;
    return Color(0xFF000000 | int.parse(hex.substring(1), radix: 16));
  }
}

class EditorManifest {
  const EditorManifest({
    required this.bridge,
    required this.schemaVersion,
    required this.csp,
    this.colors = EditorColors.empty,
  });

  factory EditorManifest.fromJson(Map<String, Object?> json) => EditorManifest(
    bridge: json['bridge'] as int? ?? 0,
    schemaVersion: json['schemaVersion'] as int? ?? 0,
    csp: json['csp'] as String? ?? '',
    colors: json['colors'] is Map<String, Object?>
        ? EditorColors.fromJson(json['colors']! as Map<String, Object?>)
        : EditorColors.empty,
  );

  final int bridge;
  final int schemaVersion;

  /// 编辑页的内容安全策略，回环服务用响应头下发
  final String csp;
  final EditorColors colors;
}

/// 读清单。离线包没打进来（只该在开发时出现）时返回 null
Future<EditorManifest?> readEditorManifest([AssetBundle? bundle]) async {
  try {
    final text = await (bundle ?? rootBundle).loadString(editorManifestAsset);
    return EditorManifest.fromJson(jsonDecode(text) as Map<String, Object?>);
  } catch (_) {
    // 资源不存在时 Flutter 抛的是 FlutterError，不是 Exception
    return null;
  }
}

/// 内置的编辑器 schema 版本。离线包没打进来时返回 0：任何实例都会被当成「要更新 App」
Future<int> readBundledEditorSchema([AssetBundle? bundle]) async =>
    (await readEditorManifest(bundle))?.schemaVersion ?? 0;
