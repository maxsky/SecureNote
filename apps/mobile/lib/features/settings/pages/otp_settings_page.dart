// 设置 · 验证码器（D54）：直接显示验证码、显示下一个验证码、图标、最近删除，原来设置页上的那几组（otp_section.dart）。
// 实例支持验证码器时设置里才有这一项。
import 'package:cupertino_ui/cupertino_ui.dart';

import '../../../l10n/app_localizations.dart';
import '../otp_section.dart';
import 'settings_subpage.dart';

class OtpSettingsPage extends StatelessWidget {
  const OtpSettingsPage({super.key});

  @override
  Widget build(BuildContext context) => SettingsSubpage(
    key: const Key('settings-otp-page'),
    title: AppLocalizations.of(context).settingsOtp,
    children: const [OtpSettingsSection()],
  );
}
