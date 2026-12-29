// 编辑页的 WebView 什么时候建、能不能用（docs/15-mobile-client.md 第 5 节）。
// 登录后（进了主界面）就在后台建好，编辑和阅读共用；系统 WebView 被停用或低于 126 时不建，笔记页只显示纯文本。
// 界面语言写在编辑页的地址里，换了语言就重建。
// 私密笔记本上锁时（第 5.4、6.2 节，M11 阶段 6），显示过私密笔记的编辑页先清干净（空白页、缓存和网页存储、回环服务换口令），
// 再重新加载；清不干净就整个重建。
import 'dart:async';

import 'package:riverpod_annotation/riverpod_annotation.dart';
import 'package:sn_store/sn_store.dart';

import '../../core/editor/editor_runtime.dart';
import '../../core/editor_bundle.dart';
import '../../core/platform/webview_info.dart';
import '../attachments/attachments.dart';
import '../attachments/external_images.dart';
import '../sync/sync_controller.dart';
import '../vault/vault_session.dart';

part 'editor_providers.g.dart';

/// 离线包的清单。main 里读好；没有离线包（只在开发时）为 null
@Riverpod(keepAlive: true)
EditorManifest? editorManifest(Ref ref) => null;

/// 系统 WebView 的版本。读不到（被停用、没装）为 null
@Riverpod(keepAlive: true)
Future<WebViewInfo?> webViewInfo(Ref ref) async {
  try {
    return await readWebViewInfo();
  } catch (_) {
    return null;
  }
}

sealed class EditorState {
  const EditorState();
}

/// 还在建（或者还没开始）
final class EditorWarming extends EditorState {
  const EditorWarming();
}

/// 用不了：系统 WebView 被停用、低于 126，或者没有离线包、建的时候出错。[info] 是读到的 WebView 版本
final class EditorUnavailable extends EditorState {
  const EditorUnavailable(this.info);

  final WebViewInfo? info;
}

final class EditorReady extends EditorState {
  const EditorReady(this.runtime);

  final EditorRuntime runtime;
}

@Riverpod(keepAlive: true)
class EditorEngine extends _$EditorEngine {
  EditorRuntime? _runtime;
  String? _lang;
  String _theme = 'light';
  Future<void>? _creating;

  /// 上锁后正在清理、重新加载编辑页
  Future<void>? _scrubbing;

  @override
  EditorState build() {
    ref.onDispose(() {
      final runtime = _runtime;
      _runtime = null;
      if (runtime != null) unawaited(runtime.dispose());
    });
    ref.onDispose(ref.read(vaultLockHooksProvider).add(_scrubVault));
    return const EditorWarming();
  }

  /// 在后台建好编辑页（已经建好、语言也一样时什么都不做）。[lang] 是界面语言 zh-CN / en，[theme] 是 light / dark
  Future<void> warm({required String lang, required String theme}) async {
    _theme = theme;
    if (_scrubbing case final scrubbing?) await scrubbing;
    if (_creating case final creating?) {
      await creating;
      if (_lang == lang) return;
    }
    if (_lang == lang && state is! EditorWarming) return;
    _lang = lang;
    final creating = _create(lang, theme);
    _creating = creating;
    try {
      await creating;
    } finally {
      if (identical(_creating, creating)) _creating = null;
    }
  }

  Future<void> _create(String lang, String theme) async {
    final old = _runtime;
    _runtime = null;
    if (old != null) {
      state = const EditorWarming();
      await old.dispose();
    }
    final manifest = ref.read(editorManifestProvider);
    final info = await ref.read(webViewInfoProvider.future);
    if (manifest == null || info == null || !info.supported) {
      state = EditorUnavailable(info);
      return;
    }
    try {
      final runtime = await WebEditorRuntime.create(
        manifest: manifest,
        lang: lang,
        theme: theme,
        attachments: ref.read(attachmentResolverProvider),
        externalImages: ref.read(externalImageResolverProvider),
      );
      if (!ref.mounted) {
        await runtime.dispose();
        return;
      }
      _runtime = runtime;
      state = EditorReady(runtime);
    } catch (_) {
      state = EditorUnavailable(info);
    }
  }

  /// 私密笔记本上锁时（[VaultLockHooks]）：显示过私密笔记的编辑页换空白页、清缓存和网页存储、回环服务换口令（等这一步做完，
  /// 钥匙才清零），再重新加载编辑页（不用等）。期间笔记页看到的是「还在建」
  Future<void> _scrubVault() async {
    final runtime = _runtime;
    final lang = _lang;
    if (runtime == null || lang == null || !runtime.vaultShown || _scrubbing != null) return;
    state = const EditorWarming();
    final done = Completer<void>();
    _scrubbing = done.future;
    try {
      await runtime.scrub();
    } catch (_) {
      // 清不干净：整个换掉
      await _create(lang, _theme);
      _scrubbing = null;
      done.complete();
      return;
    }
    unawaited(() async {
      try {
        await runtime.reload();
        if (ref.mounted && identical(_runtime, runtime)) state = EditorReady(runtime);
      } catch (_) {
        if (ref.mounted && identical(_runtime, runtime)) await _create(lang, _theme);
      } finally {
        _scrubbing = null;
        done.complete();
      }
    }());
  }
}

/// 一篇笔记还没推上去的改动
@riverpod
Stream<List<PendingRow>> notePending(Ref ref, String id) async* {
  final db = await ref.watch(currentStoreProvider.future);
  if (db == null) {
    yield const [];
    return;
  }
  yield* db.watchPendingFor(id);
}

/// 同步状态（推送暂停到什么时候）
@riverpod
Stream<SyncStateRow?> syncStateRow(Ref ref) async* {
  final db = await ref.watch(currentStoreProvider.future);
  if (db == null) {
    yield null;
    return;
  }
  yield* db.watchSyncState();
}
