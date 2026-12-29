// 设置 · 关于（D54）：版本、开源许可（licenses_page.dart）、官网的下载页、检查更新（update_section.dart）。
import 'package:cupertino_ui/cupertino_ui.dart';
import 'package:go_router/go_router.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:url_launcher/url_launcher.dart';

import '../../../core/app_info.dart';
import '../../../core/ui/help_link.dart';
import '../../../l10n/app_localizations.dart';
import '../update_section.dart';
import 'settings_subpage.dart';

class AboutPage extends StatelessWidget {
  const AboutPage({super.key});

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context);
    final background = CupertinoColors.secondarySystemGroupedBackground.resolveFrom(context);
    final primary = CupertinoTheme.of(context).primaryColor;
    return SettingsSubpage(
      key: const Key('settings-about-page'),
      title: l10n.settingsAbout,
      children: [
        CupertinoListSection.insetGrouped(
          children: [
            CupertinoListTile(
              backgroundColor: background,
              title: Text(l10n.settingsVersion),
              additionalInfo: const Text(appVersion, key: Key('settings-version')),
            ),
            CupertinoListTile(
              key: const Key('settings-licenses'),
              backgroundColor: background,
              title: Text(l10n.settingsLicenses),
              trailing: const CupertinoListTileChevron(),
              onTap: () => context.push('/settings/licenses'),
            ),
            CupertinoListTile(
              key: const Key('settings-help'),
              backgroundColor: background,
              title: Text(l10n.settingsHelp),
              trailing: const CupertinoListTileChevron(),
              onTap: () => openHelp(l10n, zh: helpPageZh, en: helpPageEn),
            ),
            CupertinoListTile(
              key: const Key('settings-download-page'),
              backgroundColor: background,
              title: Text(l10n.settingsDownloadPage),
              trailing: Icon(LucideIcons.externalLink, size: 20, color: primary),
              onTap: () => launchUrl(
                Uri.parse(l10n.localeName.startsWith('zh') ? downloadPageZh : downloadPageEn),
                mode: LaunchMode.externalApplication,
              ),
            ),
          ],
        ),
        const UpdateSection(),
      ],
    );
  }
}
