// 更新 App 的平台那一侧（android/.../UpdateChannel.kt，docs/15-mobile-client.md 第 9 节，D57）：前台服务下载安装包、核对、
// 叫系统安装。下载不靠 Flutter 的界面，这里只交代要下什么、听它报告进度。部件测试里换成假的。
import 'package:flutter/services.dart';
import 'package:riverpod_annotation/riverpod_annotation.dart';

part 'update_platform.g.dart';

enum UpdatePhase { idle, downloading, ready, failed }

/// 没下成的原因
enum UpdateFailure {
  /// 断网、超时，或者系统让停了：下到一半的留着，下次接着下
  interrupted,
  space,

  /// 会话失效
  session,

  /// 哈希、签名、包名或版本对不上，已经删掉
  untrusted,
  installer,
  other;

  static UpdateFailure of(String? reason) => switch (reason) {
    'network' || 'stopped' => interrupted,
    'space' => space,
    'session' => session,
    'corrupt' || 'signature' || 'version' => untrusted,
    'installer' => installer,
    _ => other,
  };
}

class UpdateProgress {
  const UpdateProgress({this.phase = UpdatePhase.idle, this.version, this.received = 0, this.total = 0, this.failure});

  factory UpdateProgress.fromMap(Map<Object?, Object?> map) {
    final phase = UpdatePhase.values.asNameMap()[map['phase']] ?? UpdatePhase.idle;
    return UpdateProgress(
      phase: phase,
      version: map['version'] as String?,
      received: map['received'] as int? ?? 0,
      total: map['total'] as int? ?? 0,
      failure: phase == UpdatePhase.failed ? UpdateFailure.of(map['reason'] as String?) : null,
    );
  }

  final UpdatePhase phase;
  final String? version;
  final int received;
  final int total;
  final UpdateFailure? failure;

  int get percent => total <= 0 ? 0 : (received * 100 ~/ total).clamp(0, 100);
}

/// 要下载的安装包。[headers] 里有会话令牌，平台那一侧只放在内存里
class UpdateDownloadRequest {
  const UpdateDownloadRequest({
    required this.url,
    required this.headers,
    required this.version,
    required this.size,
    required this.sha256,
    required this.texts,
  });

  final String url;
  final Map<String, String> headers;
  final String version;
  final int size;
  final String sha256;

  /// 通知里的说法：channel、title、cancel、readyTitle、readyText、failedTitle、failedText
  final Map<String, String> texts;
}

abstract class UpdatePlatform {
  /// Android 的 API 级别
  Future<int> sdk();

  /// 现在下到哪了。进度变了调 [onChanged]
  Future<UpdateProgress> attach(void Function(UpdateProgress progress) onChanged);

  /// 开始下载（下到一半的接着下），下好、核对过就打开系统的安装界面
  Future<void> start(UpdateDownloadRequest request);

  Future<void> cancel();

  /// 已经下好的，再打开一次安装界面
  Future<void> install();
}

class ChannelUpdatePlatform implements UpdatePlatform {
  static const _channel = MethodChannel('securenote/update');

  @override
  Future<int> sdk() async => await _channel.invokeMethod<int>('sdk') ?? 0;

  @override
  Future<UpdateProgress> attach(void Function(UpdateProgress progress) onChanged) async {
    _channel.setMethodCallHandler((call) async {
      if (call.method == 'changed') onChanged(UpdateProgress.fromMap(call.arguments as Map<Object?, Object?>));
    });
    return UpdateProgress.fromMap(await _channel.invokeMethod<Map<Object?, Object?>>('state') ?? const {});
  }

  @override
  Future<void> start(UpdateDownloadRequest request) => _channel.invokeMethod('start', {
    'url': request.url,
    'headers': request.headers,
    'version': request.version,
    'size': request.size,
    'sha256': request.sha256,
    'texts': request.texts,
  });

  @override
  Future<void> cancel() => _channel.invokeMethod('cancel');

  @override
  Future<void> install() => _channel.invokeMethod('install');
}

@Riverpod(keepAlive: true)
UpdatePlatform updatePlatform(Ref ref) => ChannelUpdatePlatform();
