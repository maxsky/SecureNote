// 启动图标（MainActivity 的 securenote/appIcon，docs/15-mobile-client.md 第 2.1 节）：两套，默认笔尖，用户在设置里换。
// Android 上每套是清单里一个指向 MainActivity 的入口（activity-alias），切换就是改两个入口的启用状态。
// 图形由 tool/launcher_icons.py 生成。
import 'package:flutter/services.dart';

enum AppIcon {
  /// B「笔尖里的钥匙孔」，默认。
  nib,

  /// C「带锁的便签」。
  noteLock,
}

class AppIconSwitcher {
  AppIconSwitcher._();

  static const _channel = MethodChannel('securenote/appIcon');

  /// 现在桌面上用的是哪套。
  static Future<AppIcon> current() async {
    final name = await _channel.invokeMethod<String>('current');
    return AppIcon.values.firstWhere((icon) => icon.name == name, orElse: () => AppIcon.nib);
  }

  /// 换成另一套。换完 App 会从新入口重新打开（旧界面结束、新界面接上同一个引擎），页面状态不丢。
  /// Pixel 启动器上，桌面上已经固定的图标和抽屉里的都跟着换；别的启动器还没验证过。
  static Future<void> set(AppIcon icon) => _channel.invokeMethod<void>('set', icon.name);

  /// 图标的样子（PNG），按这台手机的图标形状裁好，设置页里给用户挑。[size] 是像素。
  static Future<Uint8List?> preview(AppIcon icon, int size) =>
      _channel.invokeMethod<Uint8List>('preview', {'icon': icon.name, 'size': size});
}
