// GENERATED CODE - DO NOT MODIFY BY HAND

part of 'otp_time.dart';

// **************************************************************************
// RiverpodGenerator
// **************************************************************************

// GENERATED CODE - DO NOT MODIFY BY HAND
// ignore_for_file: type=lint, type=warning
/// 和服务器对时（解锁、同步时由 OtpSession、同步控制器告诉它）。每次解锁（换了验证码器也是）由 OtpSession 重新开始

@ProviderFor(OtpClockOffset)
final otpClockOffsetProvider = OtpClockOffsetProvider._();

/// 和服务器对时（解锁、同步时由 OtpSession、同步控制器告诉它）。每次解锁（换了验证码器也是）由 OtpSession 重新开始
final class OtpClockOffsetProvider extends $NotifierProvider<OtpClockOffset, OtpTime> {
  /// 和服务器对时（解锁、同步时由 OtpSession、同步控制器告诉它）。每次解锁（换了验证码器也是）由 OtpSession 重新开始
  OtpClockOffsetProvider._()
    : super(
        from: null,
        argument: null,
        retry: null,
        name: r'otpClockOffsetProvider',
        isAutoDispose: false,
        dependencies: null,
        $allTransitiveDependencies: null,
      );

  @override
  String debugGetCreateSourceHash() => _$otpClockOffsetHash();

  @$internal
  @override
  OtpClockOffset create() => OtpClockOffset();

  /// {@macro riverpod.override_with_value}
  Override overrideWithValue(OtpTime value) {
    return $ProviderOverride(origin: this, providerOverride: $SyncValueProvider<OtpTime>(value));
  }
}

String _$otpClockOffsetHash() => r'bc7498085825179ddafed2512eb0241949b9b23e';

/// 和服务器对时（解锁、同步时由 OtpSession、同步控制器告诉它）。每次解锁（换了验证码器也是）由 OtpSession 重新开始

abstract class _$OtpClockOffset extends $Notifier<OtpTime> {
  OtpTime build();
  @$mustCallSuper
  @override
  WhenComplete runBuild() {
    final ref = this.ref as $Ref<OtpTime, OtpTime>;
    final element = ref.element as $ClassProviderElement<AnyNotifier<OtpTime, OtpTime>, OtpTime, Object?, Object?>;
    return element.handleCreate(ref, build);
  }
}

/// 偏差大到要提醒（超过 [otpSkewWarning]）时是偏差的毫秒数，否则为 null

@ProviderFor(otpClockSkew)
final otpClockSkewProvider = OtpClockSkewProvider._();

/// 偏差大到要提醒（超过 [otpSkewWarning]）时是偏差的毫秒数，否则为 null

final class OtpClockSkewProvider extends $FunctionalProvider<int?, int?, int?> with $Provider<int?> {
  /// 偏差大到要提醒（超过 [otpSkewWarning]）时是偏差的毫秒数，否则为 null
  OtpClockSkewProvider._()
    : super(
        from: null,
        argument: null,
        retry: null,
        name: r'otpClockSkewProvider',
        isAutoDispose: true,
        dependencies: null,
        $allTransitiveDependencies: null,
      );

  @override
  String debugGetCreateSourceHash() => _$otpClockSkewHash();

  @$internal
  @override
  $ProviderElement<int?> $createElement($ProviderPointer pointer) => $ProviderElement(pointer);

  @override
  int? create(Ref ref) {
    return otpClockSkew(ref);
  }

  /// {@macro riverpod.override_with_value}
  Override overrideWithValue(int? value) {
    return $ProviderOverride(origin: this, providerOverride: $SyncValueProvider<int?>(value));
  }
}

String _$otpClockSkewHash() => r'7dbd1d66bfbaf0c139facfd6804353ceef9a195a';
