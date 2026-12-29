// GENERATED CODE - DO NOT MODIFY BY HAND

part of 'vault_attachments.dart';

// **************************************************************************
// RiverpodGenerator
// **************************************************************************

// GENERATED CODE - DO NOT MODIFY BY HAND
// ignore_for_file: type=lint, type=warning
/// 加密之前的暂存（缓存目录下的 vault-scratch/）：选择器给的明文先挪到这里，加密完就删。上锁、App 启动时整个清掉。
/// 部件测试里换掉

@ProviderFor(vaultScratchDir)
final vaultScratchDirProvider = VaultScratchDirProvider._();

/// 加密之前的暂存（缓存目录下的 vault-scratch/）：选择器给的明文先挪到这里，加密完就删。上锁、App 启动时整个清掉。
/// 部件测试里换掉

final class VaultScratchDirProvider extends $FunctionalProvider<AsyncValue<Directory>, Directory, FutureOr<Directory>>
    with $FutureModifier<Directory>, $FutureProvider<Directory> {
  /// 加密之前的暂存（缓存目录下的 vault-scratch/）：选择器给的明文先挪到这里，加密完就删。上锁、App 启动时整个清掉。
  /// 部件测试里换掉
  VaultScratchDirProvider._()
    : super(
        from: null,
        argument: null,
        retry: null,
        name: r'vaultScratchDirProvider',
        isAutoDispose: false,
        dependencies: null,
        $allTransitiveDependencies: null,
      );

  @override
  String debugGetCreateSourceHash() => _$vaultScratchDirHash();

  @$internal
  @override
  $FutureProviderElement<Directory> $createElement($ProviderPointer pointer) => $FutureProviderElement(pointer);

  @override
  FutureOr<Directory> create(Ref ref) {
    return vaultScratchDir(ref);
  }
}

String _$vaultScratchDirHash() => r'3aa690c8d7a9ae67cb133e8495fb033c6a89462c';
