// GENERATED CODE - DO NOT MODIFY BY HAND

part of 'preferences_page.dart';

// **************************************************************************
// RiverpodGenerator
// **************************************************************************

// GENERATED CODE - DO NOT MODIFY BY HAND
// ignore_for_file: type=lint, type=warning
/// 桌面上现在用的启动图标。部件测试里没有平台那一侧，当作默认的笔尖

@ProviderFor(currentAppIcon)
final currentAppIconProvider = CurrentAppIconProvider._();

/// 桌面上现在用的启动图标。部件测试里没有平台那一侧，当作默认的笔尖

final class CurrentAppIconProvider extends $FunctionalProvider<AsyncValue<AppIcon>, AppIcon, FutureOr<AppIcon>>
    with $FutureModifier<AppIcon>, $FutureProvider<AppIcon> {
  /// 桌面上现在用的启动图标。部件测试里没有平台那一侧，当作默认的笔尖
  CurrentAppIconProvider._()
    : super(
        from: null,
        argument: null,
        retry: null,
        name: r'currentAppIconProvider',
        isAutoDispose: true,
        dependencies: null,
        $allTransitiveDependencies: null,
      );

  @override
  String debugGetCreateSourceHash() => _$currentAppIconHash();

  @$internal
  @override
  $FutureProviderElement<AppIcon> $createElement($ProviderPointer pointer) => $FutureProviderElement(pointer);

  @override
  FutureOr<AppIcon> create(Ref ref) {
    return currentAppIcon(ref);
  }
}

String _$currentAppIconHash() => r'a76d83ab08b3765341943ee28bf3b2a82f61249e';

/// 启动图标的预览（按这台手机的图标形状裁好的 PNG）

@ProviderFor(appIconPreview)
final appIconPreviewProvider = AppIconPreviewFamily._();

/// 启动图标的预览（按这台手机的图标形状裁好的 PNG）

final class AppIconPreviewProvider extends $FunctionalProvider<AsyncValue<Uint8List?>, Uint8List?, FutureOr<Uint8List?>>
    with $FutureModifier<Uint8List?>, $FutureProvider<Uint8List?> {
  /// 启动图标的预览（按这台手机的图标形状裁好的 PNG）
  AppIconPreviewProvider._({required AppIconPreviewFamily super.from, required AppIcon super.argument})
    : super(
        retry: null,
        name: r'appIconPreviewProvider',
        isAutoDispose: true,
        dependencies: null,
        $allTransitiveDependencies: null,
      );

  @override
  String debugGetCreateSourceHash() => _$appIconPreviewHash();

  @override
  String toString() {
    return r'appIconPreviewProvider'
        ''
        '($argument)';
  }

  @$internal
  @override
  $FutureProviderElement<Uint8List?> $createElement($ProviderPointer pointer) => $FutureProviderElement(pointer);

  @override
  FutureOr<Uint8List?> create(Ref ref) {
    final argument = this.argument as AppIcon;
    return appIconPreview(ref, argument);
  }

  @override
  bool operator ==(Object other) {
    return other is AppIconPreviewProvider && other.argument == argument;
  }

  @override
  int get hashCode {
    return argument.hashCode;
  }
}

String _$appIconPreviewHash() => r'1a0ecee7fd77b6e2a6356dd684492a2af01172de';

/// 启动图标的预览（按这台手机的图标形状裁好的 PNG）

final class AppIconPreviewFamily extends $Family with $FunctionalFamilyOverride<FutureOr<Uint8List?>, AppIcon> {
  AppIconPreviewFamily._()
    : super(
        retry: null,
        name: r'appIconPreviewProvider',
        dependencies: null,
        $allTransitiveDependencies: null,
        isAutoDispose: true,
      );

  /// 启动图标的预览（按这台手机的图标形状裁好的 PNG）

  AppIconPreviewProvider call(AppIcon icon) => AppIconPreviewProvider._(argument: icon, from: this);

  @override
  String toString() => r'appIconPreviewProvider';
}
