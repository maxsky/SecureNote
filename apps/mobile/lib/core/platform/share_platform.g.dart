// GENERATED CODE - DO NOT MODIFY BY HAND

part of 'share_platform.dart';

// **************************************************************************
// RiverpodGenerator
// **************************************************************************

// GENERATED CODE - DO NOT MODIFY BY HAND
// ignore_for_file: type=lint, type=warning

@ProviderFor(sharePlatform)
final sharePlatformProvider = SharePlatformProvider._();

final class SharePlatformProvider extends $FunctionalProvider<SharePlatform, SharePlatform, SharePlatform>
    with $Provider<SharePlatform> {
  SharePlatformProvider._()
    : super(
        from: null,
        argument: null,
        retry: null,
        name: r'sharePlatformProvider',
        isAutoDispose: false,
        dependencies: null,
        $allTransitiveDependencies: null,
      );

  @override
  String debugGetCreateSourceHash() => _$sharePlatformHash();

  @$internal
  @override
  $ProviderElement<SharePlatform> $createElement($ProviderPointer pointer) => $ProviderElement(pointer);

  @override
  SharePlatform create(Ref ref) {
    return sharePlatform(ref);
  }

  /// {@macro riverpod.override_with_value}
  Override overrideWithValue(SharePlatform value) {
    return $ProviderOverride(origin: this, providerOverride: $SyncValueProvider<SharePlatform>(value));
  }
}

String _$sharePlatformHash() => r'197a7168f1907a7ac20095798e90a7d317594fdf';
