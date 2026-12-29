// GENERATED CODE - DO NOT MODIFY BY HAND

part of 'system_share.dart';

// **************************************************************************
// RiverpodGenerator
// **************************************************************************

// GENERATED CODE - DO NOT MODIFY BY HAND
// ignore_for_file: type=lint, type=warning

@ProviderFor(systemShare)
final systemShareProvider = SystemShareProvider._();

final class SystemShareProvider extends $FunctionalProvider<SystemShare, SystemShare, SystemShare>
    with $Provider<SystemShare> {
  SystemShareProvider._()
    : super(
        from: null,
        argument: null,
        retry: null,
        name: r'systemShareProvider',
        isAutoDispose: false,
        dependencies: null,
        $allTransitiveDependencies: null,
      );

  @override
  String debugGetCreateSourceHash() => _$systemShareHash();

  @$internal
  @override
  $ProviderElement<SystemShare> $createElement($ProviderPointer pointer) => $ProviderElement(pointer);

  @override
  SystemShare create(Ref ref) {
    return systemShare(ref);
  }

  /// {@macro riverpod.override_with_value}
  Override overrideWithValue(SystemShare value) {
    return $ProviderOverride(origin: this, providerOverride: $SyncValueProvider<SystemShare>(value));
  }
}

String _$systemShareHash() => r'996e029fd0dde324ced22dccf3be4d60d138c981';
