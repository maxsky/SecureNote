// GENERATED CODE - DO NOT MODIFY BY HAND

part of 'window_guard.dart';

// **************************************************************************
// RiverpodGenerator
// **************************************************************************

// GENERATED CODE - DO NOT MODIFY BY HAND
// ignore_for_file: type=lint, type=warning

@ProviderFor(windowPlatform)
final windowPlatformProvider = WindowPlatformProvider._();

final class WindowPlatformProvider extends $FunctionalProvider<WindowPlatform, WindowPlatform, WindowPlatform>
    with $Provider<WindowPlatform> {
  WindowPlatformProvider._()
    : super(
        from: null,
        argument: null,
        retry: null,
        name: r'windowPlatformProvider',
        isAutoDispose: false,
        dependencies: null,
        $allTransitiveDependencies: null,
      );

  @override
  String debugGetCreateSourceHash() => _$windowPlatformHash();

  @$internal
  @override
  $ProviderElement<WindowPlatform> $createElement($ProviderPointer pointer) => $ProviderElement(pointer);

  @override
  WindowPlatform create(Ref ref) {
    return windowPlatform(ref);
  }

  /// {@macro riverpod.override_with_value}
  Override overrideWithValue(WindowPlatform value) {
    return $ProviderOverride(origin: this, providerOverride: $SyncValueProvider<WindowPlatform>(value));
  }
}

String _$windowPlatformHash() => r'153c25b32ce02195072ea3d8437ec03d8a685a8b';
