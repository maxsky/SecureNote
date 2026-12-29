// 设置里的「时间显示」（2026-12-14 定的，和 Web 的偏好一样）：界面上的具体时间按本地时间还是 UTC 显示，默认本地。
// 存在服务端偏好里，所有设备共用，改的时候要连上服务器（core/ui/time_format.dart）。
import 'package:cupertino_ui/cupertino_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';

import '../../core/ui/dialogs.dart';
import '../../core/ui/grouped_list.dart';
import '../../core/ui/ui_kit.dart';
import '../../domain/library/library_actions.dart';
import '../../domain/library/library_providers.dart';
import '../../domain/library/space.dart';
import '../../l10n/app_localizations.dart';
import '../library/library_widgets.dart' show describeLibraryFailure;

class TimeDisplaySection extends ConsumerWidget {
  const TimeDisplaySection({super.key, required this.canChange});

  /// 连着实例、不用重新登录时才能改
  final bool canChange;

  static List<(String, String)> options(AppLocalizations l10n) => [
    ('local', l10n.settingsTimeDisplayLocal),
    ('utc', l10n.settingsTimeDisplayUtc),
  ];

  void _pick(BuildContext context, WidgetRef ref, String current) {
    final l10n = AppLocalizations.of(context);
    showActionSheet(
      context,
      title: l10n.settingsTimeDisplay,
      actions: [
        for (final (value, label) in options(l10n))
          SheetAction(
            label,
            value == current ? LucideIcons.check : LucideIcons.clock,
            () async {
              if (value == current) return;
              try {
                await ref.read(libraryActionsProvider(Space.normal)).updateTimeDisplay(value);
              } on LibraryActionException catch (error) {
                Toast.post(describeLibraryFailure(l10n, error.reason));
              }
            },
            selected: value == current,
            key: Key('time-display-$value'),
          ),
      ],
    );
  }

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l10n = AppLocalizations.of(context);
    final background = CupertinoColors.secondarySystemGroupedBackground.resolveFrom(context);
    final primary = CupertinoTheme.of(context).primaryColor;
    final current = ref.watch(libraryPreferencesProvider.select((p) => p.timeDisplay));
    final label = options(l10n).firstWhere((o) => o.$1 == current, orElse: () => options(l10n).first).$2;
    return CupertinoListSection.insetGrouped(
      header: SectionText.header(l10n.settingsTime),
      footer: SectionText.footer(l10n.settingsTimeDisplayFooter),
      children: [
        CupertinoListTile(
          key: const Key('settings-time-display'),
          backgroundColor: background,
          leading: Icon(LucideIcons.clock, color: primary),
          title: Text(l10n.settingsTimeDisplay),
          additionalInfo: Text(label),
          trailing: const CupertinoListTileChevron(),
          onTap: canChange ? () => _pick(context, ref, current) : null,
        ),
      ],
    );
  }
}
