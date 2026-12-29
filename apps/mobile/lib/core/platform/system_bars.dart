// 全面屏和系统栏（docs/15-mobile-client.md 第 2.1 节），全屏阅读时把系统栏藏起来（D49）。
import 'package:flutter/services.dart';

/// 全屏阅读开着：状态栏、导航栏藏起来，从屏幕边缘滑一下临时出来
bool _immersive = false;

/// 全面屏：内容画到状态栏、导航栏底下（Android 15 起系统强制，更早的版本默认不是），状态栏、导航栏透明。
///
/// 启动时设一次，每次回到前台再设一次。系统重建界面时（换壁纸配色、换启动图标），新的界面接上常驻的引擎，
/// Flutter 只重发图标的深浅，全面屏和状态栏的颜色会丢：Android 14 及以下状态栏变成灰底、导航栏多一条白底。
/// 全屏阅读开着时切走再回来，仍旧藏着系统栏。
/// 图标的深浅由页面上的 AnnotatedRegion 决定（app.dart、导航栏）。
Future<void> applySystemBars() async {
  await SystemChrome.setEnabledSystemUIMode(_immersive ? SystemUiMode.immersiveSticky : SystemUiMode.edgeToEdge);
  SystemChrome.setSystemUIOverlayStyle(
    const SystemUiOverlayStyle(statusBarColor: Color(0x00000000), systemNavigationBarColor: Color(0x00000000)),
  );
}

/// 进、出全屏阅读
Future<void> setImmersive(bool on) async {
  if (_immersive == on) return;
  _immersive = on;
  await applySystemBars();
}
