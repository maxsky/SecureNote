// GENERATED CODE - DO NOT MODIFY BY HAND

part of 'received_share.dart';

// **************************************************************************
// RiverpodGenerator
// **************************************************************************

// GENERATED CODE - DO NOT MODIFY BY HAND
// ignore_for_file: type=lint, type=warning
/// 收到、还没处理的分享。新的换掉旧的（旧的那次平台那一侧不再留着）

@ProviderFor(IncomingShares)
final incomingSharesProvider = IncomingSharesProvider._();

/// 收到、还没处理的分享。新的换掉旧的（旧的那次平台那一侧不再留着）
final class IncomingSharesProvider extends $NotifierProvider<IncomingShares, IncomingShare?> {
  /// 收到、还没处理的分享。新的换掉旧的（旧的那次平台那一侧不再留着）
  IncomingSharesProvider._()
    : super(
        from: null,
        argument: null,
        retry: null,
        name: r'incomingSharesProvider',
        isAutoDispose: false,
        dependencies: null,
        $allTransitiveDependencies: null,
      );

  @override
  String debugGetCreateSourceHash() => _$incomingSharesHash();

  @$internal
  @override
  IncomingShares create() => IncomingShares();

  /// {@macro riverpod.override_with_value}
  Override overrideWithValue(IncomingShare? value) {
    return $ProviderOverride(origin: this, providerOverride: $SyncValueProvider<IncomingShare?>(value));
  }
}

String _$incomingSharesHash() => r'a32cfa8f9b25c89d9bf0734450571d4acbbf3ff2';

/// 收到、还没处理的分享。新的换掉旧的（旧的那次平台那一侧不再留着）

abstract class _$IncomingShares extends $Notifier<IncomingShare?> {
  IncomingShare? build();
  @$mustCallSuper
  @override
  WhenComplete runBuild() {
    final ref = this.ref as $Ref<IncomingShare?, IncomingShare?>;
    final element =
        ref.element
            as $ClassProviderElement<AnyNotifier<IncomingShare?, IncomingShare?>, IncomingShare?, Object?, Object?>;
    return element.handleCreate(ref, build);
  }
}

/// 当前实例的附件限额（页面上提前检查用）。没有当前实例时为 null

@ProviderFor(shareLimits)
final shareLimitsProvider = ShareLimitsProvider._();

/// 当前实例的附件限额（页面上提前检查用）。没有当前实例时为 null

final class ShareLimitsProvider
    extends $FunctionalProvider<AsyncValue<SyncStateRow?>, SyncStateRow?, FutureOr<SyncStateRow?>>
    with $FutureModifier<SyncStateRow?>, $FutureProvider<SyncStateRow?> {
  /// 当前实例的附件限额（页面上提前检查用）。没有当前实例时为 null
  ShareLimitsProvider._()
    : super(
        from: null,
        argument: null,
        retry: null,
        name: r'shareLimitsProvider',
        isAutoDispose: true,
        dependencies: null,
        $allTransitiveDependencies: null,
      );

  @override
  String debugGetCreateSourceHash() => _$shareLimitsHash();

  @$internal
  @override
  $FutureProviderElement<SyncStateRow?> $createElement($ProviderPointer pointer) => $FutureProviderElement(pointer);

  @override
  FutureOr<SyncStateRow?> create(Ref ref) {
    return shareLimits(ref);
  }
}

String _$shareLimitsHash() => r'd419402fff6f11c5f341ad52d84d44fb2fef7ce1';

@ProviderFor(sharedNoteSaver)
final sharedNoteSaverProvider = SharedNoteSaverProvider._();

final class SharedNoteSaverProvider extends $FunctionalProvider<SharedNoteSaver, SharedNoteSaver, SharedNoteSaver>
    with $Provider<SharedNoteSaver> {
  SharedNoteSaverProvider._()
    : super(
        from: null,
        argument: null,
        retry: null,
        name: r'sharedNoteSaverProvider',
        isAutoDispose: false,
        dependencies: null,
        $allTransitiveDependencies: null,
      );

  @override
  String debugGetCreateSourceHash() => _$sharedNoteSaverHash();

  @$internal
  @override
  $ProviderElement<SharedNoteSaver> $createElement($ProviderPointer pointer) => $ProviderElement(pointer);

  @override
  SharedNoteSaver create(Ref ref) {
    return sharedNoteSaver(ref);
  }

  /// {@macro riverpod.override_with_value}
  Override overrideWithValue(SharedNoteSaver value) {
    return $ProviderOverride(origin: this, providerOverride: $SyncValueProvider<SharedNoteSaver>(value));
  }
}

String _$sharedNoteSaverHash() => r'd492adc956ae5ecb3fd91e11c355c400922450df';
