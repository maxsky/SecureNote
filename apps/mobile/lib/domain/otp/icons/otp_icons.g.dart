// GENERATED CODE - DO NOT MODIFY BY HAND

part of 'otp_icons.dart';

// **************************************************************************
// RiverpodGenerator
// **************************************************************************

// GENERATED CODE - DO NOT MODIFY BY HAND
// ignore_for_file: type=lint, type=warning

@ProviderFor(otpIconStore)
final otpIconStoreProvider = OtpIconStoreProvider._();

final class OtpIconStoreProvider extends $FunctionalProvider<OtpIconStore, OtpIconStore, OtpIconStore>
    with $Provider<OtpIconStore> {
  OtpIconStoreProvider._()
    : super(
        from: null,
        argument: null,
        retry: null,
        name: r'otpIconStoreProvider',
        isAutoDispose: false,
        dependencies: null,
        $allTransitiveDependencies: null,
      );

  @override
  String debugGetCreateSourceHash() => _$otpIconStoreHash();

  @$internal
  @override
  $ProviderElement<OtpIconStore> $createElement($ProviderPointer pointer) => $ProviderElement(pointer);

  @override
  OtpIconStore create(Ref ref) {
    return otpIconStore(ref);
  }

  /// {@macro riverpod.override_with_value}
  Override overrideWithValue(OtpIconStore value) {
    return $ProviderOverride(origin: this, providerOverride: $SyncValueProvider<OtpIconStore>(value));
  }
}

String _$otpIconStoreHash() => r'd0d0ee2e0c548a9be6d599f91db089fba6b45150';

/// 本机的图标包，按匹配的先后排好

@ProviderFor(OtpIcons)
final otpIconsProvider = OtpIconsProvider._();

/// 本机的图标包，按匹配的先后排好
final class OtpIconsProvider extends $AsyncNotifierProvider<OtpIcons, OtpIconLibrary> {
  /// 本机的图标包，按匹配的先后排好
  OtpIconsProvider._()
    : super(
        from: null,
        argument: null,
        retry: null,
        name: r'otpIconsProvider',
        isAutoDispose: false,
        dependencies: null,
        $allTransitiveDependencies: null,
      );

  @override
  String debugGetCreateSourceHash() => _$otpIconsHash();

  @$internal
  @override
  OtpIcons create() => OtpIcons();
}

String _$otpIconsHash() => r'b5a46e26036b49a5d3ce60a9d9212934ac1a9cb1';

/// 本机的图标包，按匹配的先后排好

abstract class _$OtpIcons extends $AsyncNotifier<OtpIconLibrary> {
  FutureOr<OtpIconLibrary> build();
  @$mustCallSuper
  @override
  WhenComplete runBuild() {
    final ref = this.ref as $Ref<AsyncValue<OtpIconLibrary>, OtpIconLibrary>;
    final element =
        ref.element
            as $ClassProviderElement<
              AnyNotifier<AsyncValue<OtpIconLibrary>, OtpIconLibrary>,
              AsyncValue<OtpIconLibrary>,
              Object?,
              Object?
            >;
    return element.handleCreate(ref, build);
  }
}

@ProviderFor(otpIconCache)
final otpIconCacheProvider = OtpIconCacheProvider._();

final class OtpIconCacheProvider extends $FunctionalProvider<OtpIconCache, OtpIconCache, OtpIconCache>
    with $Provider<OtpIconCache> {
  OtpIconCacheProvider._()
    : super(
        from: null,
        argument: null,
        retry: null,
        name: r'otpIconCacheProvider',
        isAutoDispose: false,
        dependencies: null,
        $allTransitiveDependencies: null,
      );

  @override
  String debugGetCreateSourceHash() => _$otpIconCacheHash();

  @$internal
  @override
  $ProviderElement<OtpIconCache> $createElement($ProviderPointer pointer) => $ProviderElement(pointer);

  @override
  OtpIconCache create(Ref ref) {
    return otpIconCache(ref);
  }

  /// {@macro riverpod.override_with_value}
  Override overrideWithValue(OtpIconCache value) {
    return $ProviderOverride(origin: this, providerOverride: $SyncValueProvider<OtpIconCache>(value));
  }
}

String _$otpIconCacheHash() => r'bc86d4966a2a3f37a3f1d4108c525f8541f936f2';

/// 「下载图标包」：这台手机上的设置，默认开

@ProviderFor(OtpIconDownload)
final otpIconDownloadProvider = OtpIconDownloadProvider._();

/// 「下载图标包」：这台手机上的设置，默认开
final class OtpIconDownloadProvider extends $NotifierProvider<OtpIconDownload, bool> {
  /// 「下载图标包」：这台手机上的设置，默认开
  OtpIconDownloadProvider._()
    : super(
        from: null,
        argument: null,
        retry: null,
        name: r'otpIconDownloadProvider',
        isAutoDispose: false,
        dependencies: null,
        $allTransitiveDependencies: null,
      );

  @override
  String debugGetCreateSourceHash() => _$otpIconDownloadHash();

  @$internal
  @override
  OtpIconDownload create() => OtpIconDownload();

  /// {@macro riverpod.override_with_value}
  Override overrideWithValue(bool value) {
    return $ProviderOverride(origin: this, providerOverride: $SyncValueProvider<bool>(value));
  }
}

String _$otpIconDownloadHash() => r'490f4f1ad0f70c94d5a580562c987bf6985db554';

/// 「下载图标包」：这台手机上的设置，默认开

abstract class _$OtpIconDownload extends $Notifier<bool> {
  bool build();
  @$mustCallSuper
  @override
  WhenComplete runBuild() {
    final ref = this.ref as $Ref<bool, bool>;
    final element = ref.element as $ClassProviderElement<AnyNotifier<bool, bool>, bool, Object?, Object?>;
    return element.handleCreate(ref, build);
  }
}

/// 和实例对图标包的版本、下载

@ProviderFor(OtpIconSync)
final otpIconSyncProvider = OtpIconSyncProvider._();

/// 和实例对图标包的版本、下载
final class OtpIconSyncProvider extends $NotifierProvider<OtpIconSync, OtpIconSyncState> {
  /// 和实例对图标包的版本、下载
  OtpIconSyncProvider._()
    : super(
        from: null,
        argument: null,
        retry: null,
        name: r'otpIconSyncProvider',
        isAutoDispose: false,
        dependencies: null,
        $allTransitiveDependencies: null,
      );

  @override
  String debugGetCreateSourceHash() => _$otpIconSyncHash();

  @$internal
  @override
  OtpIconSync create() => OtpIconSync();

  /// {@macro riverpod.override_with_value}
  Override overrideWithValue(OtpIconSyncState value) {
    return $ProviderOverride(origin: this, providerOverride: $SyncValueProvider<OtpIconSyncState>(value));
  }
}

String _$otpIconSyncHash() => r'3327df7ef017eff2867c82753760bd7d4eb25d03';

/// 和实例对图标包的版本、下载

abstract class _$OtpIconSync extends $Notifier<OtpIconSyncState> {
  OtpIconSyncState build();
  @$mustCallSuper
  @override
  WhenComplete runBuild() {
    final ref = this.ref as $Ref<OtpIconSyncState, OtpIconSyncState>;
    final element =
        ref.element
            as $ClassProviderElement<
              AnyNotifier<OtpIconSyncState, OtpIconSyncState>,
              OtpIconSyncState,
              Object?,
              Object?
            >;
    return element.handleCreate(ref, build);
  }
}
