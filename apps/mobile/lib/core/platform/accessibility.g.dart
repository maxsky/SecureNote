// GENERATED CODE - DO NOT MODIFY BY HAND

part of 'accessibility.dart';

// **************************************************************************
// RiverpodGenerator
// **************************************************************************

// GENERATED CODE - DO NOT MODIFY BY HAND
// ignore_for_file: type=lint, type=warning

@ProviderFor(accessibilityPlatform)
final accessibilityPlatformProvider = AccessibilityPlatformProvider._();

final class AccessibilityPlatformProvider
    extends $FunctionalProvider<AccessibilityPlatform, AccessibilityPlatform, AccessibilityPlatform>
    with $Provider<AccessibilityPlatform> {
  AccessibilityPlatformProvider._()
    : super(
        from: null,
        argument: null,
        retry: null,
        name: r'accessibilityPlatformProvider',
        isAutoDispose: false,
        dependencies: null,
        $allTransitiveDependencies: null,
      );

  @override
  String debugGetCreateSourceHash() => _$accessibilityPlatformHash();

  @$internal
  @override
  $ProviderElement<AccessibilityPlatform> $createElement($ProviderPointer pointer) => $ProviderElement(pointer);

  @override
  AccessibilityPlatform create(Ref ref) {
    return accessibilityPlatform(ref);
  }

  /// {@macro riverpod.override_with_value}
  Override overrideWithValue(AccessibilityPlatform value) {
    return $ProviderOverride(origin: this, providerOverride: $SyncValueProvider<AccessibilityPlatform>(value));
  }
}

String _$accessibilityPlatformHash() => r'6cfa9df31d225689693957bdbb1aac4ea2c9eb6a';
