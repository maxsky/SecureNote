// GENERATED CODE - DO NOT MODIFY BY HAND

part of 'trash_page.dart';

// **************************************************************************
// RiverpodGenerator
// **************************************************************************

// GENERATED CODE - DO NOT MODIFY BY HAND
// ignore_for_file: type=lint, type=warning
/// 回收站保留多少天（实例设置）。读不到时为 null

@ProviderFor(trashRetentionDays)
final trashRetentionDaysProvider = TrashRetentionDaysProvider._();

/// 回收站保留多少天（实例设置）。读不到时为 null

final class TrashRetentionDaysProvider extends $FunctionalProvider<AsyncValue<int?>, int?, FutureOr<int?>>
    with $FutureModifier<int?>, $FutureProvider<int?> {
  /// 回收站保留多少天（实例设置）。读不到时为 null
  TrashRetentionDaysProvider._()
    : super(
        from: null,
        argument: null,
        retry: null,
        name: r'trashRetentionDaysProvider',
        isAutoDispose: true,
        dependencies: null,
        $allTransitiveDependencies: null,
      );

  @override
  String debugGetCreateSourceHash() => _$trashRetentionDaysHash();

  @$internal
  @override
  $FutureProviderElement<int?> $createElement($ProviderPointer pointer) => $FutureProviderElement(pointer);

  @override
  FutureOr<int?> create(Ref ref) {
    return trashRetentionDays(ref);
  }
}

String _$trashRetentionDaysHash() => r'6e5c73c84192c610946f2acce451a83ec0c54f7c';
