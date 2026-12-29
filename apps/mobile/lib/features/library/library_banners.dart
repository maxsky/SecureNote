// 首页顶上的提示（docs/15-mobile-client.md 第 4.5 节）：要重新登录、同步出了问题，以及同步留下的通知——
// 冲突副本、另存为新笔记、在别处移进了回收站、被服务端拒绝的改动。
// 被拒绝的改动一直显示到用户处理：改好（再写一次就重新推）或者放弃（恢复成服务端的样子）。
// 私密笔记本的首页只显示私密笔记本的通知：通知里不记标题（服务端、本地库都只有密文），用解锁后解开的标题；
// 另有一种「私密笔记本在别处重建过，丢掉了几个没推上去的改动」。
// 普通区的首页另有一条：手机的锁屏密码去掉了，「只在手机解锁时打开」暂时不起作用（M12 阶段 4，D44）。
import 'package:cupertino_ui/cupertino_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:sn_store/sn_store.dart';

import '../../core/ui/ui_kit.dart';
import '../../data/instances/instance_store.dart' show InstanceRecord, lapsedKeep;
import '../../domain/instances/instances_controller.dart';
import '../../domain/library/library_actions.dart';
import '../../domain/library/library_providers.dart';
import '../../domain/library/space.dart';
import '../../domain/sync/local_data.dart';
import '../../domain/sync/sync_controller.dart';
import '../../domain/vault/vault_session.dart';
import '../../l10n/app_localizations.dart';
import '../note/attachment_actions.dart' show uploadFailureReason;
import 'library_widgets.dart';

/// 要重新登录时首页的说明：会话自己失效的，写本地的笔记留到什么时候（D46）；登出了、过了期限清掉了的，写已经清掉
String _needsLoginText(AppLocalizations l10n, WidgetRef ref, InstanceRecord record) {
  final since = record.lapsedAt;
  if (since == null) return l10n.homeNeedsLoginCleared;
  return l10n.homeNeedsLogin(ref.watch(timeFormatProvider).full(since.add(lapsedKeep).millisecondsSinceEpoch));
}

class LibraryBanners extends ConsumerWidget {
  const LibraryBanners({super.key, this.space = Space.normal});

  final Space space;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l10n = AppLocalizations.of(context);
    final record = ref.watch(instancesProvider.select((s) => s.current));
    final sync = ref.watch(syncControllerProvider);
    final notices = ref.watch(syncNoticesProvider(space)).value ?? const [];
    final normal = space == Space.normal;
    final problem = record == null || record.needsLogin || !normal ? null : _syncProblem(l10n, sync);
    final lockScreenRemoved = normal && ref.watch(localDataGuardProvider.select((v) => v.lockScreenRemoved));
    final children = [
      if (normal && record != null && record.needsLogin)
        GestureDetector(
          key: const Key('home-needs-login'),
          onTap: () => context.push('/instances/${record.id}/login'),
          child: Semantics(button: true, child: NoticeBar(_needsLoginText(l10n, ref, record), icon: LucideIcons.logIn)),
        ),
      if (problem != null) NoticeBar(problem, key: const Key('home-sync-status'), icon: LucideIcons.cloudOff),
      // 和下面同步留下的通知一个样子：文字在上，「知道了」在右下
      if (lockScreenRemoved)
        _NoticeFrame(
          key: const Key('home-lock-removed'),
          text: l10n.homeLockScreenRemoved,
          icon: LucideIcons.lockOpen,
          color: CupertinoDynamicColor.resolve(CupertinoColors.systemOrange, context),
          buttons: [
            _NoticeButton(
              l10n.noticeDismiss,
              key: const Key('home-lock-removed-dismiss'),
              onPressed: () => ref.read(localDataGuardProvider.notifier).dismissLockScreenRemoved(),
            ),
          ],
        ),
      for (final notice in notices) _NoticeCard(notice),
    ];
    if (children.isEmpty) return const SliverToBoxAdapter(child: SizedBox.shrink());
    return SliverPadding(
      padding: const EdgeInsets.fromLTRB(16, 8, 16, 0),
      sliver: SliverList.separated(
        itemCount: children.length,
        itemBuilder: (context, index) => ClipRRect(borderRadius: BorderRadius.circular(10), child: children[index]),
        separatorBuilder: (context, index) => const SizedBox(height: 8),
      ),
    );
  }
}

/// 同步出了要告诉用户的问题时的一句话。正在同步、同步好了不占地方（下拉时有转圈）
String? _syncProblem(AppLocalizations l10n, SyncView sync) => switch (sync.status) {
  null || SyncStatus.ok || SyncStatus.busy || SyncStatus.needsLogin => null,
  SyncStatus.offline => l10n.homeSyncOffline,
  SyncStatus.paused => l10n.homeSyncPaused,
  SyncStatus.sessionLocked => l10n.homeSyncLocked,
  SyncStatus.instanceChanged => l10n.homeInstanceChanged,
  SyncStatus.serverTooOld => l10n.homeServerTooOld,
  SyncStatus.appTooOld => l10n.homeAppTooOld,
  SyncStatus.wrongOrigin || SyncStatus.failed => l10n.homeSyncFailed,
};

class _NoticeCard extends ConsumerWidget {
  const _NoticeCard(this.notice);

  final SyncNoticeRow notice;

  String _reason(AppLocalizations l10n) => switch (notice.code) {
    'too_large' => l10n.noticeRejectedTooLarge,
    'invalid_request' => l10n.noticeRejectedInvalid,
    _ => l10n.noticeRejectedOther,
  };

  /// 私密笔记本的通知没有标题：用解锁后解开的（条目已经不在了的，按「无标题」）
  String _vaultTitle(VaultIndex? index) {
    final id = notice.entityId;
    if (id == null || index == null) return '';
    if (notice.entity == 'folder') {
      for (final folder in index.folders) {
        if (folder.id == id) return folder.name;
      }
      return '';
    }
    return index.notes[id]?.title ?? '';
  }

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l10n = AppLocalizations.of(context);
    final space = SpaceScope.of(context);
    final actions = ref.read(libraryActionsProvider(space));
    final raw = space == Space.vault ? _vaultTitle(ref.watch(vaultIndexProvider)) : notice.title;
    // 附件的通知里 title 是文件名
    final title = notice.entity == 'note' ? noteTitle(l10n, raw) : raw;
    final rejected = notice.kind == NoticeKind.rejected;
    final text = switch (notice.kind) {
      NoticeKind.vaultReset => l10n.noticeVaultReset(int.tryParse(notice.code ?? '') ?? 0),
      // 本地库的密钥失效、删库重建（D44）：上次关库时记下的没推上去的条数，不知道时不说数
      NoticeKind.storeReset => switch (int.tryParse(notice.code ?? '')) {
        null => l10n.noticeStoreResetUnknown,
        0 => l10n.noticeStoreResetNone,
        final count => l10n.noticeStoreReset(count),
      },
      NoticeKind.conflictCopy => l10n.noticeConflictCopy(title),
      NoticeKind.savedAsNew => l10n.noticeSavedAsNew(title),
      NoticeKind.trashedElsewhere => l10n.noticeTrashedElsewhere(title),
      // 私密附件的名称在密文里，通知里不记
      NoticeKind.uploadFailed when space == Space.vault => l10n.noticeVaultUploadFailed(
        uploadFailureReason(l10n, notice.code),
      ),
      NoticeKind.uploadFailed => l10n.noticeUploadFailed(title, uploadFailureReason(l10n, notice.code)),
      _ => l10n.noticeRejected(title, _reason(l10n)),
    };
    final color = CupertinoDynamicColor.resolve(
      rejected || notice.kind == NoticeKind.uploadFailed ? CupertinoColors.systemRed : CupertinoColors.systemOrange,
      context,
    );
    final id = notice.entityId;
    final canOpen = id != null && notice.entity == 'note' && notice.kind != NoticeKind.trashedElsewhere;

    Future<void> open() async {
      if (id == null) return;
      if (notice.entity == 'folder') {
        final folder = ref.read(folderTreeProvider(space)).value?.byId[id];
        if (folder != null) await renameFolderFlow(context, ref, folder);
        return;
      }
      if (!rejected) await actions.markNoticeSeen(notice.id);
      // 被拒绝的：去修改，直接进编辑
      if (context.mounted) await context.push(spacePath(space, rejected ? '/notes/$id?edit=1' : '/notes/$id'));
    }

    Future<void> discard() async {
      if (id == null) return;
      await discardRejectedFlow(context, ref, id: id, folder: notice.entity == 'folder', title: title);
    }

    return _NoticeFrame(
      key: Key('notice-${notice.id}'),
      text: text,
      icon: rejected ? LucideIcons.circleAlert : LucideIcons.info,
      color: color,
      buttons: [
        if (rejected && id != null) ...[
          _NoticeButton(l10n.noticeFix, key: Key('notice-fix-${notice.id}'), onPressed: open),
          _NoticeButton(
            ref.watch(neverSavedProvider(space, id, folder: notice.entity == 'folder')).value ?? false
                ? l10n.noticeDiscardNew
                : l10n.noticeDiscardEdit,
            key: Key('notice-discard-${notice.id}'),
            onPressed: discard,
          ),
        ] else ...[
          if (canOpen) _NoticeButton(l10n.noticeOpen, key: Key('notice-open-${notice.id}'), onPressed: open),
          _NoticeButton(
            l10n.noticeDismiss,
            key: Key('notice-dismiss-${notice.id}'),
            onPressed: () => actions.markNoticeSeen(notice.id),
          ),
        ],
      ],
    );
  }
}

/// 首页上的一条通知：图标和文字在上，按钮在右下（同步留下的通知、锁屏密码去掉了的提示共用）
class _NoticeFrame extends StatelessWidget {
  const _NoticeFrame({super.key, required this.text, required this.icon, required this.color, required this.buttons});

  final String text;
  final IconData icon;
  final Color color;
  final List<Widget> buttons;

  @override
  Widget build(BuildContext context) => Semantics(
    container: true,
    liveRegion: true,
    child: Container(
      color: color.withValues(alpha: 0.12),
      padding: const EdgeInsets.fromLTRB(14, 10, 8, 4),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Padding(
                padding: const EdgeInsets.only(top: 2),
                child: Icon(icon, size: 16, color: color),
              ),
              const SizedBox(width: 8),
              Expanded(
                child: Text(text, style: TextStyle(fontSize: 14, height: 1.4, color: color)),
              ),
            ],
          ),
          Wrap(alignment: WrapAlignment.end, children: buttons),
        ],
      ),
    ),
  );
}

class _NoticeButton extends StatelessWidget {
  const _NoticeButton(this.label, {super.key, required this.onPressed});

  final String label;
  final VoidCallback onPressed;

  @override
  Widget build(BuildContext context) => CupertinoButton(
    padding: const EdgeInsets.symmetric(horizontal: 10),
    minimumSize: const Size(44, 36),
    onPressed: onPressed,
    child: Text(label, style: const TextStyle(fontSize: 15)),
  );
}
