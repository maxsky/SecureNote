// 窗口的保护（MainActivity 的 securenote/window）和息屏（ScreenEvents.kt 的 securenote/screen），M11 阶段 7：
// 私密页面的截屏保护、最近任务里的缩略图、用户截屏的通知（Android 14 起）、息屏的通知；阶段 8 加了屏幕常亮。
// M12 阶段 4 加了亮屏、手机解锁的通知（本地库的密钥只在手机解锁时可用，D44）。
// 设下的状态由平台那边记着，Activity 重建（换壁纸、改主题色）之后照样生效。部件测试里换成假的。
import 'dart:async';

import 'package:flutter/services.dart';
import 'package:riverpod_annotation/riverpod_annotation.dart';

part 'window_guard.g.dart';

abstract interface class WindowPlatform {
  /// 打开后截屏、录屏得到的是黑屏，回桌面之后最近任务里的缩略图是空白的（FLAG_SECURE）
  Future<void> setSecure(bool secure);

  /// 只关掉最近任务里的缩略图，不影响截屏。Android 13 起才有，更早的系统返回 false
  Future<bool> setRecentsScreenshotEnabled(bool enabled);

  /// 用户截了屏（Android 14 起，系统截屏才有；开着截屏保护时系统存下的是黑的）
  Stream<void> get screenCaptured;

  /// 息屏了
  Stream<void> get screenOff;

  /// 亮屏了（手机不一定解锁了），M12 阶段 4
  Stream<void> get screenOn;

  /// 手机解锁了，M12 阶段 4
  Stream<void> get userPresent;

  /// 平台那边排着的通知先送过来：App 在后台被冻结时，息屏的广播要等解冻才送到，回到前台判断要不要上锁之前调一次
  Future<void> flush();

  /// 屏幕常亮（阶段 8：普通区和私密笔记本之间移动的时候，屏幕超时熄灭会让私密笔记本上锁）
  Future<void> setKeepScreenOn(bool on);
}

class ChannelWindowPlatform implements WindowPlatform {
  ChannelWindowPlatform() {
    _window.setMethodCallHandler((call) async {
      if (call.method == 'screenCaptured') _captured.add(null);
    });
    _screen.setMethodCallHandler((call) async {
      switch (call.method) {
        case 'screenOff':
          _off.add(null);
        case 'screenOn':
          _on.add(null);
        case 'userPresent':
          _present.add(null);
      }
    });
  }

  static const _window = MethodChannel('securenote/window');
  static const _screen = MethodChannel('securenote/screen');

  final _captured = StreamController<void>.broadcast();
  final _off = StreamController<void>.broadcast();
  final _on = StreamController<void>.broadcast();
  final _present = StreamController<void>.broadcast();

  @override
  Future<void> setSecure(bool secure) => _window.invokeMethod<void>('setSecure', secure);

  @override
  Future<bool> setRecentsScreenshotEnabled(bool enabled) async =>
      await _window.invokeMethod<bool>('setRecentsScreenshotEnabled', enabled) ?? false;

  @override
  Stream<void> get screenCaptured => _captured.stream;

  @override
  Stream<void> get screenOff => _off.stream;

  @override
  Stream<void> get screenOn => _on.stream;

  @override
  Stream<void> get userPresent => _present.stream;

  @override
  Future<void> flush() async {
    try {
      await _screen.invokeMethod<int>('ping');
    } catch (_) {}
  }

  @override
  Future<void> setKeepScreenOn(bool on) async {
    try {
      await _window.invokeMethod<void>('setKeepScreenOn', on);
    } catch (_) {}
  }
}

@Riverpod(keepAlive: true)
WindowPlatform windowPlatform(Ref ref) => ChannelWindowPlatform();
