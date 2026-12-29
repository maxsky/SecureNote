// GENERATED CODE - DO NOT MODIFY BY HAND

part of 'attachments.dart';

// **************************************************************************
// RiverpodGenerator
// **************************************************************************

// GENERATED CODE - DO NOT MODIFY BY HAND
// ignore_for_file: type=lint, type=warning
/// 选文件、取信息、交给系统打开。部件测试里换成假的

@ProviderFor(attachmentPlatform)
final attachmentPlatformProvider = AttachmentPlatformProvider._();

/// 选文件、取信息、交给系统打开。部件测试里换成假的

final class AttachmentPlatformProvider
    extends $FunctionalProvider<AttachmentPlatform, AttachmentPlatform, AttachmentPlatform>
    with $Provider<AttachmentPlatform> {
  /// 选文件、取信息、交给系统打开。部件测试里换成假的
  AttachmentPlatformProvider._()
    : super(
        from: null,
        argument: null,
        retry: null,
        name: r'attachmentPlatformProvider',
        isAutoDispose: false,
        dependencies: null,
        $allTransitiveDependencies: null,
      );

  @override
  String debugGetCreateSourceHash() => _$attachmentPlatformHash();

  @$internal
  @override
  $ProviderElement<AttachmentPlatform> $createElement($ProviderPointer pointer) => $ProviderElement(pointer);

  @override
  AttachmentPlatform create(Ref ref) {
    return attachmentPlatform(ref);
  }

  /// {@macro riverpod.override_with_value}
  Override overrideWithValue(AttachmentPlatform value) {
    return $ProviderOverride(origin: this, providerOverride: $SyncValueProvider<AttachmentPlatform>(value));
  }
}

String _$attachmentPlatformHash() => r'fdf1d6f7f2f6feddda0ecfd3d022ba829899238d';

/// 附件缓存的上限（设置里改），默认 1 GB

@ProviderFor(AttachmentCacheLimit)
final attachmentCacheLimitProvider = AttachmentCacheLimitProvider._();

/// 附件缓存的上限（设置里改），默认 1 GB
final class AttachmentCacheLimitProvider extends $NotifierProvider<AttachmentCacheLimit, int> {
  /// 附件缓存的上限（设置里改），默认 1 GB
  AttachmentCacheLimitProvider._()
    : super(
        from: null,
        argument: null,
        retry: null,
        name: r'attachmentCacheLimitProvider',
        isAutoDispose: false,
        dependencies: null,
        $allTransitiveDependencies: null,
      );

  @override
  String debugGetCreateSourceHash() => _$attachmentCacheLimitHash();

  @$internal
  @override
  AttachmentCacheLimit create() => AttachmentCacheLimit();

  /// {@macro riverpod.override_with_value}
  Override overrideWithValue(int value) {
    return $ProviderOverride(origin: this, providerOverride: $SyncValueProvider<int>(value));
  }
}

String _$attachmentCacheLimitHash() => r'2b7c39c140acb741653ff85c7d52ea6119cf2ab1';

/// 附件缓存的上限（设置里改），默认 1 GB

abstract class _$AttachmentCacheLimit extends $Notifier<int> {
  int build();
  @$mustCallSuper
  @override
  WhenComplete runBuild() {
    final ref = this.ref as $Ref<int, int>;
    final element = ref.element as $ClassProviderElement<AnyNotifier<int, int>, int, Object?, Object?>;
    return element.handleCreate(ref, build);
  }
}

/// Wi-Fi 下预先下载图片（设置里改），默认开

@ProviderFor(PrefetchImages)
final prefetchImagesProvider = PrefetchImagesProvider._();

/// Wi-Fi 下预先下载图片（设置里改），默认开
final class PrefetchImagesProvider extends $NotifierProvider<PrefetchImages, bool> {
  /// Wi-Fi 下预先下载图片（设置里改），默认开
  PrefetchImagesProvider._()
    : super(
        from: null,
        argument: null,
        retry: null,
        name: r'prefetchImagesProvider',
        isAutoDispose: false,
        dependencies: null,
        $allTransitiveDependencies: null,
      );

  @override
  String debugGetCreateSourceHash() => _$prefetchImagesHash();

  @$internal
  @override
  PrefetchImages create() => PrefetchImages();

  /// {@macro riverpod.override_with_value}
  Override overrideWithValue(bool value) {
    return $ProviderOverride(origin: this, providerOverride: $SyncValueProvider<bool>(value));
  }
}

String _$prefetchImagesHash() => r'25d9076545ca9c8aca73f49b478144e03db7f475';

/// Wi-Fi 下预先下载图片（设置里改），默认开

abstract class _$PrefetchImages extends $Notifier<bool> {
  bool build();
  @$mustCallSuper
  @override
  WhenComplete runBuild() {
    final ref = this.ref as $Ref<bool, bool>;
    final element = ref.element as $ClassProviderElement<AnyNotifier<bool, bool>, bool, Object?, Object?>;
    return element.handleCreate(ref, build);
  }
}

/// 当前实例的附件文件（实例目录的 files/）。普通附件加密存放；升级前留下的明文缓存在这里删掉（没传完的由上传之前加密）

@ProviderFor(attachmentFiles)
final attachmentFilesProvider = AttachmentFilesProvider._();

/// 当前实例的附件文件（实例目录的 files/）。普通附件加密存放；升级前留下的明文缓存在这里删掉（没传完的由上传之前加密）

final class AttachmentFilesProvider
    extends $FunctionalProvider<AsyncValue<AttachmentFiles?>, AttachmentFiles?, FutureOr<AttachmentFiles?>>
    with $FutureModifier<AttachmentFiles?>, $FutureProvider<AttachmentFiles?> {
  /// 当前实例的附件文件（实例目录的 files/）。普通附件加密存放；升级前留下的明文缓存在这里删掉（没传完的由上传之前加密）
  AttachmentFilesProvider._()
    : super(
        from: null,
        argument: null,
        retry: null,
        name: r'attachmentFilesProvider',
        isAutoDispose: false,
        dependencies: null,
        $allTransitiveDependencies: null,
      );

  @override
  String debugGetCreateSourceHash() => _$attachmentFilesHash();

  @$internal
  @override
  $FutureProviderElement<AttachmentFiles?> $createElement($ProviderPointer pointer) => $FutureProviderElement(pointer);

  @override
  FutureOr<AttachmentFiles?> create(Ref ref) {
    return attachmentFiles(ref);
  }
}

String _$attachmentFilesHash() => r'ecfb9373a892fe8c1541681b145146e130076677';

/// 普通附件加密之前的暂存（缓存目录下的 attachment-scratch/）：选择器给的明文先挪到这里，加密进缓存就删。App 启动时
/// 整个清掉。部件测试里换掉

@ProviderFor(attachmentScratchDir)
final attachmentScratchDirProvider = AttachmentScratchDirProvider._();

/// 普通附件加密之前的暂存（缓存目录下的 attachment-scratch/）：选择器给的明文先挪到这里，加密进缓存就删。App 启动时
/// 整个清掉。部件测试里换掉

final class AttachmentScratchDirProvider
    extends $FunctionalProvider<AsyncValue<Directory>, Directory, FutureOr<Directory>>
    with $FutureModifier<Directory>, $FutureProvider<Directory> {
  /// 普通附件加密之前的暂存（缓存目录下的 attachment-scratch/）：选择器给的明文先挪到这里，加密进缓存就删。App 启动时
  /// 整个清掉。部件测试里换掉
  AttachmentScratchDirProvider._()
    : super(
        from: null,
        argument: null,
        retry: null,
        name: r'attachmentScratchDirProvider',
        isAutoDispose: false,
        dependencies: null,
        $allTransitiveDependencies: null,
      );

  @override
  String debugGetCreateSourceHash() => _$attachmentScratchDirHash();

  @$internal
  @override
  $FutureProviderElement<Directory> $createElement($ProviderPointer pointer) => $FutureProviderElement(pointer);

  @override
  FutureOr<Directory> create(Ref ref) {
    return attachmentScratchDir(ref);
  }
}

String _$attachmentScratchDirHash() => r'7de8a3f132aa0831e13ac3fb78bfe1fa46e7a223';

/// 前台的上传。状态是正在传的文件的进度（附件 id → 进度），编辑页据此显示「正在上传」

@ProviderFor(UploadController)
final uploadControllerProvider = UploadControllerProvider._();

/// 前台的上传。状态是正在传的文件的进度（附件 id → 进度），编辑页据此显示「正在上传」
final class UploadControllerProvider extends $NotifierProvider<UploadController, Map<String, UploadProgress>> {
  /// 前台的上传。状态是正在传的文件的进度（附件 id → 进度），编辑页据此显示「正在上传」
  UploadControllerProvider._()
    : super(
        from: null,
        argument: null,
        retry: null,
        name: r'uploadControllerProvider',
        isAutoDispose: false,
        dependencies: null,
        $allTransitiveDependencies: null,
      );

  @override
  String debugGetCreateSourceHash() => _$uploadControllerHash();

  @$internal
  @override
  UploadController create() => UploadController();

  /// {@macro riverpod.override_with_value}
  Override overrideWithValue(Map<String, UploadProgress> value) {
    return $ProviderOverride(origin: this, providerOverride: $SyncValueProvider<Map<String, UploadProgress>>(value));
  }
}

String _$uploadControllerHash() => r'4089018352c3ec45fb3894265d89b5b9a80b1284';

/// 前台的上传。状态是正在传的文件的进度（附件 id → 进度），编辑页据此显示「正在上传」

abstract class _$UploadController extends $Notifier<Map<String, UploadProgress>> {
  Map<String, UploadProgress> build();
  @$mustCallSuper
  @override
  WhenComplete runBuild() {
    final ref = this.ref as $Ref<Map<String, UploadProgress>, Map<String, UploadProgress>>;
    final element =
        ref.element
            as $ClassProviderElement<
              AnyNotifier<Map<String, UploadProgress>, Map<String, UploadProgress>>,
              Map<String, UploadProgress>,
              Object?,
              Object?
            >;
    return element.handleCreate(ref, build);
  }
}

/// 一篇笔记里还没传完的附件

@ProviderFor(noteUploads)
final noteUploadsProvider = NoteUploadsFamily._();

/// 一篇笔记里还没传完的附件

final class NoteUploadsProvider
    extends $FunctionalProvider<AsyncValue<List<UploadRow>>, List<UploadRow>, Stream<List<UploadRow>>>
    with $FutureModifier<List<UploadRow>>, $StreamProvider<List<UploadRow>> {
  /// 一篇笔记里还没传完的附件
  NoteUploadsProvider._({required NoteUploadsFamily super.from, required String super.argument})
    : super(
        retry: null,
        name: r'noteUploadsProvider',
        isAutoDispose: true,
        dependencies: null,
        $allTransitiveDependencies: null,
      );

  @override
  String debugGetCreateSourceHash() => _$noteUploadsHash();

  @override
  String toString() {
    return r'noteUploadsProvider'
        ''
        '($argument)';
  }

  @$internal
  @override
  $StreamProviderElement<List<UploadRow>> $createElement($ProviderPointer pointer) => $StreamProviderElement(pointer);

  @override
  Stream<List<UploadRow>> create(Ref ref) {
    final argument = this.argument as String;
    return noteUploads(ref, argument);
  }

  @override
  bool operator ==(Object other) {
    return other is NoteUploadsProvider && other.argument == argument;
  }

  @override
  int get hashCode {
    return argument.hashCode;
  }
}

String _$noteUploadsHash() => r'b359774a0acfef975ceea340956eb82489ef960d';

/// 一篇笔记里还没传完的附件

final class NoteUploadsFamily extends $Family with $FunctionalFamilyOverride<Stream<List<UploadRow>>, String> {
  NoteUploadsFamily._()
    : super(
        retry: null,
        name: r'noteUploadsProvider',
        dependencies: null,
        $allTransitiveDependencies: null,
        isAutoDispose: true,
      );

  /// 一篇笔记里还没传完的附件

  NoteUploadsProvider call(String noteId) => NoteUploadsProvider._(argument: noteId, from: this);

  @override
  String toString() => r'noteUploadsProvider';
}

/// 回环服务要的附件（docs/11-attachments.md 第 7 节）：本机有就给文件；没有时图片、文件、缩略图下载进缓存再给，
/// 视频、音频按 Range 转发给实例。不认识的、还没传完的（别的设备上传中）、连不上的返回 null，编辑器显示「附件不可用」。
/// [vault] 为真时是私密笔记本里的笔记在要：只给私密附件（[_resolveVault]）；普通笔记只给普通附件

@ProviderFor(attachmentResolver)
final attachmentResolverProvider = AttachmentResolverProvider._();

/// 回环服务要的附件（docs/11-attachments.md 第 7 节）：本机有就给文件；没有时图片、文件、缩略图下载进缓存再给，
/// 视频、音频按 Range 转发给实例。不认识的、还没传完的（别的设备上传中）、连不上的返回 null，编辑器显示「附件不可用」。
/// [vault] 为真时是私密笔记本里的笔记在要：只给私密附件（[_resolveVault]）；普通笔记只给普通附件

final class AttachmentResolverProvider
    extends $FunctionalProvider<NoteAttachmentResolver, NoteAttachmentResolver, NoteAttachmentResolver>
    with $Provider<NoteAttachmentResolver> {
  /// 回环服务要的附件（docs/11-attachments.md 第 7 节）：本机有就给文件；没有时图片、文件、缩略图下载进缓存再给，
  /// 视频、音频按 Range 转发给实例。不认识的、还没传完的（别的设备上传中）、连不上的返回 null，编辑器显示「附件不可用」。
  /// [vault] 为真时是私密笔记本里的笔记在要：只给私密附件（[_resolveVault]）；普通笔记只给普通附件
  AttachmentResolverProvider._()
    : super(
        from: null,
        argument: null,
        retry: null,
        name: r'attachmentResolverProvider',
        isAutoDispose: false,
        dependencies: null,
        $allTransitiveDependencies: null,
      );

  @override
  String debugGetCreateSourceHash() => _$attachmentResolverHash();

  @$internal
  @override
  $ProviderElement<NoteAttachmentResolver> $createElement($ProviderPointer pointer) => $ProviderElement(pointer);

  @override
  NoteAttachmentResolver create(Ref ref) {
    return attachmentResolver(ref);
  }

  /// {@macro riverpod.override_with_value}
  Override overrideWithValue(NoteAttachmentResolver value) {
    return $ProviderOverride(origin: this, providerOverride: $SyncValueProvider<NoteAttachmentResolver>(value));
  }
}

String _$attachmentResolverHash() => r'0c3bccb1c1fd8a0aa85469d0fff44cda743ffac8';

/// Wi-Fi 下同步之后预先下载图片，断网时也能看（设置里能关）。新的在前，缓存用到上限的八成就停。
/// 私密笔记本解锁着时接着下载私密的图片（下载的是密文；哪些是图片要解开元数据才知道）

@ProviderFor(ImagePrefetcher)
final imagePrefetcherProvider = ImagePrefetcherProvider._();

/// Wi-Fi 下同步之后预先下载图片，断网时也能看（设置里能关）。新的在前，缓存用到上限的八成就停。
/// 私密笔记本解锁着时接着下载私密的图片（下载的是密文；哪些是图片要解开元数据才知道）
final class ImagePrefetcherProvider extends $NotifierProvider<ImagePrefetcher, void> {
  /// Wi-Fi 下同步之后预先下载图片，断网时也能看（设置里能关）。新的在前，缓存用到上限的八成就停。
  /// 私密笔记本解锁着时接着下载私密的图片（下载的是密文；哪些是图片要解开元数据才知道）
  ImagePrefetcherProvider._()
    : super(
        from: null,
        argument: null,
        retry: null,
        name: r'imagePrefetcherProvider',
        isAutoDispose: false,
        dependencies: null,
        $allTransitiveDependencies: null,
      );

  @override
  String debugGetCreateSourceHash() => _$imagePrefetcherHash();

  @$internal
  @override
  ImagePrefetcher create() => ImagePrefetcher();

  /// {@macro riverpod.override_with_value}
  Override overrideWithValue(void value) {
    return $ProviderOverride(origin: this, providerOverride: $SyncValueProvider<void>(value));
  }
}

String _$imagePrefetcherHash() => r'142945f1335b7aca187dab719ca57a52e728058f';

/// Wi-Fi 下同步之后预先下载图片，断网时也能看（设置里能关）。新的在前，缓存用到上限的八成就停。
/// 私密笔记本解锁着时接着下载私密的图片（下载的是密文；哪些是图片要解开元数据才知道）

abstract class _$ImagePrefetcher extends $Notifier<void> {
  void build();
  @$mustCallSuper
  @override
  WhenComplete runBuild() {
    final ref = this.ref as $Ref<void, void>;
    final element = ref.element as $ClassProviderElement<AnyNotifier<void, void>, void, Object?, Object?>;
    return element.handleCreate(ref, build);
  }
}

/// 打开附件时交给别的 App 的副本放在哪（App 缓存目录下的 open/，FileProvider 只放开这里）。部件测试里换掉

@ProviderFor(attachmentOpenDir)
final attachmentOpenDirProvider = AttachmentOpenDirProvider._();

/// 打开附件时交给别的 App 的副本放在哪（App 缓存目录下的 open/，FileProvider 只放开这里）。部件测试里换掉

final class AttachmentOpenDirProvider extends $FunctionalProvider<AsyncValue<Directory>, Directory, FutureOr<Directory>>
    with $FutureModifier<Directory>, $FutureProvider<Directory> {
  /// 打开附件时交给别的 App 的副本放在哪（App 缓存目录下的 open/，FileProvider 只放开这里）。部件测试里换掉
  AttachmentOpenDirProvider._()
    : super(
        from: null,
        argument: null,
        retry: null,
        name: r'attachmentOpenDirProvider',
        isAutoDispose: false,
        dependencies: null,
        $allTransitiveDependencies: null,
      );

  @override
  String debugGetCreateSourceHash() => _$attachmentOpenDirHash();

  @$internal
  @override
  $FutureProviderElement<Directory> $createElement($ProviderPointer pointer) => $FutureProviderElement(pointer);

  @override
  FutureOr<Directory> create(Ref ref) {
    return attachmentOpenDir(ref);
  }
}

String _$attachmentOpenDirHash() => r'959ac5d11849e4837128486ebb1f0a862a8c3639';

/// 私密附件交给别的 App 打开时的明文副本（open/vault/ 下）：上锁时删掉

@ProviderFor(vaultHandOffs)
final vaultHandOffsProvider = VaultHandOffsProvider._();

/// 私密附件交给别的 App 打开时的明文副本（open/vault/ 下）：上锁时删掉

final class VaultHandOffsProvider extends $FunctionalProvider<HandOffs, HandOffs, HandOffs> with $Provider<HandOffs> {
  /// 私密附件交给别的 App 打开时的明文副本（open/vault/ 下）：上锁时删掉
  VaultHandOffsProvider._()
    : super(
        from: null,
        argument: null,
        retry: null,
        name: r'vaultHandOffsProvider',
        isAutoDispose: false,
        dependencies: null,
        $allTransitiveDependencies: null,
      );

  @override
  String debugGetCreateSourceHash() => _$vaultHandOffsHash();

  @$internal
  @override
  $ProviderElement<HandOffs> $createElement($ProviderPointer pointer) => $ProviderElement(pointer);

  @override
  HandOffs create(Ref ref) {
    return vaultHandOffs(ref);
  }

  /// {@macro riverpod.override_with_value}
  Override overrideWithValue(HandOffs value) {
    return $ProviderOverride(origin: this, providerOverride: $SyncValueProvider<HandOffs>(value));
  }
}

String _$vaultHandOffsHash() => r'2c9e08d64d507bcbcb5f678389870bdb0af75370';

/// 普通附件交给别的 App 打开时的明文副本（open/files/ 下）：手机锁上（息屏）时删掉，刚交出去的等满 15 秒（M12 阶段 5，
/// 缓存里的都是加密的，只有这一份是明文）。App 在后台被冻住、收不到息屏通知时由原生那一侧的闹钟兜底（[HandOffs]）。
/// App 启动时也删（main.dart）

@ProviderFor(attachmentHandOffs)
final attachmentHandOffsProvider = AttachmentHandOffsProvider._();

/// 普通附件交给别的 App 打开时的明文副本（open/files/ 下）：手机锁上（息屏）时删掉，刚交出去的等满 15 秒（M12 阶段 5，
/// 缓存里的都是加密的，只有这一份是明文）。App 在后台被冻住、收不到息屏通知时由原生那一侧的闹钟兜底（[HandOffs]）。
/// App 启动时也删（main.dart）

final class AttachmentHandOffsProvider extends $FunctionalProvider<HandOffs, HandOffs, HandOffs>
    with $Provider<HandOffs> {
  /// 普通附件交给别的 App 打开时的明文副本（open/files/ 下）：手机锁上（息屏）时删掉，刚交出去的等满 15 秒（M12 阶段 5，
  /// 缓存里的都是加密的，只有这一份是明文）。App 在后台被冻住、收不到息屏通知时由原生那一侧的闹钟兜底（[HandOffs]）。
  /// App 启动时也删（main.dart）
  AttachmentHandOffsProvider._()
    : super(
        from: null,
        argument: null,
        retry: null,
        name: r'attachmentHandOffsProvider',
        isAutoDispose: false,
        dependencies: null,
        $allTransitiveDependencies: null,
      );

  @override
  String debugGetCreateSourceHash() => _$attachmentHandOffsHash();

  @$internal
  @override
  $ProviderElement<HandOffs> $createElement($ProviderPointer pointer) => $ProviderElement(pointer);

  @override
  HandOffs create(Ref ref) {
    return attachmentHandOffs(ref);
  }

  /// {@macro riverpod.override_with_value}
  Override overrideWithValue(HandOffs value) {
    return $ProviderOverride(origin: this, providerOverride: $SyncValueProvider<HandOffs>(value));
  }
}

String _$attachmentHandOffsHash() => r'437b82d4bb656331bf26a88a6be0f043ce1e6863';

/// 当前实例的附件缓存用了多少（设置里显示，不算还没传完的）

@ProviderFor(attachmentCacheUsage)
final attachmentCacheUsageProvider = AttachmentCacheUsageProvider._();

/// 当前实例的附件缓存用了多少（设置里显示，不算还没传完的）

final class AttachmentCacheUsageProvider extends $FunctionalProvider<AsyncValue<int>, int, FutureOr<int>>
    with $FutureModifier<int>, $FutureProvider<int> {
  /// 当前实例的附件缓存用了多少（设置里显示，不算还没传完的）
  AttachmentCacheUsageProvider._()
    : super(
        from: null,
        argument: null,
        retry: null,
        name: r'attachmentCacheUsageProvider',
        isAutoDispose: true,
        dependencies: null,
        $allTransitiveDependencies: null,
      );

  @override
  String debugGetCreateSourceHash() => _$attachmentCacheUsageHash();

  @$internal
  @override
  $FutureProviderElement<int> $createElement($ProviderPointer pointer) => $FutureProviderElement(pointer);

  @override
  FutureOr<int> create(Ref ref) {
    return attachmentCacheUsage(ref);
  }
}

String _$attachmentCacheUsageHash() => r'705d2d82ec3af1c0e2e44567f94661020879f5b3';
