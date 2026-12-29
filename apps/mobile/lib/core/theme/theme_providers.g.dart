// GENERATED CODE - DO NOT MODIFY BY HAND

part of 'theme_providers.dart';

// **************************************************************************
// RiverpodGenerator
// **************************************************************************

// GENERATED CODE - DO NOT MODIFY BY HAND
// ignore_for_file: type=lint, type=warning
/// 启动时（runApp 之前）读好的系统取色，在 main 里覆盖：启动时不先闪一下默认色。

@ProviderFor(initialAccent)
final initialAccentProvider = InitialAccentProvider._();

/// 启动时（runApp 之前）读好的系统取色，在 main 里覆盖：启动时不先闪一下默认色。

final class InitialAccentProvider extends $FunctionalProvider<AccentColors?, AccentColors?, AccentColors?>
    with $Provider<AccentColors?> {
  /// 启动时（runApp 之前）读好的系统取色，在 main 里覆盖：启动时不先闪一下默认色。
  InitialAccentProvider._()
    : super(
        from: null,
        argument: null,
        retry: null,
        name: r'initialAccentProvider',
        isAutoDispose: false,
        dependencies: null,
        $allTransitiveDependencies: null,
      );

  @override
  String debugGetCreateSourceHash() => _$initialAccentHash();

  @$internal
  @override
  $ProviderElement<AccentColors?> $createElement($ProviderPointer pointer) => $ProviderElement(pointer);

  @override
  AccentColors? create(Ref ref) {
    return initialAccent(ref);
  }

  /// {@macro riverpod.override_with_value}
  Override overrideWithValue(AccentColors? value) {
    return $ProviderOverride(origin: this, providerOverride: $SyncValueProvider<AccentColors?>(value));
  }
}

String _$initialAccentHash() => r'c6a2cc45653bb60ecd5919bab34027181d2ebaa6';

/// 当前的系统取色。改了壁纸配色之后系统会重建 Activity，Dart 这边回到前台时重读（[refresh]）。

@ProviderFor(SystemAccent)
final systemAccentProvider = SystemAccentProvider._();

/// 当前的系统取色。改了壁纸配色之后系统会重建 Activity，Dart 这边回到前台时重读（[refresh]）。
final class SystemAccentProvider extends $NotifierProvider<SystemAccent, AccentColors?> {
  /// 当前的系统取色。改了壁纸配色之后系统会重建 Activity，Dart 这边回到前台时重读（[refresh]）。
  SystemAccentProvider._()
    : super(
        from: null,
        argument: null,
        retry: null,
        name: r'systemAccentProvider',
        isAutoDispose: false,
        dependencies: null,
        $allTransitiveDependencies: null,
      );

  @override
  String debugGetCreateSourceHash() => _$systemAccentHash();

  @$internal
  @override
  SystemAccent create() => SystemAccent();

  /// {@macro riverpod.override_with_value}
  Override overrideWithValue(AccentColors? value) {
    return $ProviderOverride(origin: this, providerOverride: $SyncValueProvider<AccentColors?>(value));
  }
}

String _$systemAccentHash() => r'9294fa50974c1aca041c6378037eba4056fc517e';

/// 当前的系统取色。改了壁纸配色之后系统会重建 Activity，Dart 这边回到前台时重读（[refresh]）。

abstract class _$SystemAccent extends $Notifier<AccentColors?> {
  AccentColors? build();
  @$mustCallSuper
  @override
  WhenComplete runBuild() {
    final ref = this.ref as $Ref<AccentColors?, AccentColors?>;
    final element =
        ref.element
            as $ClassProviderElement<AnyNotifier<AccentColors?, AccentColors?>, AccentColors?, Object?, Object?>;
    return element.handleCreate(ref, build);
  }
}

/// App 本机设置的存放处。main 里按 App 的私有目录覆盖；部件测试里为 null，只改内存

@ProviderFor(appSettingsStore)
final appSettingsStoreProvider = AppSettingsStoreProvider._();

/// App 本机设置的存放处。main 里按 App 的私有目录覆盖；部件测试里为 null，只改内存

final class AppSettingsStoreProvider
    extends $FunctionalProvider<AppSettingsStore?, AppSettingsStore?, AppSettingsStore?>
    with $Provider<AppSettingsStore?> {
  /// App 本机设置的存放处。main 里按 App 的私有目录覆盖；部件测试里为 null，只改内存
  AppSettingsStoreProvider._()
    : super(
        from: null,
        argument: null,
        retry: null,
        name: r'appSettingsStoreProvider',
        isAutoDispose: false,
        dependencies: null,
        $allTransitiveDependencies: null,
      );

  @override
  String debugGetCreateSourceHash() => _$appSettingsStoreHash();

  @$internal
  @override
  $ProviderElement<AppSettingsStore?> $createElement($ProviderPointer pointer) => $ProviderElement(pointer);

  @override
  AppSettingsStore? create(Ref ref) {
    return appSettingsStore(ref);
  }

  /// {@macro riverpod.override_with_value}
  Override overrideWithValue(AppSettingsStore? value) {
    return $ProviderOverride(origin: this, providerOverride: $SyncValueProvider<AppSettingsStore?>(value));
  }
}

String _$appSettingsStoreHash() => r'956a1d907736358b2362fb28157c9d7abc1adbff';

/// 启动时（runApp 之前）读好的本机设置

@ProviderFor(initialAppSettings)
final initialAppSettingsProvider = InitialAppSettingsProvider._();

/// 启动时（runApp 之前）读好的本机设置

final class InitialAppSettingsProvider extends $FunctionalProvider<AppSettings, AppSettings, AppSettings>
    with $Provider<AppSettings> {
  /// 启动时（runApp 之前）读好的本机设置
  InitialAppSettingsProvider._()
    : super(
        from: null,
        argument: null,
        retry: null,
        name: r'initialAppSettingsProvider',
        isAutoDispose: false,
        dependencies: null,
        $allTransitiveDependencies: null,
      );

  @override
  String debugGetCreateSourceHash() => _$initialAppSettingsHash();

  @$internal
  @override
  $ProviderElement<AppSettings> $createElement($ProviderPointer pointer) => $ProviderElement(pointer);

  @override
  AppSettings create(Ref ref) {
    return initialAppSettings(ref);
  }

  /// {@macro riverpod.override_with_value}
  Override overrideWithValue(AppSettings value) {
    return $ProviderOverride(origin: this, providerOverride: $SyncValueProvider<AppSettings>(value));
  }
}

String _$initialAppSettingsHash() => r'752ffa723905a5678aff3a7183138f45ef5077e5';

/// 「跟随手机配色」，默认关。改了马上存进本机设置

@ProviderFor(FollowSystemAccent)
final followSystemAccentProvider = FollowSystemAccentProvider._();

/// 「跟随手机配色」，默认关。改了马上存进本机设置
final class FollowSystemAccentProvider extends $NotifierProvider<FollowSystemAccent, bool> {
  /// 「跟随手机配色」，默认关。改了马上存进本机设置
  FollowSystemAccentProvider._()
    : super(
        from: null,
        argument: null,
        retry: null,
        name: r'followSystemAccentProvider',
        isAutoDispose: false,
        dependencies: null,
        $allTransitiveDependencies: null,
      );

  @override
  String debugGetCreateSourceHash() => _$followSystemAccentHash();

  @$internal
  @override
  FollowSystemAccent create() => FollowSystemAccent();

  /// {@macro riverpod.override_with_value}
  Override overrideWithValue(bool value) {
    return $ProviderOverride(origin: this, providerOverride: $SyncValueProvider<bool>(value));
  }
}

String _$followSystemAccentHash() => r'67c0f807b1cf4d1863f289704f047951e7de0742';

/// 「跟随手机配色」，默认关。改了马上存进本机设置

abstract class _$FollowSystemAccent extends $Notifier<bool> {
  bool build();
  @$mustCallSuper
  @override
  WhenComplete runBuild() {
    final ref = this.ref as $Ref<bool, bool>;
    final element = ref.element as $ClassProviderElement<AnyNotifier<bool, bool>, bool, Object?, Object?>;
    return element.handleCreate(ref, build);
  }
}

/// 每篇 Markdown 笔记上次编辑时用的视图（source / preview），没记过的是源码（和移动 Web 一样）

@ProviderFor(MarkdownViews)
final markdownViewsProvider = MarkdownViewsProvider._();

/// 每篇 Markdown 笔记上次编辑时用的视图（source / preview），没记过的是源码（和移动 Web 一样）
final class MarkdownViewsProvider extends $NotifierProvider<MarkdownViews, Map<String, String>> {
  /// 每篇 Markdown 笔记上次编辑时用的视图（source / preview），没记过的是源码（和移动 Web 一样）
  MarkdownViewsProvider._()
    : super(
        from: null,
        argument: null,
        retry: null,
        name: r'markdownViewsProvider',
        isAutoDispose: false,
        dependencies: null,
        $allTransitiveDependencies: null,
      );

  @override
  String debugGetCreateSourceHash() => _$markdownViewsHash();

  @$internal
  @override
  MarkdownViews create() => MarkdownViews();

  /// {@macro riverpod.override_with_value}
  Override overrideWithValue(Map<String, String> value) {
    return $ProviderOverride(origin: this, providerOverride: $SyncValueProvider<Map<String, String>>(value));
  }
}

String _$markdownViewsHash() => r'f7263c5334693a9f4f9c43f3695a66b681693100';

/// 每篇 Markdown 笔记上次编辑时用的视图（source / preview），没记过的是源码（和移动 Web 一样）

abstract class _$MarkdownViews extends $Notifier<Map<String, String>> {
  Map<String, String> build();
  @$mustCallSuper
  @override
  WhenComplete runBuild() {
    final ref = this.ref as $Ref<Map<String, String>, Map<String, String>>;
    final element =
        ref.element
            as $ClassProviderElement<
              AnyNotifier<Map<String, String>, Map<String, String>>,
              Map<String, String>,
              Object?,
              Object?
            >;
    return element.handleCreate(ref, build);
  }
}

@ProviderFor(primary)
final primaryProvider = PrimaryProvider._();

final class PrimaryProvider extends $FunctionalProvider<Color, Color, Color> with $Provider<Color> {
  PrimaryProvider._()
    : super(
        from: null,
        argument: null,
        retry: null,
        name: r'primaryProvider',
        isAutoDispose: true,
        dependencies: null,
        $allTransitiveDependencies: null,
      );

  @override
  String debugGetCreateSourceHash() => _$primaryHash();

  @$internal
  @override
  $ProviderElement<Color> $createElement($ProviderPointer pointer) => $ProviderElement(pointer);

  @override
  Color create(Ref ref) {
    return primary(ref);
  }

  /// {@macro riverpod.override_with_value}
  Override overrideWithValue(Color value) {
    return $ProviderOverride(origin: this, providerOverride: $SyncValueProvider<Color>(value));
  }
}

String _$primaryHash() => r'242c8baf246854224570b301e52ba826e2104150';
