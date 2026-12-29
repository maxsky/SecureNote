// GENERATED CODE - DO NOT MODIFY BY HAND

part of 'otp_session.dart';

// **************************************************************************
// RiverpodGenerator
// **************************************************************************

// GENERATED CODE - DO NOT MODIFY BY HAND
// ignore_for_file: type=lint, type=warning

@ProviderFor(OtpSession)
final otpSessionProvider = OtpSessionProvider._();

final class OtpSessionProvider extends $NotifierProvider<OtpSession, OtpSessionState> {
  OtpSessionProvider._()
    : super(
        from: null,
        argument: null,
        retry: null,
        name: r'otpSessionProvider',
        isAutoDispose: false,
        dependencies: null,
        $allTransitiveDependencies: null,
      );

  @override
  String debugGetCreateSourceHash() => _$otpSessionHash();

  @$internal
  @override
  OtpSession create() => OtpSession();

  /// {@macro riverpod.override_with_value}
  Override overrideWithValue(OtpSessionState value) {
    return $ProviderOverride(origin: this, providerOverride: $SyncValueProvider<OtpSessionState>(value));
  }
}

String _$otpSessionHash() => r'10caeb6a79582b8bcbc9586cf5f57d67439626d3';

abstract class _$OtpSession extends $Notifier<OtpSessionState> {
  OtpSessionState build();
  @$mustCallSuper
  @override
  WhenComplete runBuild() {
    final ref = this.ref as $Ref<OtpSessionState, OtpSessionState>;
    final element =
        ref.element
            as $ClassProviderElement<AnyNotifier<OtpSessionState, OtpSessionState>, OtpSessionState, Object?, Object?>;
    return element.handleCreate(ref, build);
  }
}

/// 离开 App、息屏之后多久验证码器上锁（D55）：立即（默认）、15 秒、30 秒、1 分钟、5 分钟。设置 · 验证码器里改，
/// 存在这台手机上。不是立即时，这段时间里根密钥还在锁定内存里

@ProviderFor(OtpLockAfter)
final otpLockAfterProvider = OtpLockAfterProvider._();

/// 离开 App、息屏之后多久验证码器上锁（D55）：立即（默认）、15 秒、30 秒、1 分钟、5 分钟。设置 · 验证码器里改，
/// 存在这台手机上。不是立即时，这段时间里根密钥还在锁定内存里
final class OtpLockAfterProvider extends $NotifierProvider<OtpLockAfter, int> {
  /// 离开 App、息屏之后多久验证码器上锁（D55）：立即（默认）、15 秒、30 秒、1 分钟、5 分钟。设置 · 验证码器里改，
  /// 存在这台手机上。不是立即时，这段时间里根密钥还在锁定内存里
  OtpLockAfterProvider._()
    : super(
        from: null,
        argument: null,
        retry: null,
        name: r'otpLockAfterProvider',
        isAutoDispose: false,
        dependencies: null,
        $allTransitiveDependencies: null,
      );

  @override
  String debugGetCreateSourceHash() => _$otpLockAfterHash();

  @$internal
  @override
  OtpLockAfter create() => OtpLockAfter();

  /// {@macro riverpod.override_with_value}
  Override overrideWithValue(int value) {
    return $ProviderOverride(origin: this, providerOverride: $SyncValueProvider<int>(value));
  }
}

String _$otpLockAfterHash() => r'd7d33b91f44ab69ebd246063c1250f4c86d568f0';

/// 离开 App、息屏之后多久验证码器上锁（D55）：立即（默认）、15 秒、30 秒、1 分钟、5 分钟。设置 · 验证码器里改，
/// 存在这台手机上。不是立即时，这段时间里根密钥还在锁定内存里

abstract class _$OtpLockAfter extends $Notifier<int> {
  int build();
  @$mustCallSuper
  @override
  WhenComplete runBuild() {
    final ref = this.ref as $Ref<int, int>;
    final element = ref.element as $ClassProviderElement<AnyNotifier<int, int>, int, Object?, Object?>;
    return element.handleCreate(ref, build);
  }
}
