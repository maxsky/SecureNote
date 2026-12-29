// GENERATED CODE - DO NOT MODIFY BY HAND

part of 'external_images.dart';

// **************************************************************************
// RiverpodGenerator
// **************************************************************************

// GENERATED CODE - DO NOT MODIFY BY HAND
// ignore_for_file: type=lint, type=warning
/// 回环服务要的外部图片。私密笔记在要、没有会话、连不上、实例取不到、给的不是图片时返回 null，编辑器显示「图片无法加载」

@ProviderFor(externalImageResolver)
final externalImageResolverProvider = ExternalImageResolverProvider._();

/// 回环服务要的外部图片。私密笔记在要、没有会话、连不上、实例取不到、给的不是图片时返回 null，编辑器显示「图片无法加载」

final class ExternalImageResolverProvider
    extends $FunctionalProvider<NoteExternalImageResolver, NoteExternalImageResolver, NoteExternalImageResolver>
    with $Provider<NoteExternalImageResolver> {
  /// 回环服务要的外部图片。私密笔记在要、没有会话、连不上、实例取不到、给的不是图片时返回 null，编辑器显示「图片无法加载」
  ExternalImageResolverProvider._()
    : super(
        from: null,
        argument: null,
        retry: null,
        name: r'externalImageResolverProvider',
        isAutoDispose: false,
        dependencies: null,
        $allTransitiveDependencies: null,
      );

  @override
  String debugGetCreateSourceHash() => _$externalImageResolverHash();

  @$internal
  @override
  $ProviderElement<NoteExternalImageResolver> $createElement($ProviderPointer pointer) => $ProviderElement(pointer);

  @override
  NoteExternalImageResolver create(Ref ref) {
    return externalImageResolver(ref);
  }

  /// {@macro riverpod.override_with_value}
  Override overrideWithValue(NoteExternalImageResolver value) {
    return $ProviderOverride(origin: this, providerOverride: $SyncValueProvider<NoteExternalImageResolver>(value));
  }
}

String _$externalImageResolverHash() => r'0de4cb98ba3cb2bcc00c00fd23fb6b2401c27e76';
