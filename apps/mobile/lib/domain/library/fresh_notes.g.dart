// GENERATED CODE - DO NOT MODIFY BY HAND

part of 'fresh_notes.dart';

// **************************************************************************
// RiverpodGenerator
// **************************************************************************

// GENERATED CODE - DO NOT MODIFY BY HAND
// ignore_for_file: type=lint, type=warning
/// 准备着的新笔记，按 id。编辑页离开时拿掉（写进本地库之后也拿掉）

@ProviderFor(FreshNotes)
final freshNotesProvider = FreshNotesProvider._();

/// 准备着的新笔记，按 id。编辑页离开时拿掉（写进本地库之后也拿掉）
final class FreshNotesProvider extends $NotifierProvider<FreshNotes, Map<String, FreshNote>> {
  /// 准备着的新笔记，按 id。编辑页离开时拿掉（写进本地库之后也拿掉）
  FreshNotesProvider._()
    : super(
        from: null,
        argument: null,
        retry: null,
        name: r'freshNotesProvider',
        isAutoDispose: false,
        dependencies: null,
        $allTransitiveDependencies: null,
      );

  @override
  String debugGetCreateSourceHash() => _$freshNotesHash();

  @$internal
  @override
  FreshNotes create() => FreshNotes();

  /// {@macro riverpod.override_with_value}
  Override overrideWithValue(Map<String, FreshNote> value) {
    return $ProviderOverride(origin: this, providerOverride: $SyncValueProvider<Map<String, FreshNote>>(value));
  }
}

String _$freshNotesHash() => r'ad2dec68533518ffa1e0cd223ac4cb4c0a95fca9';

/// 准备着的新笔记，按 id。编辑页离开时拿掉（写进本地库之后也拿掉）

abstract class _$FreshNotes extends $Notifier<Map<String, FreshNote>> {
  Map<String, FreshNote> build();
  @$mustCallSuper
  @override
  WhenComplete runBuild() {
    final ref = this.ref as $Ref<Map<String, FreshNote>, Map<String, FreshNote>>;
    final element =
        ref.element
            as $ClassProviderElement<
              AnyNotifier<Map<String, FreshNote>, Map<String, FreshNote>>,
              Map<String, FreshNote>,
              Object?,
              Object?
            >;
    return element.handleCreate(ref, build);
  }
}
