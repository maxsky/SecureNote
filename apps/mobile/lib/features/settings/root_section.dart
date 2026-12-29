// 设置 · root 检测（M13 阶段 1，docs/05-threat-model.md 第 8.6 节）：「检测到 root 时提醒」，默认开；提醒框上点了
// 「不再提醒」的在这里重新打开。说明里写这次的检查结果和密钥证明的结论（只看结果，不用另开一页）。
// 只在这台手机上，打开、关掉都不用验证：它只管提不提醒，不改变任何保护。
import 'package:cupertino_ui/cupertino_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';

import '../../core/ui/grouped_list.dart';
import '../../core/ui/text_join.dart';
import '../../domain/device/root_check.dart';
import '../../l10n/app_localizations.dart';
import '../device/root_warning.dart';

class RootSection extends ConsumerWidget {
  const RootSection({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l10n = AppLocalizations.of(context);
    final background = CupertinoColors.secondarySystemGroupedBackground.resolveFrom(context);
    final primary = CupertinoTheme.of(context).primaryColor;
    return CupertinoListSection.insetGrouped(
      header: SectionText.header(l10n.settingsRoot),
      footer: SectionText.footer(
        l10n.sentences([l10n.settingsRootFooter, rootStatusText(l10n, ref.watch(rootAssessmentProvider))]),
        key: const Key('settings-root-footer'),
      ),
      children: [
        SwitchTile(
          switchKey: const Key('settings-root-warning'),
          backgroundColor: background,
          leading: Icon(LucideIcons.shieldAlert, color: primary),
          title: Text(l10n.settingsRootWarning),
          value: ref.watch(rootWarningProvider),
          onChanged: (value) => ref.read(rootWarningProvider.notifier).set(value),
        ),
      ],
    );
  }
}
