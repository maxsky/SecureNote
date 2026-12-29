// 无障碍服务（AccessibilityChannel.kt 的 securenote/accessibility），M11 阶段 7（docs/15-mobile-client.md 第 6.3 节）：
// 开着的服务和判断来源要用的原始信息、私密页面标为无障碍敏感（Android 14 起）、打开系统的无障碍设置和某个 App 的
// 应用信息页、服务有增减时的通知。可不可信在 domain/vault/a11y_trust.dart 里判断。部件测试里换成假的。
import 'dart:async';

import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart';
import 'package:riverpod_annotation/riverpod_annotation.dart';

part 'accessibility.g.dart';

/// 一个开着的无障碍服务
@immutable
class A11yService {
  const A11yService({
    required this.id,
    this.package,
    this.label,
    this.appLabel,
    this.tool,
    this.system = false,
    this.initiator,
    this.initiatorSystem,
    this.certs = const [],
  });

  factory A11yService.fromMap(Map<Object?, Object?> map) => A11yService(
    id: map['id']! as String,
    package: map['package'] as String?,
    label: map['label'] as String?,
    appLabel: map['appLabel'] as String?,
    tool: map['tool'] as bool?,
    system: map['system'] as bool? ?? false,
    initiator: map['initiator'] as String?,
    initiatorSystem: map['initiatorSystem'] as bool?,
    certs: [for (final cert in map['certs'] as List<Object?>? ?? const []) cert! as String],
  );

  /// 系统里的标识（包名/类名）
  final String id;
  final String? package;

  /// 服务自己的名字（系统设置里列出的那个）
  final String? label;

  /// 所属 App 的名字（Android 11 起要在清单里声明 `<queries>` 才拿得到）
  final String? appLabel;

  /// 声明为辅助工具（读屏这类）。Android 12 起才读得到，更早的是 null
  final bool? tool;

  /// 预装的系统应用
  final bool system;

  /// 系统记下的发起安装的 App（Android 11 起），安装方改不了
  final String? initiator;

  /// 发起安装的 App 本身是不是预装的
  final bool? initiatorSystem;

  /// 签名证书的 SHA-256（十六进制小写）
  final List<String> certs;

  /// 给人看的名字：服务的名字，和所属 App 的名字不一样时带上 App 的名字
  String get name {
    final own = label?.trim() ?? '';
    final app = appLabel?.trim() ?? '';
    if (own.isEmpty) return app.isEmpty ? id : app;
    return app.isEmpty || app == own ? own : '$own（$app）';
  }
}

abstract interface class AccessibilityPlatform {
  /// 开着的无障碍服务
  Future<List<A11yService>> services();

  /// 内容的根视图标为无障碍敏感（Android 14 起）：没有声明为辅助工具的服务读不到内容、收不到打的字。
  /// 返回设好之后的状态，更早的系统返回 null
  Future<bool?> setSensitive(bool sensitive);

  /// 打开系统的无障碍设置
  Future<bool> openSettings();

  /// 打开某个 App 的应用信息页
  Future<bool> openAppDetails(String package);

  /// 开着的服务有增减（Android 13 起每次都通知；更早的只在「有没有开着任何服务」变化时通知）
  Stream<void> get changes;
}

class ChannelAccessibility implements AccessibilityPlatform {
  ChannelAccessibility() {
    _channel.setMethodCallHandler((call) async {
      if (call.method == 'changed') _changes.add(null);
    });
  }

  static const _channel = MethodChannel('securenote/accessibility');
  final _changes = StreamController<void>.broadcast();

  @override
  Future<List<A11yService>> services() async => [
    for (final item in await _channel.invokeListMethod<Object?>('services') ?? const <Object?>[])
      A11yService.fromMap(item! as Map<Object?, Object?>),
  ];

  @override
  Future<bool?> setSensitive(bool sensitive) => _channel.invokeMethod<bool>('setSensitive', sensitive);

  @override
  Future<bool> openSettings() async => await _channel.invokeMethod<bool>('openSettings') ?? false;

  @override
  Future<bool> openAppDetails(String package) async =>
      await _channel.invokeMethod<bool>('openAppDetails', package) ?? false;

  @override
  Stream<void> get changes => _changes.stream;
}

@Riverpod(keepAlive: true)
AccessibilityPlatform accessibilityPlatform(Ref ref) => ChannelAccessibility();
