// 验证码器的「最近删除」（M13 阶段 7 第 5 步）：删掉的账号和分组，新删的在前，每条写着还有几天彻底删除。
// 点一下或左滑：恢复、彻底删除；右上角全部彻底删除。彻底删除先确认、再验证一次身份（2026-12-14 定的，otp_verify.dart）。
// 保留几天所有手机共用，默认 90 天，可以在这里或设置里改
// （otp_retention.dart）。满了天数的由 OtpExpiry 自动彻底删除。上了锁就退出。
import 'dart:async';

import 'package:cupertino_ui/cupertino_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';

import '../../core/ui/app_dialog.dart';
import '../../core/ui/grouped_list.dart';
import '../../core/ui/ui_kit.dart';
import '../../domain/otp/otp_items.dart';
import '../../l10n/app_localizations.dart';
import 'otp_add.dart' show OtpUnlockedScope;
import 'otp_icon.dart';
import 'otp_list.dart';
import 'otp_retention.dart';
import 'otp_verify.dart';

class OtpDeletedPage extends ConsumerWidget {
  const OtpDeletedPage({super.key});

  Future<void> _purgeAll(BuildContext context, WidgetRef ref, List<OtpEntry> deleted) async {
    final l10n = AppLocalizations.of(context);
    if (!await confirmOtpPurge(context, title: l10n.otpPurgeAllTitle(deleted.length))) return;
    if (!await verifyOtpOwner(ref, l10n, title: l10n.otpPurgeAuthTitle, reason: l10n.otpPurgeAuthReason)) return;
    try {
      await ref.read(otpEditorProvider).purgeAll([for (final e in deleted) e.id]);
      Toast.post(l10n.otpPurged);
    } catch (_) {
      Toast.post(l10n.otpErrorGeneric);
    }
  }

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l10n = AppLocalizations.of(context);
    final listing = ref.watch(otpListingProvider);
    final deleted = listing.deleted;
    return OtpUnlockedScope(
      child: CupertinoPageScaffold(
        key: const Key('otp-deleted-page'),
        backgroundColor: CupertinoColors.systemGroupedBackground,
        navigationBar: CupertinoNavigationBar(
          middle: Text(l10n.otpRecentlyDeleted),
          trailing: deleted.isEmpty
              ? null
              : CupertinoButton(
                  key: const Key('otp-purge-all'),
                  padding: EdgeInsets.zero,
                  onPressed: () => _purgeAll(context, ref, deleted),
                  child: Icon(LucideIcons.trash2, semanticLabel: l10n.otpPurgeAll),
                ),
        ),
        child: SafeArea(
          child: CustomScrollView(
            slivers: [
              if (deleted.isEmpty)
                SliverToBoxAdapter(
                  child: EmptyState(icon: LucideIcons.trash2, text: l10n.otpDeletedEmpty),
                )
              else
                SliverInsetGroup(
                  itemCount: deleted.length,
                  dividerIndent: 70,
                  itemBuilder: (context, i) =>
                      _DeletedRow(key: ValueKey('otp-deleted-${deleted[i].id}'), entry: deleted[i]),
                  footer: l10n.otpDeletedFooter(listing.retentionDays),
                ),
              SliverToBoxAdapter(
                child: Padding(
                  padding: const EdgeInsets.only(top: 8, bottom: 24),
                  child: CupertinoButton(
                    key: const Key('otp-change-retention'),
                    onPressed: () => unawaited(editOtpRetention(context, ref)),
                    child: Text(l10n.otpChangeRetention),
                  ),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

/// 彻底删除之前确认：找不回来，所有手机上都会删掉
Future<bool> confirmOtpPurge(BuildContext context, {String? title}) async {
  final l10n = AppLocalizations.of(context);
  final ok = await showCupertinoDialog<bool>(
    context: context,
    builder: (dialog) => AppDialog(
      title: Text(title ?? l10n.otpPurgeTitle),
      content: Text(l10n.otpPurgeMessage),
      actions: [
        AppDialogAction(onPressed: () => Navigator.pop(dialog, false), child: Text(l10n.cancel)),
        AppDialogAction(
          key: const Key('otp-purge-confirm'),
          isDestructiveAction: true,
          onPressed: () => Navigator.pop(dialog, true),
          child: Text(l10n.otpPurge),
        ),
      ],
    ),
  );
  return ok == true;
}

class _DeletedRow extends ConsumerWidget {
  const _DeletedRow({super.key, required this.entry});

  final OtpEntry entry;

  Future<void> _restore(WidgetRef ref, AppLocalizations l10n) async {
    try {
      await ref.read(otpEditorProvider).restore(entry.id);
      Toast.post(l10n.otpRestored);
    } catch (_) {
      Toast.post(l10n.otpErrorGeneric);
    }
  }

  Future<void> _purge(BuildContext context, WidgetRef ref, AppLocalizations l10n) async {
    if (!await confirmOtpPurge(context)) return;
    if (!await verifyOtpOwner(ref, l10n, title: l10n.otpPurgeAuthTitle, reason: l10n.otpPurgeAuthReason)) return;
    try {
      await ref.read(otpEditorProvider).purge(entry.id);
      Toast.post(l10n.otpPurged);
    } catch (_) {
      Toast.post(l10n.otpErrorGeneric);
    }
  }

  Future<void> _actions(BuildContext context, WidgetRef ref) async {
    final l10n = AppLocalizations.of(context);
    await showCupertinoModalPopup<void>(
      context: context,
      builder: (sheet) => CupertinoActionSheet(
        actions: [
          CupertinoActionSheetAction(
            key: const Key('otp-restore'),
            onPressed: () {
              Navigator.pop(sheet);
              unawaited(_restore(ref, l10n));
            },
            child: Text(l10n.otpRestore),
          ),
          CupertinoActionSheetAction(
            key: const Key('otp-purge'),
            isDestructiveAction: true,
            onPressed: () {
              Navigator.pop(sheet);
              unawaited(_purge(context, ref, l10n));
            },
            child: Text(l10n.otpPurge),
          ),
        ],
        cancelButton: CupertinoActionSheetAction(onPressed: () => Navigator.pop(sheet), child: Text(l10n.cancel)),
      ),
    );
  }

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l10n = AppLocalizations.of(context);
    final details = ref.watch(otpDetailsProvider(entry.id));
    final now = ref.read(otpEditorProvider).expiryNow;
    final daysLeft = ref.watch(otpListingProvider.select((l) => l.daysLeft(entry, now)));
    final secondary = CupertinoColors.secondaryLabel.resolveFrom(context);
    final group = entry.isGroup;
    final name = details == null
        ? l10n.otpReadOnly
        : group
        ? details.groupName
        : otpTitle(l10n, details);
    final subtitle = group ? l10n.otpDeletedGroupLabel : details?.accountName ?? '';
    final left = daysLeft > 0 ? l10n.otpDaysLeft(daysLeft) : l10n.otpDaysLeftNow;
    return SwipeRow(
      groupTag: 'otp-deleted',
      actions: [
        SwipeAction(l10n.otpRestore, LucideIcons.undo2, CupertinoColors.systemBlue, () => _restore(ref, l10n)),
        SwipeAction(l10n.otpPurge, LucideIcons.trash2, CupertinoColors.systemRed, () => _purge(context, ref, l10n)),
      ],
      child: PressableRow(
        onTap: () => _actions(context, ref),
        child: Padding(
          padding: const EdgeInsets.fromLTRB(16, 12, 16, 12),
          child: Row(
            children: [
              if (group)
                SizedBox.square(
                  dimension: 40,
                  child: Icon(LucideIcons.folder, color: CupertinoColors.systemGrey.resolveFrom(context)),
                )
              else
                OtpItemIcon(details: details),
              const SizedBox(width: 14),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(name, maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 16)),
                    if (subtitle.isNotEmpty && subtitle != name)
                      Text(
                        subtitle,
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: TextStyle(fontSize: 13, color: secondary),
                      ),
                  ],
                ),
              ),
              const SizedBox(width: 8),
              Text(
                left,
                key: Key('otp-days-left-${entry.id}'),
                style: TextStyle(fontSize: 13, color: secondary),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
