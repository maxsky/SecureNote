// 主题（docs/15-mobile-client.md 第 2.1 节）：Cupertino，主色默认 #2F6FED（和 Web 一致）；
// 打开「跟随手机配色」并且读得到系统的取色时，浅色、深色各用一个系统的颜色。
import 'package:cupertino_ui/cupertino_ui.dart';

import '../platform/system_accent.dart';

const brandColor = Color(0xFF2F6FED);

/// 主色：跟随手机配色时用系统的取色，否则（或读不到时）用 #2F6FED。
Color primaryColor({required bool followSystem, AccentColors? accent}) {
  if (!followSystem || accent == null) return brandColor;
  return CupertinoDynamicColor.withBrightness(color: accent.light, darkColor: accent.dark);
}

CupertinoThemeData appTheme(Color primary) => CupertinoThemeData(primaryColor: primary);
