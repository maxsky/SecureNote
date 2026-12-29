// 主题相关的状态：系统的取色（回到前台时重读）、「跟随手机配色」开关、算出来的主色。
import 'package:cupertino_ui/cupertino_ui.dart';
import 'package:riverpod_annotation/riverpod_annotation.dart';

import '../../data/settings/app_settings.dart';
import '../platform/system_accent.dart';
import 'app_theme.dart';

part 'theme_providers.g.dart';

/// 启动时（runApp 之前）读好的系统取色，在 main 里覆盖：启动时不先闪一下默认色。
@Riverpod(keepAlive: true)
AccentColors? initialAccent(Ref ref) => null;

/// 当前的系统取色。改了壁纸配色之后系统会重建 Activity，Dart 这边回到前台时重读（[refresh]）。
@Riverpod(keepAlive: true)
class SystemAccent extends _$SystemAccent {
  @override
  AccentColors? build() => ref.watch(initialAccentProvider);

  Future<void> refresh() async {
    final next = await readSystemAccent();
    if (next != state) state = next;
  }
}

/// App 本机设置的存放处。main 里按 App 的私有目录覆盖；部件测试里为 null，只改内存
@Riverpod(keepAlive: true)
AppSettingsStore? appSettingsStore(Ref ref) => null;

/// 启动时（runApp 之前）读好的本机设置
@Riverpod(keepAlive: true)
AppSettings initialAppSettings(Ref ref) => const AppSettings();

/// 「跟随手机配色」，默认关。改了马上存进本机设置
@Riverpod(keepAlive: true)
class FollowSystemAccent extends _$FollowSystemAccent {
  @override
  bool build() => ref.watch(initialAppSettingsProvider).followSystemAccent;

  Future<void> set(bool value) async {
    state = value;
    final store = ref.read(appSettingsStoreProvider);
    if (store == null) return;
    await store.save((await store.load()).copyWith(followSystemAccent: value));
  }
}

/// 每篇 Markdown 笔记上次编辑时用的视图（source / preview），没记过的是源码（和移动 Web 一样）
@Riverpod(keepAlive: true)
class MarkdownViews extends _$MarkdownViews {
  @override
  Map<String, String> build() => ref.watch(initialAppSettingsProvider).markdownViews;

  Future<void> remember(String noteId, String view) async {
    if (state[noteId] == view) return;
    final next = Map<String, String>.of(state)..remove(noteId);
    next[noteId] = view;
    while (next.length > AppSettings.maxMarkdownViews) {
      next.remove(next.keys.first);
    }
    state = next;
    final store = ref.read(appSettingsStoreProvider);
    if (store == null) return;
    await store.save((await store.load()).copyWith(markdownViews: next));
  }
}

@riverpod
Color primary(Ref ref) =>
    primaryColor(followSystem: ref.watch(followSystemAccentProvider), accent: ref.watch(systemAccentProvider));
