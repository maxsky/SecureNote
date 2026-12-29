// 打开官网的帮助：用系统的 Custom Tabs 盖在 App 上面，关掉就回到原来的页面，右上角的菜单可以改用浏览器打开。
// 手机上没有支持 Custom Tabs 的浏览器时直接用浏览器打开（插件自己的后备是没有地址栏和菜单的网页，不用它）。
import 'package:url_launcher/url_launcher.dart';

import '../../l10n/app_localizations.dart';

/// 按界面语言打开中文或英文的那一页（地址在 core/app_info.dart）
Future<void> openHelp(AppLocalizations l10n, {required String zh, required String en}) async {
  final inApp = await supportsLaunchMode(LaunchMode.inAppBrowserView);
  await launchUrl(
    Uri.parse(l10n.localeName.startsWith('zh') ? zh : en),
    mode: inApp ? LaunchMode.inAppBrowserView : LaunchMode.externalApplication,
  );
}
