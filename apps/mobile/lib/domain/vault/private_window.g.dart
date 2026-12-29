// GENERATED CODE - DO NOT MODIFY BY HAND

part of 'private_window.dart';

// **************************************************************************
// RiverpodGenerator
// **************************************************************************

// GENERATED CODE - DO NOT MODIFY BY HAND
// ignore_for_file: type=lint, type=warning

@ProviderFor(PrivateWindow)
final privateWindowProvider = PrivateWindowProvider._();

final class PrivateWindowProvider extends $NotifierProvider<PrivateWindow, PrivateWindowState> {
  PrivateWindowProvider._()
    : super(
        from: null,
        argument: null,
        retry: null,
        name: r'privateWindowProvider',
        isAutoDispose: false,
        dependencies: null,
        $allTransitiveDependencies: null,
      );

  @override
  String debugGetCreateSourceHash() => _$privateWindowHash();

  @$internal
  @override
  PrivateWindow create() => PrivateWindow();

  /// {@macro riverpod.override_with_value}
  Override overrideWithValue(PrivateWindowState value) {
    return $ProviderOverride(origin: this, providerOverride: $SyncValueProvider<PrivateWindowState>(value));
  }
}

String _$privateWindowHash() => r'c45a8c4cfca6b0195f326b803eaf8598ef35385b';

abstract class _$PrivateWindow extends $Notifier<PrivateWindowState> {
  PrivateWindowState build();
  @$mustCallSuper
  @override
  WhenComplete runBuild() {
    final ref = this.ref as $Ref<PrivateWindowState, PrivateWindowState>;
    final element =
        ref.element
            as $ClassProviderElement<
              AnyNotifier<PrivateWindowState, PrivateWindowState>,
              PrivateWindowState,
              Object?,
              Object?
            >;
    return element.handleCreate(ref, build);
  }
}
