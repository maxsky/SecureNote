// 实例列表（docs/15-mobile-client.md 第 3.2 节）：切换、添加、改服务令牌、移除。同一时刻只有一个当前实例。
import 'package:cupertino_ui/cupertino_ui.dart';
import 'package:flutter/semantics.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';

import '../../core/ui/ui_kit.dart';
import '../../data/instances/instance_store.dart';
import '../../domain/instances/instances_controller.dart';
import '../../l10n/app_localizations.dart';
import '../../core/ui/app_dialog.dart';
import '../../core/ui/dialogs.dart';

class InstancesPage extends ConsumerWidget {
  const InstancesPage({super.key});

  Future<void> _remove(BuildContext context, WidgetRef ref, InstanceRecord record) async {
    final l10n = AppLocalizations.of(context);
    final pending = await ref.read(instancesProvider.notifier).unsyncedCount(record.id);
    if (!context.mounted) return;
    final confirmed = await showCupertinoModalPopup<bool>(
      context: context,
      builder: (context) => CupertinoActionSheet(
        title: Text(l10n.instancesRemoveTitle(record.title)),
        message: Text(
          [l10n.instancesRemoveMessage, if (pending > 0) l10n.instancesRemovePending(pending)].join('\n\n'),
        ),
        actions: [
          CupertinoActionSheetAction(
            key: const Key('instances-remove-confirm'),
            isDestructiveAction: true,
            onPressed: () => Navigator.of(context).pop(true),
            child: Text(l10n.instancesRemove),
          ),
        ],
        cancelButton: CupertinoActionSheetAction(
          onPressed: () => Navigator.of(context).pop(false),
          child: Text(l10n.cancel),
        ),
      ),
    );
    if (confirmed != true || !context.mounted) return;
    final instances = ref.read(instancesProvider.notifier);
    // 先吊销、需要时先提示，最后才删本地：删掉最后一个实例时路由马上回到连接页，这一页就不在了
    final revoked = await instances.revokeSession(record.id);
    if (!context.mounted) return;
    if (revoked) {
      Toast.show(context, l10n.instancesRemoved);
    } else {
      await showCupertinoDialog<void>(
        context: context,
        builder: (context) => AppDialog(
          content: Text(l10n.instancesRemoveOffline),
          actions: [
            AppDialogAction(isDefaultAction: true, onPressed: () => Navigator.of(context).pop(), child: Text(l10n.ok)),
          ],
        ),
      );
    }
    await instances.forget(record.id);
  }

  void _openToken(BuildContext context, InstanceRecord record) => context.push('/instances/${record.id}/service-token');

  /// 「⋯」：和左滑一样的两项
  Future<void> _more(BuildContext context, WidgetRef ref, InstanceRecord record) {
    final l10n = AppLocalizations.of(context);
    return showActionSheet(
      context,
      title: record.title,
      actions: [
        SheetAction(
          l10n.instancesServiceToken,
          LucideIcons.keyRound,
          () => _openToken(context, record),
          key: const Key('instance-token'),
        ),
        SheetAction(
          l10n.instancesRemove,
          LucideIcons.trash2,
          () => _remove(context, ref, record),
          destructive: true,
          key: const Key('instance-remove'),
        ),
      ],
    );
  }

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l10n = AppLocalizations.of(context);
    final snapshot = ref.watch(instancesProvider);
    final rowBackground = CupertinoColors.secondarySystemGroupedBackground.resolveFrom(context);
    final secondary = CupertinoColors.secondaryLabel.resolveFrom(context);
    return CupertinoPageScaffold(
      backgroundColor: CupertinoColors.systemGroupedBackground,
      child: CustomScrollView(
        slivers: [
          CupertinoSliverNavigationBar(largeTitle: Text(l10n.instancesTitle)),
          SliverSafeArea(
            top: false,
            sliver: SliverList.list(
              children: [
                if (snapshot.records.isNotEmpty)
                  CupertinoListSection.insetGrouped(
                    children: [
                      for (final record in snapshot.records)
                        Semantics(
                          container: true,
                          selected: record.id == snapshot.currentId,
                          customSemanticsActions: {
                            CustomSemanticsAction(label: l10n.instancesServiceToken): () => _openToken(context, record),
                            CustomSemanticsAction(label: l10n.instancesRemove): () => _remove(context, ref, record),
                          },
                          child: SwipeRow(
                            groupTag: 'instances',
                            // 「Service token」比别处的长
                            actionExtent: 0.25,
                            actions: [
                              SwipeAction(
                                l10n.instancesServiceToken,
                                LucideIcons.keyRound,
                                CupertinoColors.systemBlue,
                                () => _openToken(context, record),
                              ),
                              SwipeAction(
                                l10n.instancesRemove,
                                LucideIcons.trash2,
                                CupertinoColors.systemRed,
                                () => _remove(context, ref, record),
                              ),
                            ],
                            child: CupertinoListTile(
                              key: Key('instance-${record.id}'),
                              backgroundColor: rowBackground,
                              // 两行字，上下留空：左滑出来的按钮（图标加文字）也才不挤
                              padding: const EdgeInsetsDirectional.fromSTEB(20, 10, 4, 10),
                              title: Text(record.title),
                              subtitle: Text(record.origin, style: TextStyle(color: secondary)),
                              additionalInfo: record.needsLogin
                                  ? Tag(l10n.instancesNeedsLogin, color: CupertinoColors.systemOrange)
                                  : null,
                              trailing: Row(
                                mainAxisSize: MainAxisSize.min,
                                children: [
                                  if (record.id == snapshot.currentId)
                                    Icon(
                                      LucideIcons.check,
                                      semanticLabel: l10n.instancesCurrent,
                                      color: CupertinoTheme.of(context).primaryColor,
                                    ),
                                  // 左滑不是人人都知道（安卓上少见），看得见的入口放这里，和文件夹那一行一样
                                  CupertinoButton(
                                    key: Key('instance-more-${record.id}'),
                                    padding: EdgeInsets.zero,
                                    minimumSize: const Size(44, 36),
                                    onPressed: () => _more(context, ref, record),
                                    child: Icon(
                                      LucideIcons.ellipsis,
                                      size: 20,
                                      color: secondary,
                                      semanticLabel: l10n.libraryMore,
                                    ),
                                  ),
                                ],
                              ),
                              onTap: () async {
                                await ref.read(instancesProvider.notifier).switchTo(record.id);
                                if (context.mounted) context.go('/');
                              },
                            ),
                          ),
                        ),
                    ],
                  ),
                CupertinoListSection.insetGrouped(
                  children: [
                    CupertinoListTile(
                      key: const Key('instances-add'),
                      backgroundColor: rowBackground,
                      leading: Icon(LucideIcons.plus, color: CupertinoTheme.of(context).primaryColor),
                      title: Text(l10n.instancesAdd),
                      onTap: () => context.push('/connect'),
                    ),
                  ],
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}
