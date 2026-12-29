// 部件测试里的接收分享（M12 阶段 6）和上传时让 App 活着：分享由测试送进来，「复制」把测试准备好的内容写到给的路径
// （用同步的方式写，假时钟下也能用）；回到对方、系统提示、前台服务只记下来。
import 'dart:async';
import 'dart:io';
import 'dart:typed_data';

import 'package:securenote/core/platform/share_platform.dart';
import 'package:securenote/core/platform/upload_keep_alive.dart';

class FakeSharePlatform implements SharePlatform {
  final _arrivals = StreamController<void>.broadcast();
  IncomingShare? _pending;

  /// 每次分享里各个文件的内容（分享的 id → 序号 → 字节）、预览的小图
  final _files = <String, Map<int, List<int>>>{};
  final _thumbs = <String, Map<int, Uint8List>>{};

  /// 复制过的（分享的 id、序号）、用完了的分享、回到对方的次数、系统提示
  final copies = <(String, int)>[];
  final released = <String>[];
  int toBackCount = 0;
  final toasts = <String>[];

  /// 别的 App 分享来了
  void deliver(IncomingShare share, {Map<int, List<int>> files = const {}, Map<int, Uint8List> thumbs = const {}}) {
    _files[share.id] = files;
    _thumbs[share.id] = thumbs;
    _pending = share;
    _arrivals.add(null);
  }

  @override
  Stream<void> get arrivals => _arrivals.stream;

  @override
  Future<IncomingShare?> take() async {
    final share = _pending;
    _pending = null;
    return share;
  }

  @override
  Future<Uint8List?> thumbnail(String id, int index, {int size = 192}) async => _thumbs[id]?[index];

  @override
  Future<int> copy(String id, int index, String path, {int? maxBytes}) async {
    copies.add((id, index));
    final bytes = _files[id]?[index];
    if (bytes == null) throw const ShareCopyFailed('unreadable');
    if (maxBytes != null && bytes.length > maxBytes) throw const ShareCopyFailed('too_large');
    File(path)
      ..parent.createSync(recursive: true)
      ..writeAsBytesSync(bytes);
    return bytes.length;
  }

  @override
  Future<void> release(String id) async => released.add(id);

  @override
  Future<void> toBack() async => toBackCount++;

  @override
  Future<void> toast(String text) async => toasts.add(text);
}

class FakeUploadKeepAlive implements UploadKeepAlivePlatform {
  /// 开着服务时报过的标题、进度；关掉的次数；问过几次能不能显示通知
  final holds = <(String, int)>[];
  int releases = 0;
  int asks = 0;
  bool holding = false;

  /// 用户同不同意显示通知
  bool allowed = true;

  @override
  Future<void> hold({required String channel, required String title, required int percent}) async {
    holds.add((title, percent));
    holding = true;
  }

  @override
  Future<void> release() async {
    releases++;
    holding = false;
  }

  @override
  Future<bool> askNotifications() async {
    asks++;
    return allowed;
  }
}
