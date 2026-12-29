// 在后台建好编辑页的 WebView（docs/15-mobile-client.md 第 5 节）：进了主界面就建，点开笔记时不用再等 0.4–0.7 秒。
// 语言和主题要从界面上取，所以由页面调用。
import 'dart:async';

import 'package:cupertino_ui/cupertino_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../domain/editor/editor_providers.dart';

/// 编辑页用的主题：跟着 App 的深浅色
String editorThemeOf(BuildContext context) =>
    CupertinoTheme.brightnessOf(context) == Brightness.dark ? 'dark' : 'light';

/// 编辑页用的语言：跟着界面语言（编辑器在模块加载时读一次 `<html lang>`，换了语言要重建）
String editorLangOf(BuildContext context) => Localizations.localeOf(context).languageCode == 'en' ? 'en' : 'zh-CN';

void warmEditor(BuildContext context, WidgetRef ref) {
  final lang = editorLangOf(context);
  final theme = editorThemeOf(context);
  // 不在构建的过程中改别的 provider
  scheduleMicrotask(() => unawaited(ref.read(editorEngineProvider.notifier).warm(lang: lang, theme: theme)));
}
