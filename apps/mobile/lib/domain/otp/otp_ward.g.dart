// GENERATED CODE - DO NOT MODIFY BY HAND

part of 'otp_ward.dart';

// **************************************************************************
// RiverpodGenerator
// **************************************************************************

// GENERATED CODE - DO NOT MODIFY BY HAND
// ignore_for_file: type=lint, type=warning
/// 部件测试里换成假的

@ProviderFor(otpWard)
final otpWardProvider = OtpWardProvider._();

/// 部件测试里换成假的

final class OtpWardProvider extends $FunctionalProvider<OtpWardPort, OtpWardPort, OtpWardPort>
    with $Provider<OtpWardPort> {
  /// 部件测试里换成假的
  OtpWardProvider._()
    : super(
        from: null,
        argument: null,
        retry: null,
        name: r'otpWardProvider',
        isAutoDispose: false,
        dependencies: null,
        $allTransitiveDependencies: null,
      );

  @override
  String debugGetCreateSourceHash() => _$otpWardHash();

  @$internal
  @override
  $ProviderElement<OtpWardPort> $createElement($ProviderPointer pointer) => $ProviderElement(pointer);

  @override
  OtpWardPort create(Ref ref) {
    return otpWard(ref);
  }

  /// {@macro riverpod.override_with_value}
  Override overrideWithValue(OtpWardPort value) {
    return $ProviderOverride(origin: this, providerOverride: $SyncValueProvider<OtpWardPort>(value));
  }
}

String _$otpWardHash() => r'bc0561701b1452162638a54093ac32a4693fbc7d';
