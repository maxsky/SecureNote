// GENERATED CODE - DO NOT MODIFY BY HAND

part of 'a11y_gate.dart';

// **************************************************************************
// RiverpodGenerator
// **************************************************************************

// GENERATED CODE - DO NOT MODIFY BY HAND
// ignore_for_file: type=lint, type=warning

@ProviderFor(A11yGate)
final a11yGateProvider = A11yGateProvider._();

final class A11yGateProvider extends $NotifierProvider<A11yGate, A11yGateState> {
  A11yGateProvider._()
    : super(
        from: null,
        argument: null,
        retry: null,
        name: r'a11yGateProvider',
        isAutoDispose: false,
        dependencies: null,
        $allTransitiveDependencies: null,
      );

  @override
  String debugGetCreateSourceHash() => _$a11yGateHash();

  @$internal
  @override
  A11yGate create() => A11yGate();

  /// {@macro riverpod.override_with_value}
  Override overrideWithValue(A11yGateState value) {
    return $ProviderOverride(origin: this, providerOverride: $SyncValueProvider<A11yGateState>(value));
  }
}

String _$a11yGateHash() => r'a3944c26b17e7f1f115d2a570f3e5cc8c0500f29';

abstract class _$A11yGate extends $Notifier<A11yGateState> {
  A11yGateState build();
  @$mustCallSuper
  @override
  WhenComplete runBuild() {
    final ref = this.ref as $Ref<A11yGateState, A11yGateState>;
    final element =
        ref.element
            as $ClassProviderElement<AnyNotifier<A11yGateState, A11yGateState>, A11yGateState, Object?, Object?>;
    return element.handleCreate(ref, build);
  }
}
