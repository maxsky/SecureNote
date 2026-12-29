// GENERATED CODE - DO NOT MODIFY BY HAND

part of 'reauth.dart';

// **************************************************************************
// RiverpodGenerator
// **************************************************************************

// GENERATED CODE - DO NOT MODIFY BY HAND
// ignore_for_file: type=lint, type=warning
/// 用主密码向服务端再次验证。密码不对时抛出 401 invalid_credentials 的 [ApiException]

@ProviderFor(masterPasswordVerifier)
final masterPasswordVerifierProvider = MasterPasswordVerifierProvider._();

/// 用主密码向服务端再次验证。密码不对时抛出 401 invalid_credentials 的 [ApiException]

final class MasterPasswordVerifierProvider
    extends $FunctionalProvider<MasterPasswordVerifier, MasterPasswordVerifier, MasterPasswordVerifier>
    with $Provider<MasterPasswordVerifier> {
  /// 用主密码向服务端再次验证。密码不对时抛出 401 invalid_credentials 的 [ApiException]
  MasterPasswordVerifierProvider._()
    : super(
        from: null,
        argument: null,
        retry: null,
        name: r'masterPasswordVerifierProvider',
        isAutoDispose: false,
        dependencies: null,
        $allTransitiveDependencies: null,
      );

  @override
  String debugGetCreateSourceHash() => _$masterPasswordVerifierHash();

  @$internal
  @override
  $ProviderElement<MasterPasswordVerifier> $createElement($ProviderPointer pointer) => $ProviderElement(pointer);

  @override
  MasterPasswordVerifier create(Ref ref) {
    return masterPasswordVerifier(ref);
  }

  /// {@macro riverpod.override_with_value}
  Override overrideWithValue(MasterPasswordVerifier value) {
    return $ProviderOverride(origin: this, providerOverride: $SyncValueProvider<MasterPasswordVerifier>(value));
  }
}

String _$masterPasswordVerifierHash() => r'5a9e2fdc6c6a9feb6086605e9321f00ec3e846dd';
