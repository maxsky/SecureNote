// 验证码器的分组管理（M13 阶段 7 第 5 步）：按住把手拖动调整顺序，点一下改名，左滑删除（要确认：里面的账号回到
// 「未分组」，账号本身不删；分组进「最近删除」）。右上角新建。分组的名字是加密的，那一行画出来时才解开。上了锁就退出。
import 'dart:async';

import 'package:cupertino_ui/cupertino_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';

import '../../core/ui/app_dialog.dart';
import '../../core/ui/grouped_list.dart';
import '../../core/ui/reorderable_group.dart';
import '../../core/ui/ui_kit.dart';
import '../../domain/otp/otp_items.dart';
import '../../l10n/app_localizations.dart';
import 'otp_add.dart' show OtpUnlockedScope;
import 'otp_groups.dart';

class OtpGroupsPage extends ConsumerWidget {
  const OtpGroupsPage({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l10n = AppLocalizations.of(context);
    final listing = ref.watch(otpListingProvider);
    final groups = listing.groups;
    return OtpUnlockedScope(
      child: CupertinoPageScaffold(
        key: const Key('otp-groups-page'),
        backgroundColor: CupertinoColors.systemGroupedBackground,
        navigationBar: CupertinoNavigationBar(
          middle: Text(l10n.otpManageGroups),
          trailing: CupertinoButton(
            key: const Key('otp-groups-new'),
            padding: EdgeInsets.zero,
            onPressed: () => unawaited(createOtpGroup(context, ref)),
            child: Icon(LucideIcons.plus, semanticLabel: l10n.otpNewGroup),
          ),
        ),
        child: SafeArea(
          child: CustomScrollView(
            slivers: [
              if (groups.isEmpty)
                SliverToBoxAdapter(
                  child: EmptyState(icon: LucideIcons.folder, text: l10n.otpGroupsEmpty),
                )
              else
                SliverReorderableGroup(
                  itemCount: groups.length,
                  dividerIndent: 54,
                  itemKey: (i) => ValueKey('otp-group-row-${groups[i].id}'),
                  itemBuilder: (context, i) =>
                      _GroupRow(group: groups[i], accounts: listing.accounts[groups[i].id]?.length ?? 0),
                  onReorder: (from, to) => _guard(l10n, () => ref.read(otpEditorProvider).reorder(groups, from, to)),
                  footer: l10n.otpGroupsFooter,
                ),
            ],
          ),
        ),
      ),
    );
  }
}

Future<void> _guard(AppLocalizations l10n, Future<void> Function() action) async {
  try {
    await action();
  } catch (_) {
    Toast.post(l10n.otpErrorGeneric);
  }
}

class _GroupRow extends ConsumerWidget {
  const _GroupRow({required this.group, required this.accounts});

  final OtpEntry group;
  final int accounts;

  Future<void> _rename(BuildContext context, WidgetRef ref, String current) async {
    final l10n = AppLocalizations.of(context);
    final name = await showCupertinoDialog<String>(
      context: context,
      builder: (_) => OtpGroupNameDialog(title: l10n.otpRenameGroup, action: l10n.otpSave, initial: current),
    );
    if (name == null || name.trim().isEmpty || name.trim() == current) return;
    await _guard(l10n, () async {
      await ref.read(otpEditorProvider).renameGroup(group.id, name.trim());
      Toast.post(l10n.otpGroupRenamed);
    });
  }

  Future<void> _delete(BuildContext context, WidgetRef ref) async {
    final l10n = AppLocalizations.of(context);
    final ok = await showCupertinoDialog<bool>(
      context: context,
      builder: (dialog) => AppDialog(
        title: Text(l10n.otpDeleteGroupTitle),
        content: Text(l10n.otpDeleteGroupMessage(accounts)),
        actions: [
          AppDialogAction(onPressed: () => Navigator.pop(dialog, false), child: Text(l10n.cancel)),
          AppDialogAction(
            key: const Key('otp-group-delete-confirm'),
            isDestructiveAction: true,
            onPressed: () => Navigator.pop(dialog, true),
            child: Text(l10n.otpDelete),
          ),
        ],
      ),
    );
    if (ok != true) return;
    await _guard(l10n, () async {
      await ref.read(otpEditorProvider).delete(group.id);
      Toast.post(l10n.otpGroupDeletedToast);
    });
  }

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l10n = AppLocalizations.of(context);
    final name = ref.watch(otpDetailsProvider(group.id).select((d) => d?.groupName)) ?? '';
    final secondary = CupertinoColors.secondaryLabel.resolveFrom(context);
    return SwipeRow(
      groupTag: 'otp-groups',
      actions: [
        SwipeAction(
          l10n.otpRename,
          LucideIcons.pencil,
          CupertinoColors.systemIndigo,
          () => _rename(context, ref, name),
        ),
        SwipeAction(l10n.otpDelete, LucideIcons.trash2, CupertinoColors.systemRed, () => _delete(context, ref)),
      ],
      child: PressableRow(
        onTap: () => _rename(context, ref, name),
        child: Padding(
          padding: const EdgeInsets.fromLTRB(16, 12, 0, 12),
          child: Row(
            children: [
              Icon(LucideIcons.folder, color: CupertinoTheme.of(context).primaryColor),
              const SizedBox(width: 14),
              Expanded(
                child: Text(
                  name,
                  key: Key('otp-group-name-${group.id}'),
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: const TextStyle(fontSize: 16),
                ),
              ),
              Text(l10n.otpGroupAccounts(accounts), style: TextStyle(fontSize: 13, color: secondary)),
            ],
          ),
        ),
      ),
    );
  }
}
