// 附件用到的平台能力（docs/15-mobile-client.md 第 2 节，M10 阶段 7），前面是同一个 Dart 接口，部件测试里换成假的：
// - 选文件：相册（image_picker，系统的照片选择器，不要权限）、拍照、系统的文件选择（file_picker，可多选）。
//   选择器把文件复制到 App 的缓存目录，路径交给这里；
// - MainActivity 的 securenote/media（类型、宽高、时长、缩略图）、securenote/files（交给系统打开、交出去的副本的兜底清理）、
//   securenote/network（是不是不计流量的网络），见 AttachmentChannels.kt。
import 'dart:io';

import 'package:file_picker/file_picker.dart';
import 'package:flutter/services.dart';
import 'package:image_picker/image_picker.dart';
import 'package:path_provider/path_provider.dart';

/// 选好的一个文件，在 App 的缓存目录里（选择器复制过来的，用完可以挪走或删掉）
class PickedFile {
  const PickedFile(this.path, this.name);

  final String path;

  /// 原来的文件名（带扩展名），上传时用它
  final String name;
}

/// 文件的类型、尺寸、时长，和缩略图（JPEG 的字节，在内存里交回来，由调用的地方加密后再存，M12 阶段 5）
class MediaInfo {
  const MediaInfo({required this.mime, this.width, this.height, this.durationMs, this.thumbnail});

  final String mime;
  final int? width;
  final int? height;
  final int? durationMs;
  final Uint8List? thumbnail;
}

abstract class AttachmentPlatform {
  /// 从相册选图片，可以多选。取消时是空的
  Future<List<PickedFile>> pickImages();

  /// 拍一张照片。取消时为 null
  Future<PickedFile?> takePhoto();

  /// 系统的文件选择，任意类型，可以多选。取消时是空的
  Future<List<PickedFile>> pickFiles();

  /// 文件的类型（按扩展名）、宽高、时长；[thumb] 为真时带上 480 像素的 JPEG 缩略图（图片和视频）
  Future<MediaInfo> inspect(String path, String name, {bool thumb = false});

  /// 交给系统里能打开它的 App。手机上没有这样的 App 时返回 false
  Future<bool> open(String path, String mime);

  /// 交出了普通附件的副本（open/files/ 下）：排一个唤醒设备的闹钟兜底，手机锁着或息屏时删掉交出去超过 15 秒的。
  /// Android 14 起 App 在后台会被冻住，收不到息屏的通知（HandOffCleanup.kt）
  Future<void> watchHandOffs();

  /// 私密附件的副本：这几个目录过 [after] 之后由原生那一侧（闹钟）删掉（App 被冻住时 Dart 的计时器不走）
  Future<void> expireHandOffs(List<String> paths, Duration after);

  /// 当前网络是不是不计流量的（Wi-Fi 之类）
  Future<bool> unmetered();
}

class DeviceAttachmentPlatform implements AttachmentPlatform {
  static const _media = MethodChannel('securenote/media');
  static const _files = MethodChannel('securenote/files');
  static const _network = MethodChannel('securenote/network');

  final _images = ImagePicker();

  @override
  Future<List<PickedFile>> pickImages() async => [
    for (final file in await _images.pickMultiImage(requestFullMetadata: false)) PickedFile(file.path, file.name),
  ];

  @override
  Future<PickedFile?> takePhoto() async {
    final file = await _images.pickImage(source: ImageSource.camera, requestFullMetadata: false);
    return file == null ? null : PickedFile(file.path, file.name);
  }

  @override
  Future<List<PickedFile>> pickFiles() async {
    final picked = <PickedFile>[];
    for (final file in await FilePicker.pickFiles()) {
      final path = file.path;
      if (path != null) {
        picked.add(PickedFile(path, file.name));
        continue;
      }
      // 选择器没给路径（只给了 content:// 的地址）：自己复制一份到缓存目录
      final copy = File('${(await getTemporaryDirectory()).path}/picked-${DateTime.now().microsecondsSinceEpoch}');
      final sink = copy.openWrite();
      await sink.addStream(file.readAsByteStream());
      await sink.close();
      picked.add(PickedFile(copy.path, file.name));
    }
    return picked;
  }

  @override
  Future<MediaInfo> inspect(String path, String name, {bool thumb = false}) async {
    final info = await _media.invokeMapMethod<String, Object?>('inspect', {'path': path, 'name': name, 'thumb': thumb});
    int? number(String key) => (info?[key] as num?)?.toInt();
    return MediaInfo(
      mime: info?['mime'] as String? ?? 'application/octet-stream',
      width: number('width'),
      height: number('height'),
      durationMs: number('durationMs'),
      // 通道交回来的是只读的视图：复制一份，用完可以清零
      thumbnail: switch (info?['thumb']) {
        final Uint8List bytes => Uint8List.fromList(bytes),
        _ => null,
      },
    );
  }

  @override
  Future<bool> open(String path, String mime) async =>
      await _files.invokeMethod<bool>('open', {'path': path, 'mime': mime}) ?? false;

  @override
  Future<void> watchHandOffs() => _files.invokeMethod<void>('watchHandOffs');

  @override
  Future<void> expireHandOffs(List<String> paths, Duration after) =>
      _files.invokeMethod<void>('expireHandOffs', {'paths': paths, 'delayMs': after.inMilliseconds});

  @override
  Future<bool> unmetered() async => await _network.invokeMethod<bool>('unmetered') ?? false;
}
