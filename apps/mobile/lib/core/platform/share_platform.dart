// 别的 App 分享来的内容（M12 阶段 6，docs/15-mobile-client.md 第 5.10 节；android/.../ShareChannel.kt）。
// 平台那一侧只整理意图、读文件的名称和大小、生成预览的小图、在用户点「保存」时把文件复制到暂存目录；
// 检查、加密、拼正文、写进本地库都在 Dart 里（received_share.dart）。部件测试里换成假的。
import 'dart:async';

import 'package:flutter/services.dart';
import 'package:riverpod_annotation/riverpod_annotation.dart';

part 'share_platform.g.dart';

/// 分享来的一个文件
class SharedItem {
  const SharedItem({required this.index, required this.name, this.mime, this.size});

  /// 在这次分享里的序号（复制、取小图时用）
  final int index;

  /// 文件名（平台那一侧清理过：没有路径，缺扩展名时按类型补上）
  final String name;

  /// 对方给的类型，不知道为 null
  final String? mime;

  /// 字节数，不知道为 null
  final int? size;
}

/// 一次分享：文字、标题（网页的标题之类）、文件
class IncomingShare {
  const IncomingShare({required this.id, this.text, this.subject, this.items = const []});

  final String id;
  final String? text;
  final String? subject;
  final List<SharedItem> items;

  bool get isEmpty => (text ?? '').trim().isEmpty && items.isEmpty;
}

/// 复制分享来的文件没成功：[code] 是 too_large（超过了上限）、unreadable（对方不给读、读到一半出错）、gone（这次分享已经不在了）
class ShareCopyFailed implements Exception {
  const ShareCopyFailed(this.code);

  final String code;

  @override
  String toString() => 'ShareCopyFailed($code)';
}

abstract class SharePlatform {
  /// 有新的分享到了：调用 [take] 来取
  Stream<void> get arrivals;

  /// 取走收到的分享（取一次就没了）。没有时为 null
  Future<IncomingShare?> take();

  /// 预览用的小图（JPEG，最长边 [size] 像素），只给图片和视频；取不到为 null
  Future<Uint8List?> thumbnail(String id, int index, {int size = 192});

  /// 把第 [index] 个文件复制到 [path]，返回字节数；超过 [maxBytes] 就停。没成功时抛 [ShareCopyFailed]
  Future<int> copy(String id, int index, String path, {int? maxBytes});

  /// 这次分享用完了：平台那一侧不再留着文件的地址
  Future<void> release(String id);

  /// 回到分享来的那个 App（SecureNote 退到后面，不结束）
  Future<void> toBack();

  /// 系统的提示（回到对方的 App 之后还看得到）
  Future<void> toast(String text);
}

class ChannelSharePlatform implements SharePlatform {
  ChannelSharePlatform() {
    _channel.setMethodCallHandler((call) async {
      if (call.method == 'shared') _arrivals.add(null);
    });
  }

  static const _channel = MethodChannel('securenote/share');
  final _arrivals = StreamController<void>.broadcast();

  @override
  Stream<void> get arrivals => _arrivals.stream;

  @override
  Future<IncomingShare?> take() async {
    final raw = await _channel.invokeMapMethod<String, Object?>('take');
    if (raw == null) return null;
    final items = (raw['items'] as List<Object?>? ?? const []).cast<Map<Object?, Object?>>();
    return IncomingShare(
      id: raw['id']! as String,
      text: raw['text'] as String?,
      subject: raw['subject'] as String?,
      items: [
        for (final (index, item) in items.indexed)
          SharedItem(
            index: index,
            name: item['name'] as String? ?? 'shared',
            mime: item['mime'] as String?,
            size: switch (item['size']) {
              final int size when size >= 0 => size,
              _ => null,
            },
          ),
      ],
    );
  }

  @override
  Future<Uint8List?> thumbnail(String id, int index, {int size = 192}) async {
    final bytes = await _channel.invokeMethod<Uint8List>('thumbnail', {'id': id, 'index': index, 'size': size});
    // 通道交回的是只读的视图（M12 阶段 5 查出的），复制一份
    return bytes == null ? null : Uint8List.fromList(bytes);
  }

  @override
  Future<int> copy(String id, int index, String path, {int? maxBytes}) async {
    try {
      return (await _channel.invokeMethod<int>('copy', {
        'id': id,
        'index': index,
        'path': path,
        'maxBytes': ?maxBytes,
      }))!;
    } on PlatformException catch (error) {
      throw ShareCopyFailed(error.code);
    }
  }

  @override
  Future<void> release(String id) => _channel.invokeMethod<void>('release', {'id': id});

  @override
  Future<void> toBack() => _channel.invokeMethod<void>('toBack');

  @override
  Future<void> toast(String text) => _channel.invokeMethod<void>('toast', text);
}

@Riverpod(keepAlive: true)
SharePlatform sharePlatform(Ref ref) => ChannelSharePlatform();
