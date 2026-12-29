// GENERATED CODE - DO NOT MODIFY BY HAND

part of 'root_check.dart';

// **************************************************************************
// RiverpodGenerator
// **************************************************************************

// GENERATED CODE - DO NOT MODIFY BY HAND
// ignore_for_file: type=lint, type=warning
/// 取信号（sn_device 插件）。部件测试里换成假的

@ProviderFor(rootSignalSource)
final rootSignalSourceProvider = RootSignalSourceProvider._();

/// 取信号（sn_device 插件）。部件测试里换成假的

final class RootSignalSourceProvider extends $FunctionalProvider<RootSignalSource, RootSignalSource, RootSignalSource>
    with $Provider<RootSignalSource> {
  /// 取信号（sn_device 插件）。部件测试里换成假的
  RootSignalSourceProvider._()
    : super(
        from: null,
        argument: null,
        retry: null,
        name: r'rootSignalSourceProvider',
        isAutoDispose: false,
        dependencies: null,
        $allTransitiveDependencies: null,
      );

  @override
  String debugGetCreateSourceHash() => _$rootSignalSourceHash();

  @$internal
  @override
  $ProviderElement<RootSignalSource> $createElement($ProviderPointer pointer) => $ProviderElement(pointer);

  @override
  RootSignalSource create(Ref ref) {
    return rootSignalSource(ref);
  }

  /// {@macro riverpod.override_with_value}
  Override overrideWithValue(RootSignalSource value) {
    return $ProviderOverride(origin: this, providerOverride: $SyncValueProvider<RootSignalSource>(value));
  }
}

String _$rootSignalSourceHash() => r'edebd08cc5756291c539a01a4daee84eedde1442';

/// 这次启动的检查结果；检查不了（没有插件、通道出错）时为 null

@ProviderFor(rootAssessment)
final rootAssessmentProvider = RootAssessmentProvider._();

/// 这次启动的检查结果；检查不了（没有插件、通道出错）时为 null

final class RootAssessmentProvider
    extends $FunctionalProvider<AsyncValue<RootAssessment?>, RootAssessment?, FutureOr<RootAssessment?>>
    with $FutureModifier<RootAssessment?>, $FutureProvider<RootAssessment?> {
  /// 这次启动的检查结果；检查不了（没有插件、通道出错）时为 null
  RootAssessmentProvider._()
    : super(
        from: null,
        argument: null,
        retry: null,
        name: r'rootAssessmentProvider',
        isAutoDispose: false,
        dependencies: null,
        $allTransitiveDependencies: null,
      );

  @override
  String debugGetCreateSourceHash() => _$rootAssessmentHash();

  @$internal
  @override
  $FutureProviderElement<RootAssessment?> $createElement($ProviderPointer pointer) => $FutureProviderElement(pointer);

  @override
  FutureOr<RootAssessment?> create(Ref ref) {
    return rootAssessment(ref);
  }
}

String _$rootAssessmentHash() => r'6a0ffe5b444b10e54188c1bb9271ea13f0328625';

/// 「检测到 root 时提醒」，默认开；提醒框上点「不再提醒」时关掉，设置里能重新打开。只在这台手机上

@ProviderFor(RootWarning)
final rootWarningProvider = RootWarningProvider._();

/// 「检测到 root 时提醒」，默认开；提醒框上点「不再提醒」时关掉，设置里能重新打开。只在这台手机上
final class RootWarningProvider extends $NotifierProvider<RootWarning, bool> {
  /// 「检测到 root 时提醒」，默认开；提醒框上点「不再提醒」时关掉，设置里能重新打开。只在这台手机上
  RootWarningProvider._()
    : super(
        from: null,
        argument: null,
        retry: null,
        name: r'rootWarningProvider',
        isAutoDispose: false,
        dependencies: null,
        $allTransitiveDependencies: null,
      );

  @override
  String debugGetCreateSourceHash() => _$rootWarningHash();

  @$internal
  @override
  RootWarning create() => RootWarning();

  /// {@macro riverpod.override_with_value}
  Override overrideWithValue(bool value) {
    return $ProviderOverride(origin: this, providerOverride: $SyncValueProvider<bool>(value));
  }
}

String _$rootWarningHash() => r'78f4ff5ddf453497f1f38ed7e2ace6e4657103a8';

/// 「检测到 root 时提醒」，默认开；提醒框上点「不再提醒」时关掉，设置里能重新打开。只在这台手机上

abstract class _$RootWarning extends $Notifier<bool> {
  bool build();
  @$mustCallSuper
  @override
  WhenComplete runBuild() {
    final ref = this.ref as $Ref<bool, bool>;
    final element = ref.element as $ClassProviderElement<AnyNotifier<bool, bool>, bool, Object?, Object?>;
    return element.handleCreate(ref, build);
  }
}
