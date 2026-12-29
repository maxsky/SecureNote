// GENERATED CODE - DO NOT MODIFY BY HAND

part of 'app_lock.dart';

// **************************************************************************
// RiverpodGenerator
// **************************************************************************

// GENERATED CODE - DO NOT MODIFY BY HAND
// ignore_for_file: type=lint, type=warning

@ProviderFor(AppLock)
final appLockProvider = AppLockProvider._();

final class AppLockProvider extends $NotifierProvider<AppLock, AppLockState> {
  AppLockProvider._()
    : super(
        from: null,
        argument: null,
        retry: null,
        name: r'appLockProvider',
        isAutoDispose: false,
        dependencies: null,
        $allTransitiveDependencies: null,
      );

  @override
  String debugGetCreateSourceHash() => _$appLockHash();

  @$internal
  @override
  AppLock create() => AppLock();

  /// {@macro riverpod.override_with_value}
  Override overrideWithValue(AppLockState value) {
    return $ProviderOverride(origin: this, providerOverride: $SyncValueProvider<AppLockState>(value));
  }
}

String _$appLockHash() => r'b778fc61e9dbad1349a100c23bf7aa1eaac6e3d3';

abstract class _$AppLock extends $Notifier<AppLockState> {
  AppLockState build();
  @$mustCallSuper
  @override
  WhenComplete runBuild() {
    final ref = this.ref as $Ref<AppLockState, AppLockState>;
    final element =
        ref.element as $ClassProviderElement<AnyNotifier<AppLockState, AppLockState>, AppLockState, Object?, Object?>;
    return element.handleCreate(ref, build);
  }
}
