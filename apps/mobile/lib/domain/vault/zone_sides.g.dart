// GENERATED CODE - DO NOT MODIFY BY HAND

part of 'zone_sides.dart';

// **************************************************************************
// RiverpodGenerator
// **************************************************************************

// GENERATED CODE - DO NOT MODIFY BY HAND
// ignore_for_file: type=lint, type=warning

@ProviderFor(zoneMover)
final zoneMoverProvider = ZoneMoverProvider._();

final class ZoneMoverProvider extends $FunctionalProvider<ZoneMover, ZoneMover, ZoneMover> with $Provider<ZoneMover> {
  ZoneMoverProvider._()
    : super(
        from: null,
        argument: null,
        retry: null,
        name: r'zoneMoverProvider',
        isAutoDispose: false,
        dependencies: null,
        $allTransitiveDependencies: null,
      );

  @override
  String debugGetCreateSourceHash() => _$zoneMoverHash();

  @$internal
  @override
  $ProviderElement<ZoneMover> $createElement($ProviderPointer pointer) => $ProviderElement(pointer);

  @override
  ZoneMover create(Ref ref) {
    return zoneMover(ref);
  }

  /// {@macro riverpod.override_with_value}
  Override overrideWithValue(ZoneMover value) {
    return $ProviderOverride(origin: this, providerOverride: $SyncValueProvider<ZoneMover>(value));
  }
}

String _$zoneMoverHash() => r'a06c28b0996898f0c22e0e99ea83317ba28e40d2';
