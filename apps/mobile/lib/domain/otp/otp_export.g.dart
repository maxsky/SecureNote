// GENERATED CODE - DO NOT MODIFY BY HAND

part of 'otp_export.dart';

// **************************************************************************
// RiverpodGenerator
// **************************************************************************

// GENERATED CODE - DO NOT MODIFY BY HAND
// ignore_for_file: type=lint, type=warning

@ProviderFor(otpExporter)
final otpExporterProvider = OtpExporterProvider._();

final class OtpExporterProvider extends $FunctionalProvider<OtpExporter, OtpExporter, OtpExporter>
    with $Provider<OtpExporter> {
  OtpExporterProvider._()
    : super(
        from: null,
        argument: null,
        retry: null,
        name: r'otpExporterProvider',
        isAutoDispose: false,
        dependencies: null,
        $allTransitiveDependencies: null,
      );

  @override
  String debugGetCreateSourceHash() => _$otpExporterHash();

  @$internal
  @override
  $ProviderElement<OtpExporter> $createElement($ProviderPointer pointer) => $ProviderElement(pointer);

  @override
  OtpExporter create(Ref ref) {
    return otpExporter(ref);
  }

  /// {@macro riverpod.override_with_value}
  Override overrideWithValue(OtpExporter value) {
    return $ProviderOverride(origin: this, providerOverride: $SyncValueProvider<OtpExporter>(value));
  }
}

String _$otpExporterHash() => r'72dace067e0a662b450f903ea32ce12fcc1e3058';
