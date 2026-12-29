// GENERATED CODE - DO NOT MODIFY BY HAND

part of 'library_providers.dart';

// **************************************************************************
// RiverpodGenerator
// **************************************************************************

// GENERATED CODE - DO NOT MODIFY BY HAND
// ignore_for_file: type=lint, type=warning

@ProviderFor(nameCollator)
final nameCollatorProvider = NameCollatorProvider._();

final class NameCollatorProvider extends $FunctionalProvider<NameCollator, NameCollator, NameCollator>
    with $Provider<NameCollator> {
  NameCollatorProvider._()
    : super(
        from: null,
        argument: null,
        retry: null,
        name: r'nameCollatorProvider',
        isAutoDispose: false,
        dependencies: null,
        $allTransitiveDependencies: null,
      );

  @override
  String debugGetCreateSourceHash() => _$nameCollatorHash();

  @$internal
  @override
  $ProviderElement<NameCollator> $createElement($ProviderPointer pointer) => $ProviderElement(pointer);

  @override
  NameCollator create(Ref ref) {
    return nameCollator(ref);
  }

  /// {@macro riverpod.override_with_value}
  Override overrideWithValue(NameCollator value) {
    return $ProviderOverride(origin: this, providerOverride: $SyncValueProvider<NameCollator>(value));
  }
}

String _$nameCollatorHash() => r'06b37759ca9d185535d953eb7aefd274d68b6360';

/// 当前实例的排序方式、默认笔记类型

@ProviderFor(libraryPreferences)
final libraryPreferencesProvider = LibraryPreferencesProvider._();

/// 当前实例的排序方式、默认笔记类型

final class LibraryPreferencesProvider
    extends $FunctionalProvider<LibraryPreferences, LibraryPreferences, LibraryPreferences>
    with $Provider<LibraryPreferences> {
  /// 当前实例的排序方式、默认笔记类型
  LibraryPreferencesProvider._()
    : super(
        from: null,
        argument: null,
        retry: null,
        name: r'libraryPreferencesProvider',
        isAutoDispose: true,
        dependencies: null,
        $allTransitiveDependencies: null,
      );

  @override
  String debugGetCreateSourceHash() => _$libraryPreferencesHash();

  @$internal
  @override
  $ProviderElement<LibraryPreferences> $createElement($ProviderPointer pointer) => $ProviderElement(pointer);

  @override
  LibraryPreferences create(Ref ref) {
    return libraryPreferences(ref);
  }

  /// {@macro riverpod.override_with_value}
  Override overrideWithValue(LibraryPreferences value) {
    return $ProviderOverride(origin: this, providerOverride: $SyncValueProvider<LibraryPreferences>(value));
  }
}

String _$libraryPreferencesHash() => r'b333a23841fea871816f1437b615d7d539ae2f8a';

/// 界面上的时间怎么写：跟偏好 time_display 按本地时间或 UTC（core/ui/time_format.dart）。切换后用到它的页面跟着重画

@ProviderFor(timeFormat)
final timeFormatProvider = TimeFormatProvider._();

/// 界面上的时间怎么写：跟偏好 time_display 按本地时间或 UTC（core/ui/time_format.dart）。切换后用到它的页面跟着重画

final class TimeFormatProvider extends $FunctionalProvider<TimeFormat, TimeFormat, TimeFormat>
    with $Provider<TimeFormat> {
  /// 界面上的时间怎么写：跟偏好 time_display 按本地时间或 UTC（core/ui/time_format.dart）。切换后用到它的页面跟着重画
  TimeFormatProvider._()
    : super(
        from: null,
        argument: null,
        retry: null,
        name: r'timeFormatProvider',
        isAutoDispose: true,
        dependencies: null,
        $allTransitiveDependencies: null,
      );

  @override
  String debugGetCreateSourceHash() => _$timeFormatHash();

  @$internal
  @override
  $ProviderElement<TimeFormat> $createElement($ProviderPointer pointer) => $ProviderElement(pointer);

  @override
  TimeFormat create(Ref ref) {
    return timeFormat(ref);
  }

  /// {@macro riverpod.override_with_value}
  Override overrideWithValue(TimeFormat value) {
    return $ProviderOverride(origin: this, providerOverride: $SyncValueProvider<TimeFormat>(value));
  }
}

String _$timeFormatHash() => r'a881b45ef3ec60ed54fd2d63a98fccf66fd16184';

/// 当前实例的文件夹树（只有还在树上的）。没有当前实例（或者私密笔记本上着锁）时为 null

@ProviderFor(folderTree)
final folderTreeProvider = FolderTreeFamily._();

/// 当前实例的文件夹树（只有还在树上的）。没有当前实例（或者私密笔记本上着锁）时为 null

final class FolderTreeProvider extends $FunctionalProvider<AsyncValue<FolderTree?>, FolderTree?, Stream<FolderTree?>>
    with $FutureModifier<FolderTree?>, $StreamProvider<FolderTree?> {
  /// 当前实例的文件夹树（只有还在树上的）。没有当前实例（或者私密笔记本上着锁）时为 null
  FolderTreeProvider._({required FolderTreeFamily super.from, required Space super.argument})
    : super(
        retry: null,
        name: r'folderTreeProvider',
        isAutoDispose: true,
        dependencies: null,
        $allTransitiveDependencies: null,
      );

  @override
  String debugGetCreateSourceHash() => _$folderTreeHash();

  @override
  String toString() {
    return r'folderTreeProvider'
        ''
        '($argument)';
  }

  @$internal
  @override
  $StreamProviderElement<FolderTree?> $createElement($ProviderPointer pointer) => $StreamProviderElement(pointer);

  @override
  Stream<FolderTree?> create(Ref ref) {
    final argument = this.argument as Space;
    return folderTree(ref, argument);
  }

  @override
  bool operator ==(Object other) {
    return other is FolderTreeProvider && other.argument == argument;
  }

  @override
  int get hashCode {
    return argument.hashCode;
  }
}

String _$folderTreeHash() => r'1ca670060105eb5b323bfcbc4559649000d1db7d';

/// 当前实例的文件夹树（只有还在树上的）。没有当前实例（或者私密笔记本上着锁）时为 null

final class FolderTreeFamily extends $Family with $FunctionalFamilyOverride<Stream<FolderTree?>, Space> {
  FolderTreeFamily._()
    : super(
        retry: null,
        name: r'folderTreeProvider',
        dependencies: null,
        $allTransitiveDependencies: null,
        isAutoDispose: true,
      );

  /// 当前实例的文件夹树（只有还在树上的）。没有当前实例（或者私密笔记本上着锁）时为 null

  FolderTreeProvider call(Space space) => FolderTreeProvider._(argument: space, from: this);

  @override
  String toString() => r'folderTreeProvider';
}

/// 一个列表显示多少篇。滚到底时加一页。[list] 里带着空间（`vault:notes:…`）

@ProviderFor(ListLimit)
final listLimitProvider = ListLimitFamily._();

/// 一个列表显示多少篇。滚到底时加一页。[list] 里带着空间（`vault:notes:…`）
final class ListLimitProvider extends $NotifierProvider<ListLimit, int> {
  /// 一个列表显示多少篇。滚到底时加一页。[list] 里带着空间（`vault:notes:…`）
  ListLimitProvider._({required ListLimitFamily super.from, required String super.argument})
    : super(
        retry: null,
        name: r'listLimitProvider',
        isAutoDispose: true,
        dependencies: null,
        $allTransitiveDependencies: null,
      );

  @override
  String debugGetCreateSourceHash() => _$listLimitHash();

  @override
  String toString() {
    return r'listLimitProvider'
        ''
        '($argument)';
  }

  @$internal
  @override
  ListLimit create() => ListLimit();

  /// {@macro riverpod.override_with_value}
  Override overrideWithValue(int value) {
    return $ProviderOverride(origin: this, providerOverride: $SyncValueProvider<int>(value));
  }

  @override
  bool operator ==(Object other) {
    return other is ListLimitProvider && other.argument == argument;
  }

  @override
  int get hashCode {
    return argument.hashCode;
  }
}

String _$listLimitHash() => r'6ff8e38e8498cce1dbe0be456a146d5063f684a9';

/// 一个列表显示多少篇。滚到底时加一页。[list] 里带着空间（`vault:notes:…`）

final class ListLimitFamily extends $Family with $ClassFamilyOverride<ListLimit, int, int, int, String> {
  ListLimitFamily._()
    : super(
        retry: null,
        name: r'listLimitProvider',
        dependencies: null,
        $allTransitiveDependencies: null,
        isAutoDispose: true,
      );

  /// 一个列表显示多少篇。滚到底时加一页。[list] 里带着空间（`vault:notes:…`）

  ListLimitProvider call(String list) => ListLimitProvider._(argument: list, from: this);

  @override
  String toString() => r'listLimitProvider';
}

/// 一个列表显示多少篇。滚到底时加一页。[list] 里带着空间（`vault:notes:…`）

abstract class _$ListLimit extends $Notifier<int> {
  late final _$args = ref.$arg as String;
  String get list => _$args;

  int build(String list);
  @$mustCallSuper
  @override
  WhenComplete runBuild() {
    final ref = this.ref as $Ref<int, int>;
    final element = ref.element as $ClassProviderElement<AnyNotifier<int, int>, int, Object?, Object?>;
    return element.handleCreate(ref, () => build(_$args));
  }
}

/// 「最新」，或者某个文件夹里的笔记（首页是最外层）。私密笔记本里没有「最新」

@ProviderFor(noteList)
final noteListProvider = NoteListFamily._();

/// 「最新」，或者某个文件夹里的笔记（首页是最外层）。私密笔记本里没有「最新」

final class NoteListProvider extends $FunctionalProvider<AsyncValue<NoteListView>, NoteListView, Stream<NoteListView>>
    with $FutureModifier<NoteListView>, $StreamProvider<NoteListView> {
  /// 「最新」，或者某个文件夹里的笔记（首页是最外层）。私密笔记本里没有「最新」
  NoteListProvider._({required NoteListFamily super.from, required (Space, NoteScope) super.argument})
    : super(
        retry: null,
        name: r'noteListProvider',
        isAutoDispose: true,
        dependencies: null,
        $allTransitiveDependencies: null,
      );

  @override
  String debugGetCreateSourceHash() => _$noteListHash();

  @override
  String toString() {
    return r'noteListProvider'
        ''
        '$argument';
  }

  @$internal
  @override
  $StreamProviderElement<NoteListView> $createElement($ProviderPointer pointer) => $StreamProviderElement(pointer);

  @override
  Stream<NoteListView> create(Ref ref) {
    final argument = this.argument as (Space, NoteScope);
    return noteList(ref, argument.$1, argument.$2);
  }

  @override
  bool operator ==(Object other) {
    return other is NoteListProvider && other.argument == argument;
  }

  @override
  int get hashCode {
    return argument.hashCode;
  }
}

String _$noteListHash() => r'1e1f6a729fc280b8eaeb84cfcf52d7ff4edf3dc2';

/// 「最新」，或者某个文件夹里的笔记（首页是最外层）。私密笔记本里没有「最新」

final class NoteListFamily extends $Family with $FunctionalFamilyOverride<Stream<NoteListView>, (Space, NoteScope)> {
  NoteListFamily._()
    : super(
        retry: null,
        name: r'noteListProvider',
        dependencies: null,
        $allTransitiveDependencies: null,
        isAutoDispose: true,
      );

  /// 「最新」，或者某个文件夹里的笔记（首页是最外层）。私密笔记本里没有「最新」

  NoteListProvider call(Space space, NoteScope scope) => NoteListProvider._(argument: (space, scope), from: this);

  @override
  String toString() => r'noteListProvider';
}

/// 回收站

@ProviderFor(trashList)
final trashListProvider = TrashListFamily._();

/// 回收站

final class TrashListProvider extends $FunctionalProvider<AsyncValue<TrashItems>, TrashItems, Stream<TrashItems>>
    with $FutureModifier<TrashItems>, $StreamProvider<TrashItems> {
  /// 回收站
  TrashListProvider._({required TrashListFamily super.from, required Space super.argument})
    : super(
        retry: null,
        name: r'trashListProvider',
        isAutoDispose: true,
        dependencies: null,
        $allTransitiveDependencies: null,
      );

  @override
  String debugGetCreateSourceHash() => _$trashListHash();

  @override
  String toString() {
    return r'trashListProvider'
        ''
        '($argument)';
  }

  @$internal
  @override
  $StreamProviderElement<TrashItems> $createElement($ProviderPointer pointer) => $StreamProviderElement(pointer);

  @override
  Stream<TrashItems> create(Ref ref) {
    final argument = this.argument as Space;
    return trashList(ref, argument);
  }

  @override
  bool operator ==(Object other) {
    return other is TrashListProvider && other.argument == argument;
  }

  @override
  int get hashCode {
    return argument.hashCode;
  }
}

String _$trashListHash() => r'fbb2a08c41b344983673c7ce5289f938b0df56b9';

/// 回收站

final class TrashListFamily extends $Family with $FunctionalFamilyOverride<Stream<TrashItems>, Space> {
  TrashListFamily._()
    : super(
        retry: null,
        name: r'trashListProvider',
        dependencies: null,
        $allTransitiveDependencies: null,
        isAutoDispose: true,
      );

  /// 回收站

  TrashListProvider call(Space space) => TrashListProvider._(argument: space, from: this);

  @override
  String toString() => r'trashListProvider';
}

/// 搜索结果（关键词已经去掉首尾空白，空的不查）。私密笔记本里搜标题和正文：正文逐篇解开，比完就丢（D43）

@ProviderFor(searchResults)
final searchResultsProvider = SearchResultsFamily._();

/// 搜索结果（关键词已经去掉首尾空白，空的不查）。私密笔记本里搜标题和正文：正文逐篇解开，比完就丢（D43）

final class SearchResultsProvider
    extends $FunctionalProvider<AsyncValue<NoteListView>, NoteListView, Stream<NoteListView>>
    with $FutureModifier<NoteListView>, $StreamProvider<NoteListView> {
  /// 搜索结果（关键词已经去掉首尾空白，空的不查）。私密笔记本里搜标题和正文：正文逐篇解开，比完就丢（D43）
  SearchResultsProvider._({required SearchResultsFamily super.from, required (Space, String) super.argument})
    : super(
        retry: null,
        name: r'searchResultsProvider',
        isAutoDispose: true,
        dependencies: null,
        $allTransitiveDependencies: null,
      );

  @override
  String debugGetCreateSourceHash() => _$searchResultsHash();

  @override
  String toString() {
    return r'searchResultsProvider'
        ''
        '$argument';
  }

  @$internal
  @override
  $StreamProviderElement<NoteListView> $createElement($ProviderPointer pointer) => $StreamProviderElement(pointer);

  @override
  Stream<NoteListView> create(Ref ref) {
    final argument = this.argument as (Space, String);
    return searchResults(ref, argument.$1, argument.$2);
  }

  @override
  bool operator ==(Object other) {
    return other is SearchResultsProvider && other.argument == argument;
  }

  @override
  int get hashCode {
    return argument.hashCode;
  }
}

String _$searchResultsHash() => r'76002b17f5fba5a8d043ad1adf97a2488bebafbc';

/// 搜索结果（关键词已经去掉首尾空白，空的不查）。私密笔记本里搜标题和正文：正文逐篇解开，比完就丢（D43）

final class SearchResultsFamily extends $Family with $FunctionalFamilyOverride<Stream<NoteListView>, (Space, String)> {
  SearchResultsFamily._()
    : super(
        retry: null,
        name: r'searchResultsProvider',
        dependencies: null,
        $allTransitiveDependencies: null,
        isAutoDispose: true,
      );

  /// 搜索结果（关键词已经去掉首尾空白，空的不查）。私密笔记本里搜标题和正文：正文逐篇解开，比完就丢（D43）

  SearchResultsProvider call(Space space, String keyword) =>
      SearchResultsProvider._(argument: (space, keyword), from: this);

  @override
  String toString() => r'searchResultsProvider';
}

/// 还没看过的同步通知（冲突副本、另存为新笔记、在别处删了、被服务端拒绝；私密笔记本在别处重建过）。
/// 私密笔记本的通知里没有标题（界面解锁后自己解开）

@ProviderFor(syncNotices)
final syncNoticesProvider = SyncNoticesFamily._();

/// 还没看过的同步通知（冲突副本、另存为新笔记、在别处删了、被服务端拒绝；私密笔记本在别处重建过）。
/// 私密笔记本的通知里没有标题（界面解锁后自己解开）

final class SyncNoticesProvider
    extends $FunctionalProvider<AsyncValue<List<SyncNoticeRow>>, List<SyncNoticeRow>, Stream<List<SyncNoticeRow>>>
    with $FutureModifier<List<SyncNoticeRow>>, $StreamProvider<List<SyncNoticeRow>> {
  /// 还没看过的同步通知（冲突副本、另存为新笔记、在别处删了、被服务端拒绝；私密笔记本在别处重建过）。
  /// 私密笔记本的通知里没有标题（界面解锁后自己解开）
  SyncNoticesProvider._({required SyncNoticesFamily super.from, required Space super.argument})
    : super(
        retry: null,
        name: r'syncNoticesProvider',
        isAutoDispose: true,
        dependencies: null,
        $allTransitiveDependencies: null,
      );

  @override
  String debugGetCreateSourceHash() => _$syncNoticesHash();

  @override
  String toString() {
    return r'syncNoticesProvider'
        ''
        '($argument)';
  }

  @$internal
  @override
  $StreamProviderElement<List<SyncNoticeRow>> $createElement($ProviderPointer pointer) =>
      $StreamProviderElement(pointer);

  @override
  Stream<List<SyncNoticeRow>> create(Ref ref) {
    final argument = this.argument as Space;
    return syncNotices(ref, argument);
  }

  @override
  bool operator ==(Object other) {
    return other is SyncNoticesProvider && other.argument == argument;
  }

  @override
  int get hashCode {
    return argument.hashCode;
  }
}

String _$syncNoticesHash() => r'b06155a0132640a19cb20c0c1ee3baf7d3164fa3';

/// 还没看过的同步通知（冲突副本、另存为新笔记、在别处删了、被服务端拒绝；私密笔记本在别处重建过）。
/// 私密笔记本的通知里没有标题（界面解锁后自己解开）

final class SyncNoticesFamily extends $Family with $FunctionalFamilyOverride<Stream<List<SyncNoticeRow>>, Space> {
  SyncNoticesFamily._()
    : super(
        retry: null,
        name: r'syncNoticesProvider',
        dependencies: null,
        $allTransitiveDependencies: null,
        isAutoDispose: true,
      );

  /// 还没看过的同步通知（冲突副本、另存为新笔记、在别处删了、被服务端拒绝；私密笔记本在别处重建过）。
  /// 私密笔记本的通知里没有标题（界面解锁后自己解开）

  SyncNoticesProvider call(Space space) => SyncNoticesProvider._(argument: space, from: this);

  @override
  String toString() => r'syncNoticesProvider';
}

/// 被服务端拒绝、等着用户处理的条目（两边的 id 不会重复，不用分空间）

@ProviderFor(rejectedIds)
final rejectedIdsProvider = RejectedIdsProvider._();

/// 被服务端拒绝、等着用户处理的条目（两边的 id 不会重复，不用分空间）

final class RejectedIdsProvider extends $FunctionalProvider<AsyncValue<Set<String>>, Set<String>, Stream<Set<String>>>
    with $FutureModifier<Set<String>>, $StreamProvider<Set<String>> {
  /// 被服务端拒绝、等着用户处理的条目（两边的 id 不会重复，不用分空间）
  RejectedIdsProvider._()
    : super(
        from: null,
        argument: null,
        retry: null,
        name: r'rejectedIdsProvider',
        isAutoDispose: true,
        dependencies: null,
        $allTransitiveDependencies: null,
      );

  @override
  String debugGetCreateSourceHash() => _$rejectedIdsHash();

  @$internal
  @override
  $StreamProviderElement<Set<String>> $createElement($ProviderPointer pointer) => $StreamProviderElement(pointer);

  @override
  Stream<Set<String>> create(Ref ref) {
    return rejectedIds(ref);
  }
}

String _$rejectedIdsHash() => r'a40e4108a9d4192bba3f59e364742a4f54f046ea';

/// 普通区里服务端还没收到过的笔记（断网时新建、还没上传的，D46）：列表上按 uploadHold 标「离线，未上传」

@ProviderFor(unsentNoteIds)
final unsentNoteIdsProvider = UnsentNoteIdsProvider._();

/// 普通区里服务端还没收到过的笔记（断网时新建、还没上传的，D46）：列表上按 uploadHold 标「离线，未上传」

final class UnsentNoteIdsProvider extends $FunctionalProvider<AsyncValue<Set<String>>, Set<String>, Stream<Set<String>>>
    with $FutureModifier<Set<String>>, $StreamProvider<Set<String>> {
  /// 普通区里服务端还没收到过的笔记（断网时新建、还没上传的，D46）：列表上按 uploadHold 标「离线，未上传」
  UnsentNoteIdsProvider._()
    : super(
        from: null,
        argument: null,
        retry: null,
        name: r'unsentNoteIdsProvider',
        isAutoDispose: true,
        dependencies: null,
        $allTransitiveDependencies: null,
      );

  @override
  String debugGetCreateSourceHash() => _$unsentNoteIdsHash();

  @$internal
  @override
  $StreamProviderElement<Set<String>> $createElement($ProviderPointer pointer) => $StreamProviderElement(pointer);

  @override
  Stream<Set<String>> create(Ref ref) {
    return unsentNoteIds(ref);
  }
}

String _$unsentNoteIdsHash() => r'567f05440ec0faf5de0dcc202bd2791777248697';

/// 还没推上去的改动有几条

@ProviderFor(pendingCount)
final pendingCountProvider = PendingCountProvider._();

/// 还没推上去的改动有几条

final class PendingCountProvider extends $FunctionalProvider<AsyncValue<int>, int, Stream<int>>
    with $FutureModifier<int>, $StreamProvider<int> {
  /// 还没推上去的改动有几条
  PendingCountProvider._()
    : super(
        from: null,
        argument: null,
        retry: null,
        name: r'pendingCountProvider',
        isAutoDispose: true,
        dependencies: null,
        $allTransitiveDependencies: null,
      );

  @override
  String debugGetCreateSourceHash() => _$pendingCountHash();

  @$internal
  @override
  $StreamProviderElement<int> $createElement($ProviderPointer pointer) => $StreamProviderElement(pointer);

  @override
  Stream<int> create(Ref ref) {
    return pendingCount(ref);
  }
}

String _$pendingCountHash() => r'7f8bc9729e875ff65486feb6584b227fd889d94c';

/// 一篇笔记的元数据（笔记页用）。私密笔记本里的解不开时为 null

@ProviderFor(noteRow)
final noteRowProvider = NoteRowFamily._();

/// 一篇笔记的元数据（笔记页用）。私密笔记本里的解不开时为 null

final class NoteRowProvider extends $FunctionalProvider<AsyncValue<NoteRow?>, NoteRow?, Stream<NoteRow?>>
    with $FutureModifier<NoteRow?>, $StreamProvider<NoteRow?> {
  /// 一篇笔记的元数据（笔记页用）。私密笔记本里的解不开时为 null
  NoteRowProvider._({required NoteRowFamily super.from, required (Space, String) super.argument})
    : super(
        retry: null,
        name: r'noteRowProvider',
        isAutoDispose: true,
        dependencies: null,
        $allTransitiveDependencies: null,
      );

  @override
  String debugGetCreateSourceHash() => _$noteRowHash();

  @override
  String toString() {
    return r'noteRowProvider'
        ''
        '$argument';
  }

  @$internal
  @override
  $StreamProviderElement<NoteRow?> $createElement($ProviderPointer pointer) => $StreamProviderElement(pointer);

  @override
  Stream<NoteRow?> create(Ref ref) {
    final argument = this.argument as (Space, String);
    return noteRow(ref, argument.$1, argument.$2);
  }

  @override
  bool operator ==(Object other) {
    return other is NoteRowProvider && other.argument == argument;
  }

  @override
  int get hashCode {
    return argument.hashCode;
  }
}

String _$noteRowHash() => r'a702c6870f25a5818d9cfd350d508a2946a1df46';

/// 一篇笔记的元数据（笔记页用）。私密笔记本里的解不开时为 null

final class NoteRowFamily extends $Family with $FunctionalFamilyOverride<Stream<NoteRow?>, (Space, String)> {
  NoteRowFamily._()
    : super(
        retry: null,
        name: r'noteRowProvider',
        dependencies: null,
        $allTransitiveDependencies: null,
        isAutoDispose: true,
      );

  /// 一篇笔记的元数据（笔记页用）。私密笔记本里的解不开时为 null

  NoteRowProvider call(Space space, String id) => NoteRowProvider._(argument: (space, id), from: this);

  @override
  String toString() => r'noteRowProvider';
}

/// 一篇笔记的正文。私密笔记本里的打开时才解开；解不开时 format 是 [vaultUndecryptableFormat]

@ProviderFor(noteContent)
final noteContentProvider = NoteContentFamily._();

/// 一篇笔记的正文。私密笔记本里的打开时才解开；解不开时 format 是 [vaultUndecryptableFormat]

final class NoteContentProvider
    extends $FunctionalProvider<AsyncValue<NoteContentRow?>, NoteContentRow?, Stream<NoteContentRow?>>
    with $FutureModifier<NoteContentRow?>, $StreamProvider<NoteContentRow?> {
  /// 一篇笔记的正文。私密笔记本里的打开时才解开；解不开时 format 是 [vaultUndecryptableFormat]
  NoteContentProvider._({required NoteContentFamily super.from, required (Space, String) super.argument})
    : super(
        retry: null,
        name: r'noteContentProvider',
        isAutoDispose: true,
        dependencies: null,
        $allTransitiveDependencies: null,
      );

  @override
  String debugGetCreateSourceHash() => _$noteContentHash();

  @override
  String toString() {
    return r'noteContentProvider'
        ''
        '$argument';
  }

  @$internal
  @override
  $StreamProviderElement<NoteContentRow?> $createElement($ProviderPointer pointer) => $StreamProviderElement(pointer);

  @override
  Stream<NoteContentRow?> create(Ref ref) {
    final argument = this.argument as (Space, String);
    return noteContent(ref, argument.$1, argument.$2);
  }

  @override
  bool operator ==(Object other) {
    return other is NoteContentProvider && other.argument == argument;
  }

  @override
  int get hashCode {
    return argument.hashCode;
  }
}

String _$noteContentHash() => r'd505ecaaa97420ee2e5440d5c8cf6bd443fe9267';

/// 一篇笔记的正文。私密笔记本里的打开时才解开；解不开时 format 是 [vaultUndecryptableFormat]

final class NoteContentFamily extends $Family with $FunctionalFamilyOverride<Stream<NoteContentRow?>, (Space, String)> {
  NoteContentFamily._()
    : super(
        retry: null,
        name: r'noteContentProvider',
        dependencies: null,
        $allTransitiveDependencies: null,
        isAutoDispose: true,
      );

  /// 一篇笔记的正文。私密笔记本里的打开时才解开；解不开时 format 是 [vaultUndecryptableFormat]

  NoteContentProvider call(Space space, String id) => NoteContentProvider._(argument: (space, id), from: this);

  @override
  String toString() => r'noteContentProvider';
}
