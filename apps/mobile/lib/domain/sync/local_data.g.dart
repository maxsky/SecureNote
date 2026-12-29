// GENERATED CODE - DO NOT MODIFY BY HAND

part of 'local_data.dart';

// **************************************************************************
// RiverpodGenerator
// **************************************************************************

// GENERATED CODE - DO NOT MODIFY BY HAND
// ignore_for_file: type=lint, type=warning
/// Keystore 里包住库密钥的那把密钥、手机锁没锁（sn_device 插件）。部件测试里换成假的

@ProviderFor(deviceKeystore)
final deviceKeystoreProvider = DeviceKeystoreProvider._();

/// Keystore 里包住库密钥的那把密钥、手机锁没锁（sn_device 插件）。部件测试里换成假的

final class DeviceKeystoreProvider extends $FunctionalProvider<DeviceKeystore, DeviceKeystore, DeviceKeystore>
    with $Provider<DeviceKeystore> {
  /// Keystore 里包住库密钥的那把密钥、手机锁没锁（sn_device 插件）。部件测试里换成假的
  DeviceKeystoreProvider._()
    : super(
        from: null,
        argument: null,
        retry: null,
        name: r'deviceKeystoreProvider',
        isAutoDispose: false,
        dependencies: null,
        $allTransitiveDependencies: null,
      );

  @override
  String debugGetCreateSourceHash() => _$deviceKeystoreHash();

  @$internal
  @override
  $ProviderElement<DeviceKeystore> $createElement($ProviderPointer pointer) => $ProviderElement(pointer);

  @override
  DeviceKeystore create(Ref ref) {
    return deviceKeystore(ref);
  }

  /// {@macro riverpod.override_with_value}
  Override overrideWithValue(DeviceKeystore value) {
    return $ProviderOverride(origin: this, providerOverride: $SyncValueProvider<DeviceKeystore>(value));
  }
}

String _$deviceKeystoreHash() => r'0350fb2ff8d6d3464adf7d1b86234401ddf0227e';

@ProviderFor(storeKeys)
final storeKeysProvider = StoreKeysProvider._();

final class StoreKeysProvider extends $FunctionalProvider<StoreKeys, StoreKeys, StoreKeys> with $Provider<StoreKeys> {
  StoreKeysProvider._()
    : super(
        from: null,
        argument: null,
        retry: null,
        name: r'storeKeysProvider',
        isAutoDispose: false,
        dependencies: null,
        $allTransitiveDependencies: null,
      );

  @override
  String debugGetCreateSourceHash() => _$storeKeysHash();

  @$internal
  @override
  $ProviderElement<StoreKeys> $createElement($ProviderPointer pointer) => $ProviderElement(pointer);

  @override
  StoreKeys create(Ref ref) {
    return storeKeys(ref);
  }

  /// {@macro riverpod.override_with_value}
  Override overrideWithValue(StoreKeys value) {
    return $ProviderOverride(origin: this, providerOverride: $SyncValueProvider<StoreKeys>(value));
  }
}

String _$storeKeysHash() => r'f1efe649f9df6256bbed7f53715bf454d33402bf';

@ProviderFor(LocalDataGuard)
final localDataGuardProvider = LocalDataGuardProvider._();

final class LocalDataGuardProvider extends $NotifierProvider<LocalDataGuard, LocalDataView> {
  LocalDataGuardProvider._()
    : super(
        from: null,
        argument: null,
        retry: null,
        name: r'localDataGuardProvider',
        isAutoDispose: false,
        dependencies: null,
        $allTransitiveDependencies: null,
      );

  @override
  String debugGetCreateSourceHash() => _$localDataGuardHash();

  @$internal
  @override
  LocalDataGuard create() => LocalDataGuard();

  /// {@macro riverpod.override_with_value}
  Override overrideWithValue(LocalDataView value) {
    return $ProviderOverride(origin: this, providerOverride: $SyncValueProvider<LocalDataView>(value));
  }
}

String _$localDataGuardHash() => r'f5a3558ab3948a4cfe62ecfc1ff6e0354c811f3c';

abstract class _$LocalDataGuard extends $Notifier<LocalDataView> {
  LocalDataView build();
  @$mustCallSuper
  @override
  WhenComplete runBuild() {
    final ref = this.ref as $Ref<LocalDataView, LocalDataView>;
    final element =
        ref.element
            as $ClassProviderElement<AnyNotifier<LocalDataView, LocalDataView>, LocalDataView, Object?, Object?>;
    return element.handleCreate(ref, build);
  }
}
