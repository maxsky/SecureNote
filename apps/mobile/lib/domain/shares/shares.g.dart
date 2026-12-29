// GENERATED CODE - DO NOT MODIFY BY HAND

part of 'shares.dart';

// **************************************************************************
// RiverpodGenerator
// **************************************************************************

// GENERATED CODE - DO NOT MODIFY BY HAND
// ignore_for_file: type=lint, type=warning

@ProviderFor(sharesApi)
final sharesApiProvider = SharesApiProvider._();

final class SharesApiProvider extends $FunctionalProvider<SharesApi, SharesApi, SharesApi> with $Provider<SharesApi> {
  SharesApiProvider._()
    : super(
        from: null,
        argument: null,
        retry: null,
        name: r'sharesApiProvider',
        isAutoDispose: true,
        dependencies: null,
        $allTransitiveDependencies: null,
      );

  @override
  String debugGetCreateSourceHash() => _$sharesApiHash();

  @$internal
  @override
  $ProviderElement<SharesApi> $createElement($ProviderPointer pointer) => $ProviderElement(pointer);

  @override
  SharesApi create(Ref ref) {
    return sharesApi(ref);
  }

  /// {@macro riverpod.override_with_value}
  Override overrideWithValue(SharesApi value) {
    return $ProviderOverride(origin: this, providerOverride: $SyncValueProvider<SharesApi>(value));
  }
}

String _$sharesApiHash() => r'2c905de758aa75a927c095900d1c72977c50213c';
