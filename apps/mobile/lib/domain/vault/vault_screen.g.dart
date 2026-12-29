// GENERATED CODE - DO NOT MODIFY BY HAND

part of 'vault_screen.dart';

// **************************************************************************
// RiverpodGenerator
// **************************************************************************

// GENERATED CODE - DO NOT MODIFY BY HAND
// ignore_for_file: type=lint, type=warning
/// 路由以外显示着私密内容：接收分享时选了存进私密笔记本（M12 阶段 6，receive_page.dart），页面上有私密笔记本的文件夹名。
/// 和私密页面一样保护（截屏保护、无障碍敏感、遮罩、进入前的无障碍检查）

@ProviderFor(PrivateContentShown)
final privateContentShownProvider = PrivateContentShownProvider._();

/// 路由以外显示着私密内容：接收分享时选了存进私密笔记本（M12 阶段 6，receive_page.dart），页面上有私密笔记本的文件夹名。
/// 和私密页面一样保护（截屏保护、无障碍敏感、遮罩、进入前的无障碍检查）
final class PrivateContentShownProvider extends $NotifierProvider<PrivateContentShown, bool> {
  /// 路由以外显示着私密内容：接收分享时选了存进私密笔记本（M12 阶段 6，receive_page.dart），页面上有私密笔记本的文件夹名。
  /// 和私密页面一样保护（截屏保护、无障碍敏感、遮罩、进入前的无障碍检查）
  PrivateContentShownProvider._()
    : super(
        from: null,
        argument: null,
        retry: null,
        name: r'privateContentShownProvider',
        isAutoDispose: false,
        dependencies: null,
        $allTransitiveDependencies: null,
      );

  @override
  String debugGetCreateSourceHash() => _$privateContentShownHash();

  @$internal
  @override
  PrivateContentShown create() => PrivateContentShown();

  /// {@macro riverpod.override_with_value}
  Override overrideWithValue(bool value) {
    return $ProviderOverride(origin: this, providerOverride: $SyncValueProvider<bool>(value));
  }
}

String _$privateContentShownHash() => r'2d997f76ededf833569d30a16f0bbb09f0b0169f';

/// 路由以外显示着私密内容：接收分享时选了存进私密笔记本（M12 阶段 6，receive_page.dart），页面上有私密笔记本的文件夹名。
/// 和私密页面一样保护（截屏保护、无障碍敏感、遮罩、进入前的无障碍检查）

abstract class _$PrivateContentShown extends $Notifier<bool> {
  bool build();
  @$mustCallSuper
  @override
  WhenComplete runBuild() {
    final ref = this.ref as $Ref<bool, bool>;
    final element = ref.element as $ClassProviderElement<AnyNotifier<bool, bool>, bool, Object?, Object?>;
    return element.handleCreate(ref, build);
  }
}

@ProviderFor(VaultScreen)
final vaultScreenProvider = VaultScreenProvider._();

final class VaultScreenProvider extends $NotifierProvider<VaultScreen, VaultScreenState> {
  VaultScreenProvider._()
    : super(
        from: null,
        argument: null,
        retry: null,
        name: r'vaultScreenProvider',
        isAutoDispose: false,
        dependencies: null,
        $allTransitiveDependencies: null,
      );

  @override
  String debugGetCreateSourceHash() => _$vaultScreenHash();

  @$internal
  @override
  VaultScreen create() => VaultScreen();

  /// {@macro riverpod.override_with_value}
  Override overrideWithValue(VaultScreenState value) {
    return $ProviderOverride(origin: this, providerOverride: $SyncValueProvider<VaultScreenState>(value));
  }
}

String _$vaultScreenHash() => r'6b1e97509b7f1069292b1dfa44d8a6011b8bd8bc';

abstract class _$VaultScreen extends $Notifier<VaultScreenState> {
  VaultScreenState build();
  @$mustCallSuper
  @override
  WhenComplete runBuild() {
    final ref = this.ref as $Ref<VaultScreenState, VaultScreenState>;
    final element =
        ref.element
            as $ClassProviderElement<
              AnyNotifier<VaultScreenState, VaultScreenState>,
              VaultScreenState,
              Object?,
              Object?
            >;
    return element.handleCreate(ref, build);
  }
}
