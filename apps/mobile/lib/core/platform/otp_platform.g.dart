// GENERATED CODE - DO NOT MODIFY BY HAND

part of 'otp_platform.dart';

// **************************************************************************
// RiverpodGenerator
// **************************************************************************

// GENERATED CODE - DO NOT MODIFY BY HAND
// ignore_for_file: type=lint, type=warning
/// 部件测试里换成假的

@ProviderFor(otpPlatform)
final otpPlatformProvider = OtpPlatformProvider._();

/// 部件测试里换成假的

final class OtpPlatformProvider extends $FunctionalProvider<OtpPlatform, OtpPlatform, OtpPlatform>
    with $Provider<OtpPlatform> {
  /// 部件测试里换成假的
  OtpPlatformProvider._()
    : super(
        from: null,
        argument: null,
        retry: null,
        name: r'otpPlatformProvider',
        isAutoDispose: false,
        dependencies: null,
        $allTransitiveDependencies: null,
      );

  @override
  String debugGetCreateSourceHash() => _$otpPlatformHash();

  @$internal
  @override
  $ProviderElement<OtpPlatform> $createElement($ProviderPointer pointer) => $ProviderElement(pointer);

  @override
  OtpPlatform create(Ref ref) {
    return otpPlatform(ref);
  }

  /// {@macro riverpod.override_with_value}
  Override overrideWithValue(OtpPlatform value) {
    return $ProviderOverride(origin: this, providerOverride: $SyncValueProvider<OtpPlatform>(value));
  }
}

String _$otpPlatformHash() => r'ced7b0d070e80cb00bd86ed1a7afeeb296304a9b';
