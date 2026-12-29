// GENERATED CODE - DO NOT MODIFY BY HAND

part of 'licenses_provider.dart';

// **************************************************************************
// RiverpodGenerator
// **************************************************************************

// GENERATED CODE - DO NOT MODIFY BY HAND
// ignore_for_file: type=lint, type=warning
/// 只读一次（几百个包，进出页面不用每次都重新收集）

@ProviderFor(licenseCatalog)
final licenseCatalogProvider = LicenseCatalogProvider._();

/// 只读一次（几百个包，进出页面不用每次都重新收集）

final class LicenseCatalogProvider
    extends $FunctionalProvider<AsyncValue<LicenseCatalog>, LicenseCatalog, FutureOr<LicenseCatalog>>
    with $FutureModifier<LicenseCatalog>, $FutureProvider<LicenseCatalog> {
  /// 只读一次（几百个包，进出页面不用每次都重新收集）
  LicenseCatalogProvider._()
    : super(
        from: null,
        argument: null,
        retry: null,
        name: r'licenseCatalogProvider',
        isAutoDispose: false,
        dependencies: null,
        $allTransitiveDependencies: null,
      );

  @override
  String debugGetCreateSourceHash() => _$licenseCatalogHash();

  @$internal
  @override
  $FutureProviderElement<LicenseCatalog> $createElement($ProviderPointer pointer) => $FutureProviderElement(pointer);

  @override
  FutureOr<LicenseCatalog> create(Ref ref) {
    return licenseCatalog(ref);
  }
}

String _$licenseCatalogHash() => r'14a19b529c941c164bfd72920bb7bc56ca4ca48e';
