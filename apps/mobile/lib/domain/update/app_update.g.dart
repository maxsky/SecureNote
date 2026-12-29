// GENERATED CODE - DO NOT MODIFY BY HAND

part of 'app_update.dart';

// **************************************************************************
// RiverpodGenerator
// **************************************************************************

// GENERATED CODE - DO NOT MODIFY BY HAND
// ignore_for_file: type=lint, type=warning
/// 装着的版本。测试里换成别的

@ProviderFor(installedVersion)
final installedVersionProvider = InstalledVersionProvider._();

/// 装着的版本。测试里换成别的

final class InstalledVersionProvider extends $FunctionalProvider<String, String, String> with $Provider<String> {
  /// 装着的版本。测试里换成别的
  InstalledVersionProvider._()
    : super(
        from: null,
        argument: null,
        retry: null,
        name: r'installedVersionProvider',
        isAutoDispose: false,
        dependencies: null,
        $allTransitiveDependencies: null,
      );

  @override
  String debugGetCreateSourceHash() => _$installedVersionHash();

  @$internal
  @override
  $ProviderElement<String> $createElement($ProviderPointer pointer) => $ProviderElement(pointer);

  @override
  String create(Ref ref) {
    return installedVersion(ref);
  }

  /// {@macro riverpod.override_with_value}
  Override overrideWithValue(String value) {
    return $ProviderOverride(origin: this, providerOverride: $SyncValueProvider<String>(value));
  }
}

String _$installedVersionHash() => r'4c14f3285608440174f1ba0680de799f0d9a8f29';

/// 多久自动检查一次（天），0 是关闭。只在这台手机上

@ProviderFor(UpdateCheckDays)
final updateCheckDaysProvider = UpdateCheckDaysProvider._();

/// 多久自动检查一次（天），0 是关闭。只在这台手机上
final class UpdateCheckDaysProvider extends $NotifierProvider<UpdateCheckDays, int> {
  /// 多久自动检查一次（天），0 是关闭。只在这台手机上
  UpdateCheckDaysProvider._()
    : super(
        from: null,
        argument: null,
        retry: null,
        name: r'updateCheckDaysProvider',
        isAutoDispose: false,
        dependencies: null,
        $allTransitiveDependencies: null,
      );

  @override
  String debugGetCreateSourceHash() => _$updateCheckDaysHash();

  @$internal
  @override
  UpdateCheckDays create() => UpdateCheckDays();

  /// {@macro riverpod.override_with_value}
  Override overrideWithValue(int value) {
    return $ProviderOverride(origin: this, providerOverride: $SyncValueProvider<int>(value));
  }
}

String _$updateCheckDaysHash() => r'10e47485f71c9a2763689acf8049dfa8258b3de7';

/// 多久自动检查一次（天），0 是关闭。只在这台手机上

abstract class _$UpdateCheckDays extends $Notifier<int> {
  int build();
  @$mustCallSuper
  @override
  WhenComplete runBuild() {
    final ref = this.ref as $Ref<int, int>;
    final element = ref.element as $ClassProviderElement<AnyNotifier<int, int>, int, Object?, Object?>;
    return element.handleCreate(ref, build);
  }
}

/// 检查更新。状态是「正在查」

@ProviderFor(UpdateChecker)
final updateCheckerProvider = UpdateCheckerProvider._();

/// 检查更新。状态是「正在查」
final class UpdateCheckerProvider extends $NotifierProvider<UpdateChecker, bool> {
  /// 检查更新。状态是「正在查」
  UpdateCheckerProvider._()
    : super(
        from: null,
        argument: null,
        retry: null,
        name: r'updateCheckerProvider',
        isAutoDispose: false,
        dependencies: null,
        $allTransitiveDependencies: null,
      );

  @override
  String debugGetCreateSourceHash() => _$updateCheckerHash();

  @$internal
  @override
  UpdateChecker create() => UpdateChecker();

  /// {@macro riverpod.override_with_value}
  Override overrideWithValue(bool value) {
    return $ProviderOverride(origin: this, providerOverride: $SyncValueProvider<bool>(value));
  }
}

String _$updateCheckerHash() => r'5cd85887dc09c9f97a3561fbea831fe354f9574b';

/// 检查更新。状态是「正在查」

abstract class _$UpdateChecker extends $Notifier<bool> {
  bool build();
  @$mustCallSuper
  @override
  WhenComplete runBuild() {
    final ref = this.ref as $Ref<bool, bool>;
    final element = ref.element as $ClassProviderElement<AnyNotifier<bool, bool>, bool, Object?, Object?>;
    return element.handleCreate(ref, build);
  }
}

/// 下载到哪了

@ProviderFor(UpdateDownload)
final updateDownloadProvider = UpdateDownloadProvider._();

/// 下载到哪了
final class UpdateDownloadProvider extends $NotifierProvider<UpdateDownload, UpdateProgress> {
  /// 下载到哪了
  UpdateDownloadProvider._()
    : super(
        from: null,
        argument: null,
        retry: null,
        name: r'updateDownloadProvider',
        isAutoDispose: false,
        dependencies: null,
        $allTransitiveDependencies: null,
      );

  @override
  String debugGetCreateSourceHash() => _$updateDownloadHash();

  @$internal
  @override
  UpdateDownload create() => UpdateDownload();

  /// {@macro riverpod.override_with_value}
  Override overrideWithValue(UpdateProgress value) {
    return $ProviderOverride(origin: this, providerOverride: $SyncValueProvider<UpdateProgress>(value));
  }
}

String _$updateDownloadHash() => r'29e0c90d316e2c1910c41173e0f11aab5410a74b';

/// 下载到哪了

abstract class _$UpdateDownload extends $Notifier<UpdateProgress> {
  UpdateProgress build();
  @$mustCallSuper
  @override
  WhenComplete runBuild() {
    final ref = this.ref as $Ref<UpdateProgress, UpdateProgress>;
    final element =
        ref.element
            as $ClassProviderElement<AnyNotifier<UpdateProgress, UpdateProgress>, UpdateProgress, Object?, Object?>;
    return element.handleCreate(ref, build);
  }
}
