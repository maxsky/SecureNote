// 私密笔记本首页顶上的那一条（照移动 Web 的 VaultBanner）：一眼看得出现在是在私密笔记本里，右边是上锁。
// 有解不开的条目时多一个按钮，点开从底部弹出是哪些：文件夹改个名就修好；笔记只能彻底删除。
import 'package:cupertino_ui/cupertino_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:sn_store/sn_store.dart';

import '../../core/ui/dialogs.dart';
import '../../core/ui/grouped_list.dart';
import '../../domain/library/library_providers.dart';
import '../../core/ui/ui_kit.dart';
import '../../domain/library/library_actions.dart';
import '../../domain/library/space.dart';
import '../../domain/vault/vault_session.dart';
import '../../l10n/app_localizations.dart';
import '../library/library_widgets.dart';

class VaultBanner extends ConsumerStatefulWidget {
  const VaultBanner({super.key});

  @override
  ConsumerState<VaultBanner> createState() => _VaultBannerState();
}

class _VaultBannerState extends ConsumerState<VaultBanner> {
  bool _locking = false;

  Future<void> _lock() async {
    if (_locking) return;
    setState(() => _locking = true);
    try {
      await ref.read(vaultSessionProvider.notifier).lock(VaultLockReason.manual);
    } finally {
      if (mounted) setState(() => _locking = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context);
    final broken = ref.watch(vaultIndexProvider.select((index) => index?.broken ?? const <BrokenItem>[]));
    final orange = CupertinoColors.systemOrange.resolveFrom(context);
    final red = CupertinoColors.systemRed.resolveFrom(context);
    return SliverPadding(
      padding: const EdgeInsets.fromLTRB(16, 8, 16, 0),
      sliver: SliverToBoxAdapter(
        child: Container(
          key: const Key('vault-banner'),
          padding: const EdgeInsets.fromLTRB(14, 4, 4, 4),
          decoration: BoxDecoration(
            color: CupertinoColors.secondarySystemGroupedBackground.resolveFrom(context),
            borderRadius: BorderRadius.circular(10),
          ),
          child: Row(
            children: [
              Icon(LucideIcons.lockKeyholeOpen, size: 18, color: orange),
              const SizedBox(width: 8),
              Expanded(
                child: Text(
                  l10n.vaultName,
                  key: const Key('vault-badge'),
                  style: TextStyle(color: orange),
                ),
              ),
              if (broken.isNotEmpty)
                CupertinoButton(
                  key: const Key('vault-broken'),
                  padding: const EdgeInsets.symmetric(horizontal: 8),
                  minimumSize: const Size(44, 40),
                  onPressed: () => _showBroken(context),
                  child: Text(l10n.vaultBrokenCount(broken.length), style: TextStyle(fontSize: 14, color: red)),
                ),
              CupertinoButton(
                key: const Key('vault-lock'),
                padding: const EdgeInsets.symmetric(horizontal: 10),
                minimumSize: const Size(44, 40),
                onPressed: _locking ? null : _lock,
                child: Row(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    if (_locking)
                      const CupertinoActivityIndicator(radius: 8)
                    else
                      Icon(LucideIcons.lock, size: 16, color: orange),
                    const SizedBox(width: 4),
                    Text(l10n.vaultLock, style: TextStyle(fontSize: 15, color: orange)),
                  ],
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }

  void _showBroken(BuildContext context) {
    showCupertinoModalPopup<void>(
      context: context,
      // 面板挂在根导航器上，不在私密笔记本的页面下面：把空间带过去
      builder: (_) => const SpaceScope(space: Space.vault, child: _BrokenSheet()),
    );
  }
}

class _BrokenSheet extends ConsumerStatefulWidget {
  const _BrokenSheet();

  @override
  ConsumerState<_BrokenSheet> createState() => _BrokenSheetState();
}

class _BrokenSheetState extends ConsumerState<_BrokenSheet> {
  String? _purging;

  Future<void> _purge(BrokenItem item) async {
    if (_purging != null) return;
    final l10n = AppLocalizations.of(context);
    final confirmed = await showConfirm(
      context,
      title: l10n.vaultBrokenPurge,
      message: l10n.vaultBrokenPurgeMessage,
      confirmText: l10n.vaultBrokenPurge,
      destructive: true,
      confirmKey: const Key('vault-broken-purge-confirm'),
    );
    if (!confirmed) return;
    setState(() => _purging = item.id);
    try {
      final actions = ref.read(libraryActionsProvider(Space.vault));
      if (await runLibraryAction(l10n, () => actions.purgeNote(item.id))) Toast.post(l10n.vaultBrokenPurged);
    } finally {
      if (mounted) setState(() => _purging = null);
    }
  }

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context);
    final broken = ref.watch(vaultIndexProvider.select((index) => index?.broken ?? const <BrokenItem>[]));
    // 都处理完了：关掉
    if (broken.isEmpty) {
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (mounted) Navigator.of(context).maybePop();
      });
    }
    final media = MediaQuery.of(context);
    final secondary = CupertinoColors.secondaryLabel.resolveFrom(context);
    return Container(
      key: const Key('vault-broken-sheet'),
      height: media.size.height * 0.7,
      decoration: BoxDecoration(
        color: CupertinoColors.systemGroupedBackground.resolveFrom(context),
        borderRadius: const BorderRadius.vertical(top: Radius.circular(12)),
      ),
      child: Column(
        children: [
          MediaQuery.removePadding(
            context: context,
            removeTop: true,
            child: CupertinoNavigationBar(
              automaticallyImplyLeading: false,
              backgroundColor: const Color(0x00000000),
              border: null,
              middle: Text(l10n.vaultBrokenTitle),
              trailing: CupertinoButton(
                padding: EdgeInsets.zero,
                onPressed: () => Navigator.of(context).pop(),
                child: Text(l10n.editorDone),
              ),
            ),
          ),
          Expanded(
            child: CustomScrollView(
              slivers: [
                SliverToBoxAdapter(
                  child: Padding(
                    padding: const EdgeInsets.fromLTRB(32, 4, 32, 4),
                    child: Text(l10n.vaultBrokenIntro, style: TextStyle(fontSize: 13, color: secondary)),
                  ),
                ),
                SliverInsetGroup(
                  itemCount: broken.length,
                  itemBuilder: (context, index) {
                    final item = broken[index];
                    final description = [
                      item.folder ? l10n.vaultBrokenFolder : l10n.vaultBrokenNote,
                      l10n.vaultBrokenUpdatedAt(ref.watch(timeFormatProvider).full(item.updatedAt)),
                      if (item.deletedAt != null) l10n.vaultBrokenInTrash,
                    ].join(' · ');
                    return Padding(
                      key: Key('vault-broken-item-${item.id}'),
                      padding: const EdgeInsets.fromLTRB(16, 10, 16, 10),
                      child: Row(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Icon(item.folder ? LucideIcons.folder : LucideIcons.fileText, size: 20, color: secondary),
                          const SizedBox(width: 12),
                          Expanded(
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Text(description),
                                const SizedBox(height: 2),
                                Text(
                                  item.folder ? l10n.vaultBrokenFolderHint : l10n.vaultBrokenNoteHint,
                                  style: TextStyle(fontSize: 13, color: secondary),
                                ),
                                if (!item.folder)
                                  CupertinoButton(
                                    key: Key('vault-broken-purge-${item.id}'),
                                    padding: EdgeInsets.zero,
                                    minimumSize: const Size(44, 36),
                                    onPressed: _purging == null ? () => _purge(item) : null,
                                    child: Text(
                                      l10n.vaultBrokenPurge,
                                      style: TextStyle(color: CupertinoColors.systemRed.resolveFrom(context)),
                                    ),
                                  ),
                              ],
                            ),
                          ),
                        ],
                      ),
                    );
                  },
                ),
                SliverToBoxAdapter(child: SizedBox(height: media.viewPadding.bottom + 16)),
              ],
            ),
          ),
        ],
      ),
    );
  }
}
