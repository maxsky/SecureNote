// 部件测试里的附件平台（选择器、取信息、交给系统打开）：选择器给出测试准备好的文件，取信息按扩展名，
// 「交给系统打开」只记下来。文件都在临时目录里（用同步的方式写，假时钟下也能用）。
import 'dart:io';
import 'dart:typed_data';

import 'package:securenote/core/platform/attachment_platform.dart';

class FakeAttachmentPlatform implements AttachmentPlatform {
  final dir = Directory.systemTemp.createTempSync('sn-picked-');

  /// 下一次选择器给出的文件（相册、拍照、文件选择都用它）。给了之后清空
  List<PickedFile> next = [];

  /// 生成的缩略图多大（0 表示不生成）
  int thumbSize = 0;

  /// 交给系统打开过的：路径和类型
  final opened = <(String, String)>[];
  bool canOpen = true;
  bool unmeteredNetwork = false;

  /// 选择器复制过来的一个文件
  PickedFile file(String name, List<int> bytes) {
    final file = File('${dir.path}/${DateTime.now().microsecondsSinceEpoch}-$name')..writeAsBytesSync(bytes);
    return PickedFile(file.path, name);
  }

  List<PickedFile> _take() {
    final files = next;
    next = [];
    return files;
  }

  @override
  Future<List<PickedFile>> pickImages() async => _take();

  @override
  Future<PickedFile?> takePhoto() async {
    final files = _take();
    return files.isEmpty ? null : files.first;
  }

  @override
  Future<List<PickedFile>> pickFiles() async => _take();

  static const _types = {
    'png': 'image/png',
    'jpg': 'image/jpeg',
    'mp4': 'video/mp4',
    'heic': 'image/heic',
    'pdf': 'application/pdf',
    'txt': 'text/plain',
  };

  @override
  Future<MediaInfo> inspect(String path, String name, {bool thumb = false}) async {
    final mime = _types[name.split('.').last.toLowerCase()] ?? 'application/octet-stream';
    final media = mime.startsWith('image/') || mime.startsWith('video/');
    return MediaInfo(
      mime: mime,
      width: media ? 640 : null,
      height: media ? 480 : null,
      durationMs: mime.startsWith('video/') ? 3000 : null,
      thumbnail: thumb && media && thumbSize > 0 ? Uint8List.fromList(List.filled(thumbSize, 7)) : null,
    );
  }

  /// 交出普通附件的副本时排兜底清理的次数；私密附件的副本交给原生任务到时删的目录和时间
  var handOffWatches = 0;
  final expiredHandOffs = <(List<String>, Duration)>[];

  @override
  Future<void> watchHandOffs() async => handOffWatches++;

  @override
  Future<void> expireHandOffs(List<String> paths, Duration after) async => expiredHandOffs.add((paths, after));

  @override
  Future<bool> open(String path, String mime) async {
    opened.add((path, mime));
    return canOpen;
  }

  @override
  Future<bool> unmetered() async => unmeteredNetwork;

  void dispose() {
    if (dir.existsSync()) dir.deleteSync(recursive: true);
  }
}
