// GENERATED CODE - DO NOT MODIFY BY HAND

part of 'upload_keep_alive.dart';

// **************************************************************************
// RiverpodGenerator
// **************************************************************************

// GENERATED CODE - DO NOT MODIFY BY HAND
// ignore_for_file: type=lint, type=warning

@ProviderFor(uploadKeepAlive)
final uploadKeepAliveProvider = UploadKeepAliveProvider._();

final class UploadKeepAliveProvider
    extends $FunctionalProvider<UploadKeepAlivePlatform, UploadKeepAlivePlatform, UploadKeepAlivePlatform>
    with $Provider<UploadKeepAlivePlatform> {
  UploadKeepAliveProvider._()
    : super(
        from: null,
        argument: null,
        retry: null,
        name: r'uploadKeepAliveProvider',
        isAutoDispose: false,
        dependencies: null,
        $allTransitiveDependencies: null,
      );

  @override
  String debugGetCreateSourceHash() => _$uploadKeepAliveHash();

  @$internal
  @override
  $ProviderElement<UploadKeepAlivePlatform> $createElement($ProviderPointer pointer) => $ProviderElement(pointer);

  @override
  UploadKeepAlivePlatform create(Ref ref) {
    return uploadKeepAlive(ref);
  }

  /// {@macro riverpod.override_with_value}
  Override overrideWithValue(UploadKeepAlivePlatform value) {
    return $ProviderOverride(origin: this, providerOverride: $SyncValueProvider<UploadKeepAlivePlatform>(value));
  }
}

String _$uploadKeepAliveHash() => r'd7f776601a433b597b624c165f91f6063df99c5a';
