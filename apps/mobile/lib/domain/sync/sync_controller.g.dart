// GENERATED CODE - DO NOT MODIFY BY HAND

part of 'sync_controller.dart';

// **************************************************************************
// RiverpodGenerator
// **************************************************************************

// GENERATED CODE - DO NOT MODIFY BY HAND
// ignore_for_file: type=lint, type=warning

@ProviderFor(storeOpener)
final storeOpenerProvider = StoreOpenerProvider._();

final class StoreOpenerProvider extends $FunctionalProvider<StoreOpener, StoreOpener, StoreOpener>
    with $Provider<StoreOpener> {
  StoreOpenerProvider._()
    : super(
        from: null,
        argument: null,
        retry: null,
        name: r'storeOpenerProvider',
        isAutoDispose: false,
        dependencies: null,
        $allTransitiveDependencies: null,
      );

  @override
  String debugGetCreateSourceHash() => _$storeOpenerHash();

  @$internal
  @override
  $ProviderElement<StoreOpener> $createElement($ProviderPointer pointer) => $ProviderElement(pointer);

  @override
  StoreOpener create(Ref ref) {
    return storeOpener(ref);
  }

  /// {@macro riverpod.override_with_value}
  Override overrideWithValue(StoreOpener value) {
    return $ProviderOverride(origin: this, providerOverride: $SyncValueProvider<StoreOpener>(value));
  }
}

String _$storeOpenerHash() => r'ede61f5a9fa191fcfda388b7f86744fc5dd38102';

@ProviderFor(storeEraser)
final storeEraserProvider = StoreEraserProvider._();

final class StoreEraserProvider extends $FunctionalProvider<StoreEraser, StoreEraser, StoreEraser>
    with $Provider<StoreEraser> {
  StoreEraserProvider._()
    : super(
        from: null,
        argument: null,
        retry: null,
        name: r'storeEraserProvider',
        isAutoDispose: false,
        dependencies: null,
        $allTransitiveDependencies: null,
      );

  @override
  String debugGetCreateSourceHash() => _$storeEraserHash();

  @$internal
  @override
  $ProviderElement<StoreEraser> $createElement($ProviderPointer pointer) => $ProviderElement(pointer);

  @override
  StoreEraser create(Ref ref) {
    return storeEraser(ref);
  }

  /// {@macro riverpod.override_with_value}
  Override overrideWithValue(StoreEraser value) {
    return $ProviderOverride(origin: this, providerOverride: $SyncValueProvider<StoreEraser>(value));
  }
}

String _$storeEraserHash() => r'a4aba3a59ed9f5dd2d3072637eb348ac2bc0bc11';

/// 接口请求的网络层。正式运行时为 null（dio 默认的）；测试里换成假的

@ProviderFor(httpAdapter)
final httpAdapterProvider = HttpAdapterProvider._();

/// 接口请求的网络层。正式运行时为 null（dio 默认的）；测试里换成假的

final class HttpAdapterProvider extends $FunctionalProvider<HttpClientAdapter?, HttpClientAdapter?, HttpClientAdapter?>
    with $Provider<HttpClientAdapter?> {
  /// 接口请求的网络层。正式运行时为 null（dio 默认的）；测试里换成假的
  HttpAdapterProvider._()
    : super(
        from: null,
        argument: null,
        retry: null,
        name: r'httpAdapterProvider',
        isAutoDispose: false,
        dependencies: null,
        $allTransitiveDependencies: null,
      );

  @override
  String debugGetCreateSourceHash() => _$httpAdapterHash();

  @$internal
  @override
  $ProviderElement<HttpClientAdapter?> $createElement($ProviderPointer pointer) => $ProviderElement(pointer);

  @override
  HttpClientAdapter? create(Ref ref) {
    return httpAdapter(ref);
  }

  /// {@macro riverpod.override_with_value}
  Override overrideWithValue(HttpClientAdapter? value) {
    return $ProviderOverride(origin: this, providerOverride: $SyncValueProvider<HttpClientAdapter?>(value));
  }
}

String _$httpAdapterHash() => r'8a40f9ca9de79fe420fa6db688c592e7b3e855b8';

@ProviderFor(storeHub)
final storeHubProvider = StoreHubProvider._();

final class StoreHubProvider extends $FunctionalProvider<StoreHub, StoreHub, StoreHub> with $Provider<StoreHub> {
  StoreHubProvider._()
    : super(
        from: null,
        argument: null,
        retry: null,
        name: r'storeHubProvider',
        isAutoDispose: false,
        dependencies: null,
        $allTransitiveDependencies: null,
      );

  @override
  String debugGetCreateSourceHash() => _$storeHubHash();

  @$internal
  @override
  $ProviderElement<StoreHub> $createElement($ProviderPointer pointer) => $ProviderElement(pointer);

  @override
  StoreHub create(Ref ref) {
    return storeHub(ref);
  }

  /// {@macro riverpod.override_with_value}
  Override overrideWithValue(StoreHub value) {
    return $ProviderOverride(origin: this, providerOverride: $SyncValueProvider<StoreHub>(value));
  }
}

String _$storeHubHash() => r'ebff4cdaf8143cb058870f00b1c0bec0966ec89b';

/// 本地库换过几次（登出时删掉了，要重新开一个空的）。当前实例的库跟着它重开

@ProviderFor(StoreGeneration)
final storeGenerationProvider = StoreGenerationProvider._();

/// 本地库换过几次（登出时删掉了，要重新开一个空的）。当前实例的库跟着它重开
final class StoreGenerationProvider extends $NotifierProvider<StoreGeneration, int> {
  /// 本地库换过几次（登出时删掉了，要重新开一个空的）。当前实例的库跟着它重开
  StoreGenerationProvider._()
    : super(
        from: null,
        argument: null,
        retry: null,
        name: r'storeGenerationProvider',
        isAutoDispose: false,
        dependencies: null,
        $allTransitiveDependencies: null,
      );

  @override
  String debugGetCreateSourceHash() => _$storeGenerationHash();

  @$internal
  @override
  StoreGeneration create() => StoreGeneration();

  /// {@macro riverpod.override_with_value}
  Override overrideWithValue(int value) {
    return $ProviderOverride(origin: this, providerOverride: $SyncValueProvider<int>(value));
  }
}

String _$storeGenerationHash() => r'75a6da25c0cdfa9a6eccd5e8d927a27a2ff0d9c2';

/// 本地库换过几次（登出时删掉了，要重新开一个空的）。当前实例的库跟着它重开

abstract class _$StoreGeneration extends $Notifier<int> {
  int build();
  @$mustCallSuper
  @override
  WhenComplete runBuild() {
    final ref = this.ref as $Ref<int, int>;
    final element = ref.element as $ClassProviderElement<AnyNotifier<int, int>, int, Object?, Object?>;
    return element.handleCreate(ref, build);
  }
}

/// 当前实例的本地库。同一时刻只开当前实例的那一个：切换实例时关掉旧的。
/// 会话失效（要重新登录）时照样开着：本地的数据照样能看、能改。

@ProviderFor(currentStore)
final currentStoreProvider = CurrentStoreProvider._();

/// 当前实例的本地库。同一时刻只开当前实例的那一个：切换实例时关掉旧的。
/// 会话失效（要重新登录）时照样开着：本地的数据照样能看、能改。

final class CurrentStoreProvider
    extends $FunctionalProvider<AsyncValue<StoreDatabase?>, StoreDatabase?, FutureOr<StoreDatabase?>>
    with $FutureModifier<StoreDatabase?>, $FutureProvider<StoreDatabase?> {
  /// 当前实例的本地库。同一时刻只开当前实例的那一个：切换实例时关掉旧的。
  /// 会话失效（要重新登录）时照样开着：本地的数据照样能看、能改。
  CurrentStoreProvider._()
    : super(
        from: null,
        argument: null,
        retry: null,
        name: r'currentStoreProvider',
        isAutoDispose: false,
        dependencies: null,
        $allTransitiveDependencies: null,
      );

  @override
  String debugGetCreateSourceHash() => _$currentStoreHash();

  @$internal
  @override
  $FutureProviderElement<StoreDatabase?> $createElement($ProviderPointer pointer) => $FutureProviderElement(pointer);

  @override
  FutureOr<StoreDatabase?> create(Ref ref) {
    return currentStore(ref);
  }
}

String _$currentStoreHash() => r'57b1d42002f8dde525252befde27654ce2e7f1e3';

/// 当前实例的本地写入。每次写入之后安排一次同步

@ProviderFor(localLibrary)
final localLibraryProvider = LocalLibraryProvider._();

/// 当前实例的本地写入。每次写入之后安排一次同步

final class LocalLibraryProvider
    extends $FunctionalProvider<AsyncValue<LocalLibrary?>, LocalLibrary?, FutureOr<LocalLibrary?>>
    with $FutureModifier<LocalLibrary?>, $FutureProvider<LocalLibrary?> {
  /// 当前实例的本地写入。每次写入之后安排一次同步
  LocalLibraryProvider._()
    : super(
        from: null,
        argument: null,
        retry: null,
        name: r'localLibraryProvider',
        isAutoDispose: false,
        dependencies: null,
        $allTransitiveDependencies: null,
      );

  @override
  String debugGetCreateSourceHash() => _$localLibraryHash();

  @$internal
  @override
  $FutureProviderElement<LocalLibrary?> $createElement($ProviderPointer pointer) => $FutureProviderElement(pointer);

  @override
  FutureOr<LocalLibrary?> create(Ref ref) {
    return localLibrary(ref);
  }
}

String _$localLibraryHash() => r'd7005444fce1a379c63b806ad797c6776deec572';

@ProviderFor(SyncController)
final syncControllerProvider = SyncControllerProvider._();

final class SyncControllerProvider extends $NotifierProvider<SyncController, SyncView> {
  SyncControllerProvider._()
    : super(
        from: null,
        argument: null,
        retry: null,
        name: r'syncControllerProvider',
        isAutoDispose: false,
        dependencies: null,
        $allTransitiveDependencies: null,
      );

  @override
  String debugGetCreateSourceHash() => _$syncControllerHash();

  @$internal
  @override
  SyncController create() => SyncController();

  /// {@macro riverpod.override_with_value}
  Override overrideWithValue(SyncView value) {
    return $ProviderOverride(origin: this, providerOverride: $SyncValueProvider<SyncView>(value));
  }
}

String _$syncControllerHash() => r'c69ef5d011ec50b705ccebb069622c27eaf34827';

abstract class _$SyncController extends $Notifier<SyncView> {
  SyncView build();
  @$mustCallSuper
  @override
  WhenComplete runBuild() {
    final ref = this.ref as $Ref<SyncView, SyncView>;
    final element = ref.element as $ClassProviderElement<AnyNotifier<SyncView, SyncView>, SyncView, Object?, Object?>;
    return element.handleCreate(ref, build);
  }
}
