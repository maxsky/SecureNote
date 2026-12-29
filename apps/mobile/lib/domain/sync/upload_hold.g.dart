// GENERATED CODE - DO NOT MODIFY BY HAND

part of 'upload_hold.dart';

// **************************************************************************
// RiverpodGenerator
// **************************************************************************

// GENERATED CODE - DO NOT MODIFY BY HAND
// ignore_for_file: type=lint, type=warning

@ProviderFor(uploadHold)
final uploadHoldProvider = UploadHoldProvider._();

final class UploadHoldProvider extends $FunctionalProvider<UploadHold?, UploadHold?, UploadHold?>
    with $Provider<UploadHold?> {
  UploadHoldProvider._()
    : super(
        from: null,
        argument: null,
        retry: null,
        name: r'uploadHoldProvider',
        isAutoDispose: true,
        dependencies: null,
        $allTransitiveDependencies: null,
      );

  @override
  String debugGetCreateSourceHash() => _$uploadHoldHash();

  @$internal
  @override
  $ProviderElement<UploadHold?> $createElement($ProviderPointer pointer) => $ProviderElement(pointer);

  @override
  UploadHold? create(Ref ref) {
    return uploadHold(ref);
  }

  /// {@macro riverpod.override_with_value}
  Override overrideWithValue(UploadHold? value) {
    return $ProviderOverride(origin: this, providerOverride: $SyncValueProvider<UploadHold?>(value));
  }
}

String _$uploadHoldHash() => r'3a187ca6c644a748189cae26faa9e5a0cf482052';
