// GENERATED CODE - DO NOT MODIFY BY HAND

part of 'recovery_file.dart';

// **************************************************************************
// RiverpodGenerator
// **************************************************************************

// GENERATED CODE - DO NOT MODIFY BY HAND
// ignore_for_file: type=lint, type=warning

@ProviderFor(textFileSaver)
final textFileSaverProvider = TextFileSaverProvider._();

final class TextFileSaverProvider extends $FunctionalProvider<TextFileSaver, TextFileSaver, TextFileSaver>
    with $Provider<TextFileSaver> {
  TextFileSaverProvider._()
    : super(
        from: null,
        argument: null,
        retry: null,
        name: r'textFileSaverProvider',
        isAutoDispose: false,
        dependencies: null,
        $allTransitiveDependencies: null,
      );

  @override
  String debugGetCreateSourceHash() => _$textFileSaverHash();

  @$internal
  @override
  $ProviderElement<TextFileSaver> $createElement($ProviderPointer pointer) => $ProviderElement(pointer);

  @override
  TextFileSaver create(Ref ref) {
    return textFileSaver(ref);
  }

  /// {@macro riverpod.override_with_value}
  Override overrideWithValue(TextFileSaver value) {
    return $ProviderOverride(origin: this, providerOverride: $SyncValueProvider<TextFileSaver>(value));
  }
}

String _$textFileSaverHash() => r'0dec3749252a3b87265b5439f174207bb5ae643c';
