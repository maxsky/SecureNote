// 设置 · 本地数据（M12 阶段 4，D44，docs/15-mobile-client.md 第 4.2 节）：「只在手机解锁时打开」。默认开，
// 打开时手机锁着本地库关着、后台同步和附件续传停下；手机没设锁屏密码时说明不起作用。
// 去掉锁屏密码时系统会删掉密钥的版本上，说明下面另写一句：先同步一次再去掉（2026-12-05 定的事前提醒）。
// 这一项只在这台手机上，App 独有（Web 没有本地库），打开、关掉都不用验证：拿着解锁的手机的人本来就看得到 App 里的数据。
import 'package:cupertino_ui/cupertino_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';

import '../../core/ui/grouped_list.dart';
import '../../core/ui/text_join.dart';
import '../../data/store/store_keys.dart';
import '../../domain/sync/local_data.dart';
import '../../l10n/app_localizations.dart';

class LocalDataSection extends ConsumerWidget {
  const LocalDataSection({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l10n = AppLocalizations.of(context);
    final view = ref.watch(localDataGuardProvider);
    final setting = view.setting;
    // 还没读到手机的情况（刚启动的一瞬间）
    if (setting == null) return const SizedBox.shrink();
    final background = CupertinoColors.secondarySystemGroupedBackground.resolveFrom(context);
    final primary = CupertinoTheme.of(context).primaryColor;
    final footer = switch (setting) {
      UnlockedOnlyState.off => l10n.settingsUnlockedOnlyOff,
      UnlockedOnlyState.noLockScreen => l10n.settingsUnlockedOnlyNoLock,
      UnlockedOnlyState.on =>
        view.sdk != null && screenLockRemovalDeletesKey(view.sdk!)
            ? l10n.sentences([l10n.settingsUnlockedOnlyOn, l10n.settingsUnlockedOnlyRemoveWarning])
            : l10n.settingsUnlockedOnlyOn,
    };
    return CupertinoListSection.insetGrouped(
      header: SectionText.header(l10n.settingsLocalData),
      footer: SectionText.footer(footer, key: const Key('settings-unlocked-only-footer')),
      children: [
        SwitchTile(
          switchKey: const Key('settings-unlocked-only'),
          backgroundColor: background,
          leading: Icon(LucideIcons.smartphone, color: primary),
          title: Text(l10n.settingsUnlockedOnly),
          value: setting == UnlockedOnlyState.on || setting == UnlockedOnlyState.noLockScreen,
          onChanged: (value) => ref.read(localDataGuardProvider.notifier).setUnlockedOnly(value),
        ),
      ],
    );
  }
}
