// GENERATED CODE - DO NOT MODIFY BY HAND

part of 'editor_providers.dart';

// **************************************************************************
// RiverpodGenerator
// **************************************************************************

// GENERATED CODE - DO NOT MODIFY BY HAND
// ignore_for_file: type=lint, type=warning
/// 离线包的清单。main 里读好；没有离线包（只在开发时）为 null

@ProviderFor(editorManifest)
final editorManifestProvider = EditorManifestProvider._();

/// 离线包的清单。main 里读好；没有离线包（只在开发时）为 null

final class EditorManifestProvider extends $FunctionalProvider<EditorManifest?, EditorManifest?, EditorManifest?>
    with $Provider<EditorManifest?> {
  /// 离线包的清单。main 里读好；没有离线包（只在开发时）为 null
  EditorManifestProvider._()
    : super(
        from: null,
        argument: null,
        retry: null,
        name: r'editorManifestProvider',
        isAutoDispose: false,
        dependencies: null,
        $allTransitiveDependencies: null,
      );

  @override
  String debugGetCreateSourceHash() => _$editorManifestHash();

  @$internal
  @override
  $ProviderElement<EditorManifest?> $createElement($ProviderPointer pointer) => $ProviderElement(pointer);

  @override
  EditorManifest? create(Ref ref) {
    return editorManifest(ref);
  }

  /// {@macro riverpod.override_with_value}
  Override overrideWithValue(EditorManifest? value) {
    return $ProviderOverride(origin: this, providerOverride: $SyncValueProvider<EditorManifest?>(value));
  }
}

String _$editorManifestHash() => r'bf71cab50d239919ccbffae08592d8fe98e6bac4';

/// 系统 WebView 的版本。读不到（被停用、没装）为 null

@ProviderFor(webViewInfo)
final webViewInfoProvider = WebViewInfoProvider._();

/// 系统 WebView 的版本。读不到（被停用、没装）为 null

final class WebViewInfoProvider
    extends $FunctionalProvider<AsyncValue<WebViewInfo?>, WebViewInfo?, FutureOr<WebViewInfo?>>
    with $FutureModifier<WebViewInfo?>, $FutureProvider<WebViewInfo?> {
  /// 系统 WebView 的版本。读不到（被停用、没装）为 null
  WebViewInfoProvider._()
    : super(
        from: null,
        argument: null,
        retry: null,
        name: r'webViewInfoProvider',
        isAutoDispose: false,
        dependencies: null,
        $allTransitiveDependencies: null,
      );

  @override
  String debugGetCreateSourceHash() => _$webViewInfoHash();

  @$internal
  @override
  $FutureProviderElement<WebViewInfo?> $createElement($ProviderPointer pointer) => $FutureProviderElement(pointer);

  @override
  FutureOr<WebViewInfo?> create(Ref ref) {
    return webViewInfo(ref);
  }
}

String _$webViewInfoHash() => r'9cb8f663cfb4a5cba8af634edb36dbd6251dad02';

@ProviderFor(EditorEngine)
final editorEngineProvider = EditorEngineProvider._();

final class EditorEngineProvider extends $NotifierProvider<EditorEngine, EditorState> {
  EditorEngineProvider._()
    : super(
        from: null,
        argument: null,
        retry: null,
        name: r'editorEngineProvider',
        isAutoDispose: false,
        dependencies: null,
        $allTransitiveDependencies: null,
      );

  @override
  String debugGetCreateSourceHash() => _$editorEngineHash();

  @$internal
  @override
  EditorEngine create() => EditorEngine();

  /// {@macro riverpod.override_with_value}
  Override overrideWithValue(EditorState value) {
    return $ProviderOverride(origin: this, providerOverride: $SyncValueProvider<EditorState>(value));
  }
}

String _$editorEngineHash() => r'34a97a37cad234708ca842a8c8a5d88f8638d1be';

abstract class _$EditorEngine extends $Notifier<EditorState> {
  EditorState build();
  @$mustCallSuper
  @override
  WhenComplete runBuild() {
    final ref = this.ref as $Ref<EditorState, EditorState>;
    final element =
        ref.element as $ClassProviderElement<AnyNotifier<EditorState, EditorState>, EditorState, Object?, Object?>;
    return element.handleCreate(ref, build);
  }
}

/// 一篇笔记还没推上去的改动

@ProviderFor(notePending)
final notePendingProvider = NotePendingFamily._();

/// 一篇笔记还没推上去的改动

final class NotePendingProvider
    extends $FunctionalProvider<AsyncValue<List<PendingRow>>, List<PendingRow>, Stream<List<PendingRow>>>
    with $FutureModifier<List<PendingRow>>, $StreamProvider<List<PendingRow>> {
  /// 一篇笔记还没推上去的改动
  NotePendingProvider._({required NotePendingFamily super.from, required String super.argument})
    : super(
        retry: null,
        name: r'notePendingProvider',
        isAutoDispose: true,
        dependencies: null,
        $allTransitiveDependencies: null,
      );

  @override
  String debugGetCreateSourceHash() => _$notePendingHash();

  @override
  String toString() {
    return r'notePendingProvider'
        ''
        '($argument)';
  }

  @$internal
  @override
  $StreamProviderElement<List<PendingRow>> $createElement($ProviderPointer pointer) => $StreamProviderElement(pointer);

  @override
  Stream<List<PendingRow>> create(Ref ref) {
    final argument = this.argument as String;
    return notePending(ref, argument);
  }

  @override
  bool operator ==(Object other) {
    return other is NotePendingProvider && other.argument == argument;
  }

  @override
  int get hashCode {
    return argument.hashCode;
  }
}

String _$notePendingHash() => r'f94e7874419b213c6e69fd1fbbf9ce443e75b5ab';

/// 一篇笔记还没推上去的改动

final class NotePendingFamily extends $Family with $FunctionalFamilyOverride<Stream<List<PendingRow>>, String> {
  NotePendingFamily._()
    : super(
        retry: null,
        name: r'notePendingProvider',
        dependencies: null,
        $allTransitiveDependencies: null,
        isAutoDispose: true,
      );

  /// 一篇笔记还没推上去的改动

  NotePendingProvider call(String id) => NotePendingProvider._(argument: id, from: this);

  @override
  String toString() => r'notePendingProvider';
}

/// 同步状态（推送暂停到什么时候）

@ProviderFor(syncStateRow)
final syncStateRowProvider = SyncStateRowProvider._();

/// 同步状态（推送暂停到什么时候）

final class SyncStateRowProvider
    extends $FunctionalProvider<AsyncValue<SyncStateRow?>, SyncStateRow?, Stream<SyncStateRow?>>
    with $FutureModifier<SyncStateRow?>, $StreamProvider<SyncStateRow?> {
  /// 同步状态（推送暂停到什么时候）
  SyncStateRowProvider._()
    : super(
        from: null,
        argument: null,
        retry: null,
        name: r'syncStateRowProvider',
        isAutoDispose: true,
        dependencies: null,
        $allTransitiveDependencies: null,
      );

  @override
  String debugGetCreateSourceHash() => _$syncStateRowHash();

  @$internal
  @override
  $StreamProviderElement<SyncStateRow?> $createElement($ProviderPointer pointer) => $StreamProviderElement(pointer);

  @override
  Stream<SyncStateRow?> create(Ref ref) {
    return syncStateRow(ref);
  }
}

String _$syncStateRowHash() => r'dbab1cd60cbfefbe0b9fd80455fe0914834667c4';
