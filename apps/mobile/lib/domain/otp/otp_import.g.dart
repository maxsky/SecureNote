// GENERATED CODE - DO NOT MODIFY BY HAND

part of 'otp_import.dart';

// **************************************************************************
// RiverpodGenerator
// **************************************************************************

// GENERATED CODE - DO NOT MODIFY BY HAND
// ignore_for_file: type=lint, type=warning
/// 一次导入。离开导入页（销毁）时 OTPWard 那边丢掉还没写进本地库的

@ProviderFor(OtpImport)
final otpImportProvider = OtpImportProvider._();

/// 一次导入。离开导入页（销毁）时 OTPWard 那边丢掉还没写进本地库的
final class OtpImportProvider extends $NotifierProvider<OtpImport, OtpImportState> {
  /// 一次导入。离开导入页（销毁）时 OTPWard 那边丢掉还没写进本地库的
  OtpImportProvider._()
    : super(
        from: null,
        argument: null,
        retry: null,
        name: r'otpImportProvider',
        isAutoDispose: true,
        dependencies: null,
        $allTransitiveDependencies: null,
      );

  @override
  String debugGetCreateSourceHash() => _$otpImportHash();

  @$internal
  @override
  OtpImport create() => OtpImport();

  /// {@macro riverpod.override_with_value}
  Override overrideWithValue(OtpImportState value) {
    return $ProviderOverride(origin: this, providerOverride: $SyncValueProvider<OtpImportState>(value));
  }
}

String _$otpImportHash() => r'344b41eafbca6ceb5cb39684021c1e74922f8190';

/// 一次导入。离开导入页（销毁）时 OTPWard 那边丢掉还没写进本地库的

abstract class _$OtpImport extends $Notifier<OtpImportState> {
  OtpImportState build();
  @$mustCallSuper
  @override
  WhenComplete runBuild() {
    final ref = this.ref as $Ref<OtpImportState, OtpImportState>;
    final element =
        ref.element
            as $ClassProviderElement<AnyNotifier<OtpImportState, OtpImportState>, OtpImportState, Object?, Object?>;
    return element.handleCreate(ref, build);
  }
}
