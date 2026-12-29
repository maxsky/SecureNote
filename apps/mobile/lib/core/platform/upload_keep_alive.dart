// 附件上传时让 App 活着（M12 阶段 6，2026-12-06 定的，docs/15-mobile-client.md 第 5.11 节；android/.../UploadKeepAlive.kt）：
// 上传还没完、App 退到后台时，平台那一侧开一个前台服务，通知栏里显示进度，系统就不会冻住 App，上传接着做。
// 什么时候真的开服务、通知什么时候显示由平台那一侧按系统版本定；这里只说「正在传，进度多少」和「传完了」。
// 部件测试里换成假的。
import 'package:flutter/services.dart';
import 'package:riverpod_annotation/riverpod_annotation.dart';

part 'upload_keep_alive.g.dart';

abstract class UploadKeepAlivePlatform {
  /// 正在上传：没开服务就开，开着就更新通知。[title] 是「正在上传 2 个文件（42%）」，[percent] 不知道时为 -1
  Future<void> hold({required String channel, required String title, required int percent});

  /// 传完了（或者停下了）：关掉服务和通知
  Future<void> release();

  /// 问一次能不能显示通知（Android 13 起）。问过一次就不再问；返回现在能不能显示
  Future<bool> askNotifications();
}

class ChannelUploadKeepAlive implements UploadKeepAlivePlatform {
  static const _channel = MethodChannel('securenote/uploads');

  @override
  Future<void> hold({required String channel, required String title, required int percent}) async {
    try {
      await _channel.invokeMethod<void>('hold', {'channel': channel, 'title': title, 'percent': percent});
    } on MissingPluginException {
      // 后台同步的引擎里没有这个通道：那里不需要
    }
  }

  @override
  Future<void> release() async {
    try {
      await _channel.invokeMethod<void>('release');
    } on MissingPluginException {
      // 同上
    }
  }

  @override
  Future<bool> askNotifications() async {
    try {
      return await _channel.invokeMethod<bool>('askNotifications') ?? false;
    } on MissingPluginException {
      return false;
    }
  }
}

@Riverpod(keepAlive: true)
UploadKeepAlivePlatform uploadKeepAlive(Ref ref) => ChannelUploadKeepAlive();

/// 通知里的说法，跟着界面语言（根部件每次 build 时更新，app.dart）
class UploadNoticeTexts {
  static String channel = 'Attachment uploads';
  static String Function(int count, int percent) progress = (count, percent) => 'Uploading $count file(s) ($percent%)';
}
