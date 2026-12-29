// GENERATED CODE - DO NOT MODIFY BY HAND

part of 'update_platform.dart';

// **************************************************************************
// RiverpodGenerator
// **************************************************************************

// GENERATED CODE - DO NOT MODIFY BY HAND
// ignore_for_file: type=lint, type=warning

@ProviderFor(updatePlatform)
final updatePlatformProvider = UpdatePlatformProvider._();

final class UpdatePlatformProvider extends $FunctionalProvider<UpdatePlatform, UpdatePlatform, UpdatePlatform>
    with $Provider<UpdatePlatform> {
  UpdatePlatformProvider._()
    : super(
        from: null,
        argument: null,
        retry: null,
        name: r'updatePlatformProvider',
        isAutoDispose: false,
        dependencies: null,
        $allTransitiveDependencies: null,
      );

  @override
  String debugGetCreateSourceHash() => _$updatePlatformHash();

  @$internal
  @override
  $ProviderElement<UpdatePlatform> $createElement($ProviderPointer pointer) => $ProviderElement(pointer);

  @override
  UpdatePlatform create(Ref ref) {
    return updatePlatform(ref);
  }

  /// {@macro riverpod.override_with_value}
  Override overrideWithValue(UpdatePlatform value) {
    return $ProviderOverride(origin: this, providerOverride: $SyncValueProvider<UpdatePlatform>(value));
  }
}

String _$updatePlatformHash() => r'53813f5b93b2c44c7a4dc49e8e7c51ad0bf88f76';
