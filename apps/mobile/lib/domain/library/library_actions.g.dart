// GENERATED CODE - DO NOT MODIFY BY HAND

part of 'library_actions.dart';

// **************************************************************************
// RiverpodGenerator
// **************************************************************************

// GENERATED CODE - DO NOT MODIFY BY HAND
// ignore_for_file: type=lint, type=warning
/// 一直留着：操作里有 await，之后还要用 ref（自动销毁的话，读完就没了）

@ProviderFor(libraryActions)
final libraryActionsProvider = LibraryActionsFamily._();

/// 一直留着：操作里有 await，之后还要用 ref（自动销毁的话，读完就没了）

final class LibraryActionsProvider extends $FunctionalProvider<LibraryActions, LibraryActions, LibraryActions>
    with $Provider<LibraryActions> {
  /// 一直留着：操作里有 await，之后还要用 ref（自动销毁的话，读完就没了）
  LibraryActionsProvider._({required LibraryActionsFamily super.from, required Space super.argument})
    : super(
        retry: null,
        name: r'libraryActionsProvider',
        isAutoDispose: false,
        dependencies: null,
        $allTransitiveDependencies: null,
      );

  @override
  String debugGetCreateSourceHash() => _$libraryActionsHash();

  @override
  String toString() {
    return r'libraryActionsProvider'
        ''
        '($argument)';
  }

  @$internal
  @override
  $ProviderElement<LibraryActions> $createElement($ProviderPointer pointer) => $ProviderElement(pointer);

  @override
  LibraryActions create(Ref ref) {
    final argument = this.argument as Space;
    return libraryActions(ref, argument);
  }

  /// {@macro riverpod.override_with_value}
  Override overrideWithValue(LibraryActions value) {
    return $ProviderOverride(origin: this, providerOverride: $SyncValueProvider<LibraryActions>(value));
  }

  @override
  bool operator ==(Object other) {
    return other is LibraryActionsProvider && other.argument == argument;
  }

  @override
  int get hashCode {
    return argument.hashCode;
  }
}

String _$libraryActionsHash() => r'7a9b0d46d2481b2e4368e4695c30377b29fdbfdd';

/// 一直留着：操作里有 await，之后还要用 ref（自动销毁的话，读完就没了）

final class LibraryActionsFamily extends $Family with $FunctionalFamilyOverride<LibraryActions, Space> {
  LibraryActionsFamily._()
    : super(
        retry: null,
        name: r'libraryActionsProvider',
        dependencies: null,
        $allTransitiveDependencies: null,
        isAutoDispose: false,
      );

  /// 一直留着：操作里有 await，之后还要用 ref（自动销毁的话，读完就没了）

  LibraryActionsProvider call(Space space) => LibraryActionsProvider._(argument: space, from: this);

  @override
  String toString() => r'libraryActionsProvider';
}

/// 被服务端拒绝的条目是不是新建、从没存上的：按钮叫「丢弃」还是「放弃改动」（D37）

@ProviderFor(neverSaved)
final neverSavedProvider = NeverSavedFamily._();

/// 被服务端拒绝的条目是不是新建、从没存上的：按钮叫「丢弃」还是「放弃改动」（D37）

final class NeverSavedProvider extends $FunctionalProvider<AsyncValue<bool>, bool, FutureOr<bool>>
    with $FutureModifier<bool>, $FutureProvider<bool> {
  /// 被服务端拒绝的条目是不是新建、从没存上的：按钮叫「丢弃」还是「放弃改动」（D37）
  NeverSavedProvider._({required NeverSavedFamily super.from, required (Space, String, {bool folder}) super.argument})
    : super(
        retry: null,
        name: r'neverSavedProvider',
        isAutoDispose: true,
        dependencies: null,
        $allTransitiveDependencies: null,
      );

  @override
  String debugGetCreateSourceHash() => _$neverSavedHash();

  @override
  String toString() {
    return r'neverSavedProvider'
        ''
        '$argument';
  }

  @$internal
  @override
  $FutureProviderElement<bool> $createElement($ProviderPointer pointer) => $FutureProviderElement(pointer);

  @override
  FutureOr<bool> create(Ref ref) {
    final argument = this.argument as (Space, String, {bool folder});
    return neverSaved(ref, argument.$1, argument.$2, folder: argument.folder);
  }

  @override
  bool operator ==(Object other) {
    return other is NeverSavedProvider && other.argument == argument;
  }

  @override
  int get hashCode {
    return argument.hashCode;
  }
}

String _$neverSavedHash() => r'11945dc1c9a516ea8acda6e7fe96d8e4abcf797b';

/// 被服务端拒绝的条目是不是新建、从没存上的：按钮叫「丢弃」还是「放弃改动」（D37）

final class NeverSavedFamily extends $Family
    with $FunctionalFamilyOverride<FutureOr<bool>, (Space, String, {bool folder})> {
  NeverSavedFamily._()
    : super(
        retry: null,
        name: r'neverSavedProvider',
        dependencies: null,
        $allTransitiveDependencies: null,
        isAutoDispose: true,
      );

  /// 被服务端拒绝的条目是不是新建、从没存上的：按钮叫「丢弃」还是「放弃改动」（D37）

  NeverSavedProvider call(Space space, String id, {required bool folder}) =>
      NeverSavedProvider._(argument: (space, id, folder: folder), from: this);

  @override
  String toString() => r'neverSavedProvider';
}
