// GENERATED CODE - DO NOT MODIFY BY HAND

part of 'otp_transfer.dart';

// **************************************************************************
// RiverpodGenerator
// **************************************************************************

// GENERATED CODE - DO NOT MODIFY BY HAND
// ignore_for_file: type=lint, type=warning
/// 新手机：发起中转、显示码、等旧手机、收下。离开这一页（销毁）时取消中转、清掉临时密钥

@ProviderFor(OtpTransferReceive)
final otpTransferReceiveProvider = OtpTransferReceiveProvider._();

/// 新手机：发起中转、显示码、等旧手机、收下。离开这一页（销毁）时取消中转、清掉临时密钥
final class OtpTransferReceiveProvider extends $NotifierProvider<OtpTransferReceive, OtpReceiveState> {
  /// 新手机：发起中转、显示码、等旧手机、收下。离开这一页（销毁）时取消中转、清掉临时密钥
  OtpTransferReceiveProvider._()
    : super(
        from: null,
        argument: null,
        retry: null,
        name: r'otpTransferReceiveProvider',
        isAutoDispose: true,
        dependencies: null,
        $allTransitiveDependencies: null,
      );

  @override
  String debugGetCreateSourceHash() => _$otpTransferReceiveHash();

  @$internal
  @override
  OtpTransferReceive create() => OtpTransferReceive();

  /// {@macro riverpod.override_with_value}
  Override overrideWithValue(OtpReceiveState value) {
    return $ProviderOverride(origin: this, providerOverride: $SyncValueProvider<OtpReceiveState>(value));
  }
}

String _$otpTransferReceiveHash() => r'3db2e755d84dc9aadbc82e9103c680339126c35c';

/// 新手机：发起中转、显示码、等旧手机、收下。离开这一页（销毁）时取消中转、清掉临时密钥

abstract class _$OtpTransferReceive extends $Notifier<OtpReceiveState> {
  OtpReceiveState build();
  @$mustCallSuper
  @override
  WhenComplete runBuild() {
    final ref = this.ref as $Ref<OtpReceiveState, OtpReceiveState>;
    final element =
        ref.element
            as $ClassProviderElement<AnyNotifier<OtpReceiveState, OtpReceiveState>, OtpReceiveState, Object?, Object?>;
    return element.handleCreate(ref, build);
  }
}

@ProviderFor(otpTransferSender)
final otpTransferSenderProvider = OtpTransferSenderProvider._();

final class OtpTransferSenderProvider
    extends $FunctionalProvider<OtpTransferSender, OtpTransferSender, OtpTransferSender>
    with $Provider<OtpTransferSender> {
  OtpTransferSenderProvider._()
    : super(
        from: null,
        argument: null,
        retry: null,
        name: r'otpTransferSenderProvider',
        isAutoDispose: false,
        dependencies: null,
        $allTransitiveDependencies: null,
      );

  @override
  String debugGetCreateSourceHash() => _$otpTransferSenderHash();

  @$internal
  @override
  $ProviderElement<OtpTransferSender> $createElement($ProviderPointer pointer) => $ProviderElement(pointer);

  @override
  OtpTransferSender create(Ref ref) {
    return otpTransferSender(ref);
  }

  /// {@macro riverpod.override_with_value}
  Override overrideWithValue(OtpTransferSender value) {
    return $ProviderOverride(origin: this, providerOverride: $SyncValueProvider<OtpTransferSender>(value));
  }
}

String _$otpTransferSenderHash() => r'4c499e3de86e1900e24376b20f730c2ff06f117b';
