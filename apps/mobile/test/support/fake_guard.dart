// 私密页面的保护用的假平台（M11 阶段 7）：窗口（截屏保护、最近任务里的缩略图、截屏和息屏的通知）和无障碍服务。
import 'dart:async';

import 'package:securenote/core/platform/accessibility.dart';
import 'package:securenote/core/platform/window_guard.dart';

class FakeWindow implements WindowPlatform {
  /// 现在的截屏保护、最近任务里的缩略图
  bool secure = false;
  bool recentsScreenshot = true;

  /// 设过的截屏保护（按顺序）
  final secureCalls = <bool>[];

  final _captured = StreamController<void>.broadcast();
  final _off = StreamController<void>.broadcast();
  final _on = StreamController<void>.broadcast();
  final _present = StreamController<void>.broadcast();

  /// 用户截了一张屏
  void capture() => _captured.add(null);

  /// 息屏
  void turnScreenOff() => _off.add(null);

  /// 亮屏、手机解锁（M12 阶段 4）
  void turnScreenOn() => _on.add(null);
  void unlockPhone() => _present.add(null);

  @override
  Future<void> setSecure(bool secure) async {
    this.secure = secure;
    secureCalls.add(secure);
  }

  @override
  Future<bool> setRecentsScreenshotEnabled(bool enabled) async {
    recentsScreenshot = enabled;
    return true;
  }

  @override
  Stream<void> get screenCaptured => _captured.stream;

  @override
  Stream<void> get screenOff => _off.stream;

  @override
  Stream<void> get screenOn => _on.stream;

  @override
  Stream<void> get userPresent => _present.stream;

  @override
  Future<void> flush() async {}

  /// 屏幕常亮（设过的，按顺序）
  final keepScreenOnCalls = <bool>[];

  @override
  Future<void> setKeepScreenOn(bool on) async => keepScreenOnCalls.add(on);
}

class FakeAccessibility implements AccessibilityPlatform {
  /// 开着的服务
  List<A11yService> enabled = const [];

  /// 标为无障碍敏感（最后一次）
  bool sensitive = false;
  final sensitiveCalls = <bool>[];

  /// 打开过系统的无障碍设置几次、打开过哪些 App 的应用信息页
  int settingsOpened = 0;
  final detailsOpened = <String>[];

  final _changes = StreamController<void>.broadcast();

  /// 在系统设置里开关了服务。[notify] 为 false 时没有通知（Android 12 及更早的系统再开一个服务时）
  void set(List<A11yService> services, {bool notify = true}) {
    enabled = services;
    if (notify) _changes.add(null);
  }

  @override
  Future<List<A11yService>> services() async => enabled;

  @override
  Future<bool?> setSensitive(bool sensitive) async {
    this.sensitive = sensitive;
    sensitiveCalls.add(sensitive);
    return sensitive;
  }

  @override
  Future<bool> openSettings() async {
    settingsOpened++;
    return true;
  }

  @override
  Future<bool> openAppDetails(String package) async {
    detailsOpened.add(package);
    return true;
  }

  @override
  Stream<void> get changes => _changes.stream;
}

/// 模拟器镜像里预装的 TalkBack：声明了辅助工具，是系统应用（可信的读屏）
const talkBack = A11yService(
  id: 'com.google.android.marvin.talkback/.TalkBackService',
  package: 'com.google.android.marvin.talkback',
  label: 'TalkBack',
  appLabel: 'Android 无障碍套件',
  tool: true,
  system: true,
);

/// 用 adb 装的、没有声明辅助工具的服务（M9 的探针那样）
const probe = A11yService(
  id: 'dev.securenote.probe/.ProbeService',
  package: 'dev.securenote.probe',
  label: '探针（普通服务）',
  appLabel: '无障碍探针',
  tool: false,
  initiator: 'com.android.shell',
  initiatorSystem: true,
);

/// 声明了辅助工具、来源不可信：冒充
const impostorTool = A11yService(
  id: 'dev.securenote.probe/.ToolProbeService',
  package: 'dev.securenote.probe',
  label: '探针（声明为辅助工具）',
  appLabel: '无障碍探针',
  tool: true,
  initiator: 'com.android.shell',
  initiatorSystem: true,
);
