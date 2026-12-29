// GENERATED CODE - DO NOT MODIFY BY HAND

part of 'instance_api.dart';

// **************************************************************************
// RiverpodGenerator
// **************************************************************************

// GENERATED CODE - DO NOT MODIFY BY HAND
// ignore_for_file: type=lint, type=warning
/// 调当前实例的接口。会话失效（401 unauthenticated）时和同步一样标记要重新登录，再把异常抛给调用的地方。
/// 密码不对（再次验证、解锁私密笔记本时的 401 invalid_credentials）不算会话失效

@ProviderFor(instanceApi)
final instanceApiProvider = InstanceApiProvider._();

/// 调当前实例的接口。会话失效（401 unauthenticated）时和同步一样标记要重新登录，再把异常抛给调用的地方。
/// 密码不对（再次验证、解锁私密笔记本时的 401 invalid_credentials）不算会话失效

final class InstanceApiProvider extends $FunctionalProvider<InstanceApiCall, InstanceApiCall, InstanceApiCall>
    with $Provider<InstanceApiCall> {
  /// 调当前实例的接口。会话失效（401 unauthenticated）时和同步一样标记要重新登录，再把异常抛给调用的地方。
  /// 密码不对（再次验证、解锁私密笔记本时的 401 invalid_credentials）不算会话失效
  InstanceApiProvider._()
    : super(
        from: null,
        argument: null,
        retry: null,
        name: r'instanceApiProvider',
        isAutoDispose: false,
        dependencies: null,
        $allTransitiveDependencies: null,
      );

  @override
  String debugGetCreateSourceHash() => _$instanceApiHash();

  @$internal
  @override
  $ProviderElement<InstanceApiCall> $createElement($ProviderPointer pointer) => $ProviderElement(pointer);

  @override
  InstanceApiCall create(Ref ref) {
    return instanceApi(ref);
  }

  /// {@macro riverpod.override_with_value}
  Override overrideWithValue(InstanceApiCall value) {
    return $ProviderOverride(origin: this, providerOverride: $SyncValueProvider<InstanceApiCall>(value));
  }
}

String _$instanceApiHash() => r'3163c575b8f61942c95870f14f9d535ef0c198e3';

@ProviderFor(instanceClient)
final instanceClientProvider = InstanceClientProvider._();

final class InstanceClientProvider
    extends $FunctionalProvider<InstanceClientOpener, InstanceClientOpener, InstanceClientOpener>
    with $Provider<InstanceClientOpener> {
  InstanceClientProvider._()
    : super(
        from: null,
        argument: null,
        retry: null,
        name: r'instanceClientProvider',
        isAutoDispose: false,
        dependencies: null,
        $allTransitiveDependencies: null,
      );

  @override
  String debugGetCreateSourceHash() => _$instanceClientHash();

  @$internal
  @override
  $ProviderElement<InstanceClientOpener> $createElement($ProviderPointer pointer) => $ProviderElement(pointer);

  @override
  InstanceClientOpener create(Ref ref) {
    return instanceClient(ref);
  }

  /// {@macro riverpod.override_with_value}
  Override overrideWithValue(InstanceClientOpener value) {
    return $ProviderOverride(origin: this, providerOverride: $SyncValueProvider<InstanceClientOpener>(value));
  }
}

String _$instanceClientHash() => r'6e808f8cc98f65d10d26aee3685ce9ff807838ce';
