// 设置 · 关于里的更新（D57）：多久检查一次、立即检查；下载时显示进度，点了可以停；下好了点了安装。
import 'dart:async';

import 'package:cupertino_ui/cupertino_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';

import '../../core/platform/update_platform.dart';
import '../../core/ui/app_dialog.dart';
import '../../core/ui/dialogs.dart';
import '../../core/ui/grouped_list.dart';
import '../../core/ui/ui_kit.dart';
import '../../data/settings/app_settings.dart';
import '../../domain/update/app_update.dart';
import '../../l10n/app_localizations.dart';
import '../update/update_prompt.dart';

class UpdateSection extends ConsumerWidget {
  const UpdateSection({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l10n = AppLocalizations.of(context);
    final background = CupertinoColors.secondarySystemGroupedBackground.resolveFrom(context);
    final primary = CupertinoTheme.of(context).primaryColor;
    final days = ref.watch(updateCheckDaysProvider);
    final checking = ref.watch(updateCheckerProvider);
    final download = ref.watch(updateDownloadProvider);
    final (String label, VoidCallback? onTap) = switch (download.phase) {
      UpdatePhase.downloading => (
        l10n.settingsUpdateDownloading(download.percent),
        () => unawaited(_confirmStop(context, ref)),
      ),
      UpdatePhase.ready => (
        l10n.settingsUpdateInstall(download.version ?? ''),
        () => unawaited(ref.read(updateDownloadProvider.notifier).install()),
      ),
      _ when checking => (l10n.settingsUpdateChecking, null),
      _ => (l10n.settingsUpdateNow, () => unawaited(_checkNow(context, ref))),
    };
    return CupertinoListSection.insetGrouped(
      footer: SectionText.footer(l10n.settingsUpdateFooter),
      children: [
        CupertinoListTile(
          key: const Key('settings-update-days'),
          backgroundColor: background,
          title: Text(l10n.settingsUpdateCheck),
          additionalInfo: Text(_daysText(l10n, days)),
          trailing: const CupertinoListTileChevron(),
          onTap: () => _pickDays(context, ref, days),
        ),
        CupertinoListTile(
          key: const Key('settings-update-now'),
          backgroundColor: background,
          title: Text(label, style: onTap == null ? null : TextStyle(color: primary)),
          trailing: checking ? const CupertinoActivityIndicator() : null,
          onTap: onTap,
        ),
      ],
    );
  }

  static String _daysText(AppLocalizations l10n, int days) =>
      days == 0 ? l10n.settingsUpdateOff : l10n.settingsUpdateEvery(days);

  void _pickDays(BuildContext context, WidgetRef ref, int current) {
    final l10n = AppLocalizations.of(context);
    unawaited(
      showActionSheet(
        context,
        title: l10n.settingsUpdateCheck,
        actions: [
          for (final days in AppSettings.updateCheckIntervals)
            SheetAction(
              _daysText(l10n, days),
              days == 0 ? LucideIcons.bellOff : LucideIcons.calendarClock,
              () => unawaited(ref.read(updateCheckDaysProvider.notifier).set(days)),
              selected: days == current,
              key: Key('update-days-$days'),
            ),
        ],
      ),
    );
  }

  Future<void> _checkNow(BuildContext context, WidgetRef ref) async {
    final l10n = AppLocalizations.of(context);
    final result = await ref.read(updateCheckerProvider.notifier).check();
    if (!context.mounted) return;
    switch (result) {
      case UpdateFound(:final release):
        await showUpdateDialog(context, ref, release);
      case UpdateNone():
        Toast.post(l10n.updateLatest);
      case UpdateNeedsNewerAndroid(:final version):
        Toast.post(l10n.updateAndroidTooOld(version));
      case UpdateCheckFailed(:final problem):
        Toast.post(switch (problem) {
          UpdateCheckProblem.needsLogin => l10n.updateNeedsLogin,
          UpdateCheckProblem.instanceTooOld => l10n.updateInstanceTooOld,
          UpdateCheckProblem.unreachable => l10n.updateInstanceUnreachable,
          UpdateCheckProblem.unavailable => l10n.updateUnavailable,
        });
    }
  }

  Future<void> _confirmStop(BuildContext context, WidgetRef ref) async {
    final l10n = AppLocalizations.of(context);
    final stop = await showCupertinoDialog<bool>(
      context: context,
      builder: (context) => AppDialog(
        title: Text(l10n.updateStopTitle),
        actions: [
          AppDialogAction(
            key: const Key('update-stop-keep'),
            onPressed: () => Navigator.of(context).pop(false),
            child: Text(l10n.updateStopKeep),
          ),
          AppDialogAction(
            key: const Key('update-stop'),
            isDestructiveAction: true,
            onPressed: () => Navigator.of(context).pop(true),
            child: Text(l10n.updateStopConfirm),
          ),
        ],
      ),
    );
    if (stop == true && context.mounted) await ref.read(updateDownloadProvider.notifier).cancel();
  }
}
