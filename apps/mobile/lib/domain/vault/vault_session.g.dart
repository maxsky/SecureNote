// GENERATED CODE - DO NOT MODIFY BY HAND

part of 'vault_session.dart';

// **************************************************************************
// RiverpodGenerator
// **************************************************************************

// GENERATED CODE - DO NOT MODIFY BY HAND
// ignore_for_file: type=lint, type=warning
/// libsodium。第一次用时加载

@ProviderFor(snCrypto)
final snCryptoProvider = SnCryptoProvider._();

/// libsodium。第一次用时加载

final class SnCryptoProvider extends $FunctionalProvider<AsyncValue<sc.SnCrypto>, sc.SnCrypto, FutureOr<sc.SnCrypto>>
    with $FutureModifier<sc.SnCrypto>, $FutureProvider<sc.SnCrypto> {
  /// libsodium。第一次用时加载
  SnCryptoProvider._()
    : super(
        from: null,
        argument: null,
        retry: null,
        name: r'snCryptoProvider',
        isAutoDispose: false,
        dependencies: null,
        $allTransitiveDependencies: null,
      );

  @override
  String debugGetCreateSourceHash() => _$snCryptoHash();

  @$internal
  @override
  $FutureProviderElement<sc.SnCrypto> $createElement($ProviderPointer pointer) => $FutureProviderElement(pointer);

  @override
  FutureOr<sc.SnCrypto> create(Ref ref) {
    return snCrypto(ref);
  }
}

String _$snCryptoHash() => r'ffeeeef3d8f086b2e4d6f99b7398f81eb6d1453f';

@ProviderFor(vaultLockHooks)
final vaultLockHooksProvider = VaultLockHooksProvider._();

final class VaultLockHooksProvider extends $FunctionalProvider<VaultLockHooks, VaultLockHooks, VaultLockHooks>
    with $Provider<VaultLockHooks> {
  VaultLockHooksProvider._()
    : super(
        from: null,
        argument: null,
        retry: null,
        name: r'vaultLockHooksProvider',
        isAutoDispose: false,
        dependencies: null,
        $allTransitiveDependencies: null,
      );

  @override
  String debugGetCreateSourceHash() => _$vaultLockHooksHash();

  @$internal
  @override
  $ProviderElement<VaultLockHooks> $createElement($ProviderPointer pointer) => $ProviderElement(pointer);

  @override
  VaultLockHooks create(Ref ref) {
    return vaultLockHooks(ref);
  }

  /// {@macro riverpod.override_with_value}
  Override overrideWithValue(VaultLockHooks value) {
    return $ProviderOverride(origin: this, providerOverride: $SyncValueProvider<VaultLockHooks>(value));
  }
}

String _$vaultLockHooksHash() => r'901f85091b03fea298206b4a949179f3cfde0058';

/// 二级密码的派生（Argon2id，在另一个 isolate 里）。部件测试里换成快的

@ProviderFor(vaultPasswordDeriver)
final vaultPasswordDeriverProvider = VaultPasswordDeriverProvider._();

/// 二级密码的派生（Argon2id，在另一个 isolate 里）。部件测试里换成快的

final class VaultPasswordDeriverProvider
    extends $FunctionalProvider<VaultPasswordDeriver, VaultPasswordDeriver, VaultPasswordDeriver>
    with $Provider<VaultPasswordDeriver> {
  /// 二级密码的派生（Argon2id，在另一个 isolate 里）。部件测试里换成快的
  VaultPasswordDeriverProvider._()
    : super(
        from: null,
        argument: null,
        retry: null,
        name: r'vaultPasswordDeriverProvider',
        isAutoDispose: false,
        dependencies: null,
        $allTransitiveDependencies: null,
      );

  @override
  String debugGetCreateSourceHash() => _$vaultPasswordDeriverHash();

  @$internal
  @override
  $ProviderElement<VaultPasswordDeriver> $createElement($ProviderPointer pointer) => $ProviderElement(pointer);

  @override
  VaultPasswordDeriver create(Ref ref) {
    return vaultPasswordDeriver(ref);
  }

  /// {@macro riverpod.override_with_value}
  Override overrideWithValue(VaultPasswordDeriver value) {
    return $ProviderOverride(origin: this, providerOverride: $SyncValueProvider<VaultPasswordDeriver>(value));
  }
}

String _$vaultPasswordDeriverHash() => r'693b19125291b917ddf7a74698923b10e76ed083';

/// 离开 App 多久（秒）私密笔记本就上锁：立即、1、5、15 分钟，默认 1 分钟。设置 · 私密笔记本里改，存在这台手机上

@ProviderFor(VaultLockAfter)
final vaultLockAfterProvider = VaultLockAfterProvider._();

/// 离开 App 多久（秒）私密笔记本就上锁：立即、1、5、15 分钟，默认 1 分钟。设置 · 私密笔记本里改，存在这台手机上
final class VaultLockAfterProvider extends $NotifierProvider<VaultLockAfter, int> {
  /// 离开 App 多久（秒）私密笔记本就上锁：立即、1、5、15 分钟，默认 1 分钟。设置 · 私密笔记本里改，存在这台手机上
  VaultLockAfterProvider._()
    : super(
        from: null,
        argument: null,
        retry: null,
        name: r'vaultLockAfterProvider',
        isAutoDispose: false,
        dependencies: null,
        $allTransitiveDependencies: null,
      );

  @override
  String debugGetCreateSourceHash() => _$vaultLockAfterHash();

  @$internal
  @override
  VaultLockAfter create() => VaultLockAfter();

  /// {@macro riverpod.override_with_value}
  Override overrideWithValue(int value) {
    return $ProviderOverride(origin: this, providerOverride: $SyncValueProvider<int>(value));
  }
}

String _$vaultLockAfterHash() => r'6295a2a9c651e3aa2cddc054ea40df3e65199058';

/// 离开 App 多久（秒）私密笔记本就上锁：立即、1、5、15 分钟，默认 1 分钟。设置 · 私密笔记本里改，存在这台手机上

abstract class _$VaultLockAfter extends $Notifier<int> {
  int build();
  @$mustCallSuper
  @override
  WhenComplete runBuild() {
    final ref = this.ref as $Ref<int, int>;
    final element = ref.element as $ClassProviderElement<AnyNotifier<int, int>, int, Object?, Object?>;
    return element.handleCreate(ref, build);
  }
}

/// 这台手机能不能用指纹解锁（设置页看）。回到 App 时重新查：可能刚去系统设置里录了指纹

@ProviderFor(biometricAvailability)
final biometricAvailabilityProvider = BiometricAvailabilityProvider._();

/// 这台手机能不能用指纹解锁（设置页看）。回到 App 时重新查：可能刚去系统设置里录了指纹

final class BiometricAvailabilityProvider
    extends
        $FunctionalProvider<AsyncValue<BiometricAvailability>, BiometricAvailability, FutureOr<BiometricAvailability>>
    with $FutureModifier<BiometricAvailability>, $FutureProvider<BiometricAvailability> {
  /// 这台手机能不能用指纹解锁（设置页看）。回到 App 时重新查：可能刚去系统设置里录了指纹
  BiometricAvailabilityProvider._()
    : super(
        from: null,
        argument: null,
        retry: null,
        name: r'biometricAvailabilityProvider',
        isAutoDispose: true,
        dependencies: null,
        $allTransitiveDependencies: null,
      );

  @override
  String debugGetCreateSourceHash() => _$biometricAvailabilityHash();

  @$internal
  @override
  $FutureProviderElement<BiometricAvailability> $createElement($ProviderPointer pointer) =>
      $FutureProviderElement(pointer);

  @override
  FutureOr<BiometricAvailability> create(Ref ref) {
    return biometricAvailability(ref);
  }
}

String _$biometricAvailabilityHash() => r'795562eb1cb6c1ffb1012831560de6cb8726a88d';

@ProviderFor(VaultSession)
final vaultSessionProvider = VaultSessionProvider._();

final class VaultSessionProvider extends $NotifierProvider<VaultSession, VaultSessionState> {
  VaultSessionProvider._()
    : super(
        from: null,
        argument: null,
        retry: null,
        name: r'vaultSessionProvider',
        isAutoDispose: false,
        dependencies: null,
        $allTransitiveDependencies: null,
      );

  @override
  String debugGetCreateSourceHash() => _$vaultSessionHash();

  @$internal
  @override
  VaultSession create() => VaultSession();

  /// {@macro riverpod.override_with_value}
  Override overrideWithValue(VaultSessionState value) {
    return $ProviderOverride(origin: this, providerOverride: $SyncValueProvider<VaultSessionState>(value));
  }
}

String _$vaultSessionHash() => r'4504aa5ad0345d9ca61cb7373e8b749330ca0339';

abstract class _$VaultSession extends $Notifier<VaultSessionState> {
  VaultSessionState build();
  @$mustCallSuper
  @override
  WhenComplete runBuild() {
    final ref = this.ref as $Ref<VaultSessionState, VaultSessionState>;
    final element =
        ref.element
            as $ClassProviderElement<
              AnyNotifier<VaultSessionState, VaultSessionState>,
              VaultSessionState,
              Object?,
              Object?
            >;
    return element.handleCreate(ref, build);
  }
}

/// 私密笔记本现在解锁着

@ProviderFor(vaultUnlocked)
final vaultUnlockedProvider = VaultUnlockedProvider._();

/// 私密笔记本现在解锁着

final class VaultUnlockedProvider extends $FunctionalProvider<bool, bool, bool> with $Provider<bool> {
  /// 私密笔记本现在解锁着
  VaultUnlockedProvider._()
    : super(
        from: null,
        argument: null,
        retry: null,
        name: r'vaultUnlockedProvider',
        isAutoDispose: false,
        dependencies: null,
        $allTransitiveDependencies: null,
      );

  @override
  String debugGetCreateSourceHash() => _$vaultUnlockedHash();

  @$internal
  @override
  $ProviderElement<bool> $createElement($ProviderPointer pointer) => $ProviderElement(pointer);

  @override
  bool create(Ref ref) {
    return vaultUnlocked(ref);
  }

  /// {@macro riverpod.override_with_value}
  Override overrideWithValue(bool value) {
    return $ProviderOverride(origin: this, providerOverride: $SyncValueProvider<bool>(value));
  }
}

String _$vaultUnlockedHash() => r'7f717d3f5e2d18b9cf80721b8ef4bccf0fb52ae3';

/// 解锁期间的私密笔记本在内存里的样子：全部文件夹名称、笔记标题和摘要，库里有变化就重新解（只解变了的）。
/// 上锁时是空的

@ProviderFor(vaultIndexStream)
final vaultIndexStreamProvider = VaultIndexStreamProvider._();

/// 解锁期间的私密笔记本在内存里的样子：全部文件夹名称、笔记标题和摘要，库里有变化就重新解（只解变了的）。
/// 上锁时是空的

final class VaultIndexStreamProvider extends $FunctionalProvider<AsyncValue<VaultIndex>, VaultIndex, Stream<VaultIndex>>
    with $FutureModifier<VaultIndex>, $StreamProvider<VaultIndex> {
  /// 解锁期间的私密笔记本在内存里的样子：全部文件夹名称、笔记标题和摘要，库里有变化就重新解（只解变了的）。
  /// 上锁时是空的
  VaultIndexStreamProvider._()
    : super(
        from: null,
        argument: null,
        retry: null,
        name: r'vaultIndexStreamProvider',
        isAutoDispose: false,
        dependencies: null,
        $allTransitiveDependencies: null,
      );

  @override
  String debugGetCreateSourceHash() => _$vaultIndexStreamHash();

  @$internal
  @override
  $StreamProviderElement<VaultIndex> $createElement($ProviderPointer pointer) => $StreamProviderElement(pointer);

  @override
  Stream<VaultIndex> create(Ref ref) {
    return vaultIndexStream(ref);
  }
}

String _$vaultIndexStreamHash() => r'02a05152798e2431f2d3f97a34436c4bbc1457c4';

/// [vaultIndexStreamProvider] 最近的一份；还没解完时为 null

@ProviderFor(vaultIndex)
final vaultIndexProvider = VaultIndexProvider._();

/// [vaultIndexStreamProvider] 最近的一份；还没解完时为 null

final class VaultIndexProvider extends $FunctionalProvider<VaultIndex?, VaultIndex?, VaultIndex?>
    with $Provider<VaultIndex?> {
  /// [vaultIndexStreamProvider] 最近的一份；还没解完时为 null
  VaultIndexProvider._()
    : super(
        from: null,
        argument: null,
        retry: null,
        name: r'vaultIndexProvider',
        isAutoDispose: false,
        dependencies: null,
        $allTransitiveDependencies: null,
      );

  @override
  String debugGetCreateSourceHash() => _$vaultIndexHash();

  @$internal
  @override
  $ProviderElement<VaultIndex?> $createElement($ProviderPointer pointer) => $ProviderElement(pointer);

  @override
  VaultIndex? create(Ref ref) {
    return vaultIndex(ref);
  }

  /// {@macro riverpod.override_with_value}
  Override overrideWithValue(VaultIndex? value) {
    return $ProviderOverride(origin: this, providerOverride: $SyncValueProvider<VaultIndex?>(value));
  }
}

String _$vaultIndexHash() => r'38184ac6a1657c227bd3fa1e92b1b7d63c413319';
