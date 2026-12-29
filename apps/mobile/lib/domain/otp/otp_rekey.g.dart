// GENERATED CODE - DO NOT MODIFY BY HAND

part of 'otp_rekey.dart';

// **************************************************************************
// RiverpodGenerator
// **************************************************************************

// GENERATED CODE - DO NOT MODIFY BY HAND
// ignore_for_file: type=lint, type=warning
/// 一次换密钥。离开换密钥的页面（销毁）时，还没在服务端换的就放弃

@ProviderFor(OtpRekey)
final otpRekeyProvider = OtpRekeyProvider._();

/// 一次换密钥。离开换密钥的页面（销毁）时，还没在服务端换的就放弃
final class OtpRekeyProvider extends $NotifierProvider<OtpRekey, OtpRekeyState> {
  /// 一次换密钥。离开换密钥的页面（销毁）时，还没在服务端换的就放弃
  OtpRekeyProvider._()
    : super(
        from: null,
        argument: null,
        retry: null,
        name: r'otpRekeyProvider',
        isAutoDispose: true,
        dependencies: null,
        $allTransitiveDependencies: null,
      );

  @override
  String debugGetCreateSourceHash() => _$otpRekeyHash();

  @$internal
  @override
  OtpRekey create() => OtpRekey();

  /// {@macro riverpod.override_with_value}
  Override overrideWithValue(OtpRekeyState value) {
    return $ProviderOverride(origin: this, providerOverride: $SyncValueProvider<OtpRekeyState>(value));
  }
}

String _$otpRekeyHash() => r'40d78466c6c4410ffeafa92e7595eb7273668da7';

/// 一次换密钥。离开换密钥的页面（销毁）时，还没在服务端换的就放弃

abstract class _$OtpRekey extends $Notifier<OtpRekeyState> {
  OtpRekeyState build();
  @$mustCallSuper
  @override
  WhenComplete runBuild() {
    final ref = this.ref as $Ref<OtpRekeyState, OtpRekeyState>;
    final element =
        ref.element
            as $ClassProviderElement<AnyNotifier<OtpRekeyState, OtpRekeyState>, OtpRekeyState, Object?, Object?>;
    return element.handleCreate(ref, build);
  }
}
