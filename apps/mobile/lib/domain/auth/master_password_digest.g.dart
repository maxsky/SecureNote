// GENERATED CODE - DO NOT MODIFY BY HAND

part of 'master_password_digest.dart';

// **************************************************************************
// RiverpodGenerator
// **************************************************************************

// GENERATED CODE - DO NOT MODIFY BY HAND
// ignore_for_file: type=lint, type=warning

@ProviderFor(masterPasswordMemo)
final masterPasswordMemoProvider = MasterPasswordMemoProvider._();

final class MasterPasswordMemoProvider
    extends $FunctionalProvider<MasterPasswordMemo, MasterPasswordMemo, MasterPasswordMemo>
    with $Provider<MasterPasswordMemo> {
  MasterPasswordMemoProvider._()
    : super(
        from: null,
        argument: null,
        retry: null,
        name: r'masterPasswordMemoProvider',
        isAutoDispose: false,
        dependencies: null,
        $allTransitiveDependencies: null,
      );

  @override
  String debugGetCreateSourceHash() => _$masterPasswordMemoHash();

  @$internal
  @override
  $ProviderElement<MasterPasswordMemo> $createElement($ProviderPointer pointer) => $ProviderElement(pointer);

  @override
  MasterPasswordMemo create(Ref ref) {
    return masterPasswordMemo(ref);
  }

  /// {@macro riverpod.override_with_value}
  Override overrideWithValue(MasterPasswordMemo value) {
    return $ProviderOverride(origin: this, providerOverride: $SyncValueProvider<MasterPasswordMemo>(value));
  }
}

String _$masterPasswordMemoHash() => r'333ca57e2f77b9eec07f9a012bc445fb5c6fea75';
