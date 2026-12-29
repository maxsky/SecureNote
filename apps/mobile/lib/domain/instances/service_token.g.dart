// GENERATED CODE - DO NOT MODIFY BY HAND

part of 'service_token.dart';

// **************************************************************************
// RiverpodGenerator
// **************************************************************************

// GENERATED CODE - DO NOT MODIFY BY HAND
// ignore_for_file: type=lint, type=warning

@ProviderFor(serviceTokenUpdater)
final serviceTokenUpdaterProvider = ServiceTokenUpdaterProvider._();

final class ServiceTokenUpdaterProvider
    extends $FunctionalProvider<ServiceTokenUpdater, ServiceTokenUpdater, ServiceTokenUpdater>
    with $Provider<ServiceTokenUpdater> {
  ServiceTokenUpdaterProvider._()
    : super(
        from: null,
        argument: null,
        retry: null,
        name: r'serviceTokenUpdaterProvider',
        isAutoDispose: false,
        dependencies: null,
        $allTransitiveDependencies: null,
      );

  @override
  String debugGetCreateSourceHash() => _$serviceTokenUpdaterHash();

  @$internal
  @override
  $ProviderElement<ServiceTokenUpdater> $createElement($ProviderPointer pointer) => $ProviderElement(pointer);

  @override
  ServiceTokenUpdater create(Ref ref) {
    return serviceTokenUpdater(ref);
  }

  /// {@macro riverpod.override_with_value}
  Override overrideWithValue(ServiceTokenUpdater value) {
    return $ProviderOverride(origin: this, providerOverride: $SyncValueProvider<ServiceTokenUpdater>(value));
  }
}

String _$serviceTokenUpdaterHash() => r'df6102bbb9315aa67ce04208085a817c1e4e76df';
