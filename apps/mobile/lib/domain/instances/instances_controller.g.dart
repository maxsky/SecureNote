// GENERATED CODE - DO NOT MODIFY BY HAND

part of 'instances_controller.dart';

// **************************************************************************
// RiverpodGenerator
// **************************************************************************

// GENERATED CODE - DO NOT MODIFY BY HAND
// ignore_for_file: type=lint, type=warning
/// 清单和实例目录所在的地方。main 里按 App 的私有目录覆盖，测试里用临时目录

@ProviderFor(instanceRegistry)
final instanceRegistryProvider = InstanceRegistryProvider._();

/// 清单和实例目录所在的地方。main 里按 App 的私有目录覆盖，测试里用临时目录

final class InstanceRegistryProvider extends $FunctionalProvider<InstanceRegistry, InstanceRegistry, InstanceRegistry>
    with $Provider<InstanceRegistry> {
  /// 清单和实例目录所在的地方。main 里按 App 的私有目录覆盖，测试里用临时目录
  InstanceRegistryProvider._()
    : super(
        from: null,
        argument: null,
        retry: null,
        name: r'instanceRegistryProvider',
        isAutoDispose: false,
        dependencies: null,
        $allTransitiveDependencies: null,
      );

  @override
  String debugGetCreateSourceHash() => _$instanceRegistryHash();

  @$internal
  @override
  $ProviderElement<InstanceRegistry> $createElement($ProviderPointer pointer) => $ProviderElement(pointer);

  @override
  InstanceRegistry create(Ref ref) {
    return instanceRegistry(ref);
  }

  /// {@macro riverpod.override_with_value}
  Override overrideWithValue(InstanceRegistry value) {
    return $ProviderOverride(origin: this, providerOverride: $SyncValueProvider<InstanceRegistry>(value));
  }
}

String _$instanceRegistryHash() => r'29c782a276394ba7c025c2a0d89ac1e9f264ca20';

/// 启动时（runApp 之前）读好的清单：首屏就知道去连接页还是首页，不闪一下

@ProviderFor(initialInstances)
final initialInstancesProvider = InitialInstancesProvider._();

/// 启动时（runApp 之前）读好的清单：首屏就知道去连接页还是首页，不闪一下

final class InitialInstancesProvider
    extends $FunctionalProvider<InstancesSnapshot, InstancesSnapshot, InstancesSnapshot>
    with $Provider<InstancesSnapshot> {
  /// 启动时（runApp 之前）读好的清单：首屏就知道去连接页还是首页，不闪一下
  InitialInstancesProvider._()
    : super(
        from: null,
        argument: null,
        retry: null,
        name: r'initialInstancesProvider',
        isAutoDispose: false,
        dependencies: null,
        $allTransitiveDependencies: null,
      );

  @override
  String debugGetCreateSourceHash() => _$initialInstancesHash();

  @$internal
  @override
  $ProviderElement<InstancesSnapshot> $createElement($ProviderPointer pointer) => $ProviderElement(pointer);

  @override
  InstancesSnapshot create(Ref ref) {
    return initialInstances(ref);
  }

  /// {@macro riverpod.override_with_value}
  Override overrideWithValue(InstancesSnapshot value) {
    return $ProviderOverride(origin: this, providerOverride: $SyncValueProvider<InstancesSnapshot>(value));
  }
}

String _$initialInstancesHash() => r'7762a4122e6cb2d46725f01236ffde75fc9c24c1';

/// 系统的安全存储。部件测试里换成内存里的

@ProviderFor(secretStore)
final secretStoreProvider = SecretStoreProvider._();

/// 系统的安全存储。部件测试里换成内存里的

final class SecretStoreProvider extends $FunctionalProvider<SecretStore, SecretStore, SecretStore>
    with $Provider<SecretStore> {
  /// 系统的安全存储。部件测试里换成内存里的
  SecretStoreProvider._()
    : super(
        from: null,
        argument: null,
        retry: null,
        name: r'secretStoreProvider',
        isAutoDispose: false,
        dependencies: null,
        $allTransitiveDependencies: null,
      );

  @override
  String debugGetCreateSourceHash() => _$secretStoreHash();

  @$internal
  @override
  $ProviderElement<SecretStore> $createElement($ProviderPointer pointer) => $ProviderElement(pointer);

  @override
  SecretStore create(Ref ref) {
    return secretStore(ref);
  }

  /// {@macro riverpod.override_with_value}
  Override overrideWithValue(SecretStore value) {
    return $ProviderOverride(origin: this, providerOverride: $SyncValueProvider<SecretStore>(value));
  }
}

String _$secretStoreHash() => r'343143ed255c1d183971a16e405d8a018b7156b2';

@ProviderFor(instanceSecrets)
final instanceSecretsProvider = InstanceSecretsProvider._();

final class InstanceSecretsProvider
    extends $FunctionalProvider<InstanceSecretsStore, InstanceSecretsStore, InstanceSecretsStore>
    with $Provider<InstanceSecretsStore> {
  InstanceSecretsProvider._()
    : super(
        from: null,
        argument: null,
        retry: null,
        name: r'instanceSecretsProvider',
        isAutoDispose: false,
        dependencies: null,
        $allTransitiveDependencies: null,
      );

  @override
  String debugGetCreateSourceHash() => _$instanceSecretsHash();

  @$internal
  @override
  $ProviderElement<InstanceSecretsStore> $createElement($ProviderPointer pointer) => $ProviderElement(pointer);

  @override
  InstanceSecretsStore create(Ref ref) {
    return instanceSecrets(ref);
  }

  /// {@macro riverpod.override_with_value}
  Override overrideWithValue(InstanceSecretsStore value) {
    return $ProviderOverride(origin: this, providerOverride: $SyncValueProvider<InstanceSecretsStore>(value));
  }
}

String _$instanceSecretsHash() => r'e2d98db986edf9c392c42c4f3cef492f5eafcc73';

/// App 内置的编辑器 schema 版本（编辑器离线包的清单），main 里读好覆盖

@ProviderFor(bundledEditorSchema)
final bundledEditorSchemaProvider = BundledEditorSchemaProvider._();

/// App 内置的编辑器 schema 版本（编辑器离线包的清单），main 里读好覆盖

final class BundledEditorSchemaProvider extends $FunctionalProvider<int, int, int> with $Provider<int> {
  /// App 内置的编辑器 schema 版本（编辑器离线包的清单），main 里读好覆盖
  BundledEditorSchemaProvider._()
    : super(
        from: null,
        argument: null,
        retry: null,
        name: r'bundledEditorSchemaProvider',
        isAutoDispose: false,
        dependencies: null,
        $allTransitiveDependencies: null,
      );

  @override
  String debugGetCreateSourceHash() => _$bundledEditorSchemaHash();

  @$internal
  @override
  $ProviderElement<int> $createElement($ProviderPointer pointer) => $ProviderElement(pointer);

  @override
  int create(Ref ref) {
    return bundledEditorSchema(ref);
  }

  /// {@macro riverpod.override_with_value}
  Override overrideWithValue(int value) {
    return $ProviderOverride(origin: this, providerOverride: $SyncValueProvider<int>(value));
  }
}

String _$bundledEditorSchemaHash() => r'2e98ad71bc340a97d142cf71108b5e961ce043b9';

@ProviderFor(deviceName)
final deviceNameProvider = DeviceNameProvider._();

final class DeviceNameProvider extends $FunctionalProvider<AsyncValue<String>, String, FutureOr<String>>
    with $FutureModifier<String>, $FutureProvider<String> {
  DeviceNameProvider._()
    : super(
        from: null,
        argument: null,
        retry: null,
        name: r'deviceNameProvider',
        isAutoDispose: false,
        dependencies: null,
        $allTransitiveDependencies: null,
      );

  @override
  String debugGetCreateSourceHash() => _$deviceNameHash();

  @$internal
  @override
  $FutureProviderElement<String> $createElement($ProviderPointer pointer) => $FutureProviderElement(pointer);

  @override
  FutureOr<String> create(Ref ref) {
    return deviceName(ref);
  }
}

String _$deviceNameHash() => r'205d6f0b5a0f8b8be850be39f0f098e21da3522a';

@ProviderFor(connectService)
final connectServiceProvider = ConnectServiceProvider._();

final class ConnectServiceProvider extends $FunctionalProvider<ConnectService, ConnectService, ConnectService>
    with $Provider<ConnectService> {
  ConnectServiceProvider._()
    : super(
        from: null,
        argument: null,
        retry: null,
        name: r'connectServiceProvider',
        isAutoDispose: false,
        dependencies: null,
        $allTransitiveDependencies: null,
      );

  @override
  String debugGetCreateSourceHash() => _$connectServiceHash();

  @$internal
  @override
  $ProviderElement<ConnectService> $createElement($ProviderPointer pointer) => $ProviderElement(pointer);

  @override
  ConnectService create(Ref ref) {
    return connectService(ref);
  }

  /// {@macro riverpod.override_with_value}
  Override overrideWithValue(ConnectService value) {
    return $ProviderOverride(origin: this, providerOverride: $SyncValueProvider<ConnectService>(value));
  }
}

String _$connectServiceHash() => r'465c66bd447ec5a0a04557afd53414a38a5c787c';

@ProviderFor(Instances)
final instancesProvider = InstancesProvider._();

final class InstancesProvider extends $NotifierProvider<Instances, InstancesSnapshot> {
  InstancesProvider._()
    : super(
        from: null,
        argument: null,
        retry: null,
        name: r'instancesProvider',
        isAutoDispose: false,
        dependencies: null,
        $allTransitiveDependencies: null,
      );

  @override
  String debugGetCreateSourceHash() => _$instancesHash();

  @$internal
  @override
  Instances create() => Instances();

  /// {@macro riverpod.override_with_value}
  Override overrideWithValue(InstancesSnapshot value) {
    return $ProviderOverride(origin: this, providerOverride: $SyncValueProvider<InstancesSnapshot>(value));
  }
}

String _$instancesHash() => r'390287b0970219badcaa5c2f13e8f4fa57f8b42c';

abstract class _$Instances extends $Notifier<InstancesSnapshot> {
  InstancesSnapshot build();
  @$mustCallSuper
  @override
  WhenComplete runBuild() {
    final ref = this.ref as $Ref<InstancesSnapshot, InstancesSnapshot>;
    final element =
        ref.element
            as $ClassProviderElement<
              AnyNotifier<InstancesSnapshot, InstancesSnapshot>,
              InstancesSnapshot,
              Object?,
              Object?
            >;
    return element.handleCreate(ref, build);
  }
}

/// 当前实例在服务器上的界面语言。没有当前实例、或者还不知道时为 null，界面跟系统

@ProviderFor(instanceLocale)
final instanceLocaleProvider = InstanceLocaleProvider._();

/// 当前实例在服务器上的界面语言。没有当前实例、或者还不知道时为 null，界面跟系统

final class InstanceLocaleProvider extends $FunctionalProvider<Locale?, Locale?, Locale?> with $Provider<Locale?> {
  /// 当前实例在服务器上的界面语言。没有当前实例、或者还不知道时为 null，界面跟系统
  InstanceLocaleProvider._()
    : super(
        from: null,
        argument: null,
        retry: null,
        name: r'instanceLocaleProvider',
        isAutoDispose: true,
        dependencies: null,
        $allTransitiveDependencies: null,
      );

  @override
  String debugGetCreateSourceHash() => _$instanceLocaleHash();

  @$internal
  @override
  $ProviderElement<Locale?> $createElement($ProviderPointer pointer) => $ProviderElement(pointer);

  @override
  Locale? create(Ref ref) {
    return instanceLocale(ref);
  }

  /// {@macro riverpod.override_with_value}
  Override overrideWithValue(Locale? value) {
    return $ProviderOverride(origin: this, providerOverride: $SyncValueProvider<Locale?>(value));
  }
}

String _$instanceLocaleHash() => r'49f879c39966dac2a027b82d3d6c575a51bd207c';
