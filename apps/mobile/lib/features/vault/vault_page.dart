// 私密笔记本的第一层（M11，docs/15-mobile-client.md 第 6.7 节，照移动 Web 的 VaultPage）：笔记首页的「私密笔记本」进来，
// 在「笔记」标签里、首页的下一层（D53），返回回到首页。按状态显示创建向导（还没创建）、解锁页（上着锁）、
// 里面的内容（解锁了，和首页同一套的 LibraryPage）。
// 解锁之前每次进来（从首页点进来、切回开着它的「笔记」标签）都问一次服务端：二级密码可能刚在别处改过，指纹解锁的凭据
// 可能作废了；连不上时本地有私密笔记本的数据就显示解锁页。
import 'dart:async';

import 'package:cupertino_ui/cupertino_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';

import '../../core/ui/grouped_list.dart';
import '../../domain/library/space.dart';
import '../../domain/vault/vault_session.dart';
import '../../l10n/app_localizations.dart';
import '../library/library_page.dart';
import 'vault_create_view.dart';
import 'vault_reset_offer.dart';
import 'vault_unlock_view.dart';
import 'zone_move_dialog.dart' show zoneResumeFlow;

class VaultPage extends ConsumerStatefulWidget {
  const VaultPage({super.key});

  @override
  ConsumerState<VaultPage> createState() => _VaultPageState();
}

class _VaultPageState extends ConsumerState<VaultPage> {
  bool _loading = false;

  /// 这一页正显示着（没被别的标签盖住）；第一次拿到的不算「切回来」（initState 里已经读过）
  bool? _visible;

  @override
  void initState() {
    super.initState();
    if (ref.read(vaultSessionProvider).phase != VaultPhase.unlocked) _load();
  }

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    final visible = TickerMode.valuesOf(context).enabled;
    if (_visible == false && visible && ref.read(vaultSessionProvider).phase != VaultPhase.unlocked) _load();
    _visible = visible;
  }

  Future<void> _load() async {
    if (_loading) return;
    setState(() => _loading = true);
    try {
      await ref.read(vaultSessionProvider.notifier).refresh();
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _afterUnlock() async {
    await zoneResumeFlow(context, ref);
    if (mounted) await offerPasswordReset(context, ref);
  }

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context);
    final phase = ref.watch(vaultSessionProvider.select((s) => s.phase));
    final loadError = ref.watch(vaultSessionProvider.select((s) => s.loadError));
    // 换了实例（状态回到不知道）：再读一次
    ref.listen(vaultSessionProvider.select((s) => s.phase), (previous, next) {
      if (next == VaultPhase.unknown && previous != VaultPhase.unknown) _load();
      // 刚解锁：上次两个区之间的移动没做完的话问一句（D44）；用恢复密钥解锁的，再问要不要设新的二级密码
      if (next == VaultPhase.unlocked && previous != VaultPhase.unlocked) {
        WidgetsBinding.instance.addPostFrameCallback((_) {
          if (mounted) unawaited(_afterUnlock());
        });
      }
    });
    if (phase == VaultPhase.unlocked) return const LibraryPage(space: Space.vault);
    final Widget body = switch (phase) {
      VaultPhase.locked => const VaultUnlockView(),
      VaultPhase.absent => const VaultCreateView(),
      _ when loadError == null || _loading => Padding(
        padding: const EdgeInsets.only(top: 96),
        child: Column(
          key: const Key('vault-loading'),
          children: [
            const CupertinoActivityIndicator(),
            const SizedBox(height: 12),
            Text(l10n.vaultLoading, style: TextStyle(color: CupertinoColors.secondaryLabel.resolveFrom(context))),
          ],
        ),
      ),
      _ => Column(
        key: const Key('vault-load-error'),
        children: [
          EmptyState(icon: LucideIcons.circleAlert, text: l10n.vaultLoadFailed),
          CupertinoButton(key: const Key('vault-retry'), onPressed: _load, child: Text(l10n.vaultRetry)),
        ],
      ),
    };
    return CupertinoPageScaffold(
      key: const Key('vault-gate'),
      backgroundColor: CupertinoColors.systemGroupedBackground,
      navigationBar: CupertinoNavigationBar(middle: Text(l10n.vaultName)),
      child: SafeArea(
        child: ListView(keyboardDismissBehavior: ScrollViewKeyboardDismissBehavior.onDrag, children: [body]),
      ),
    );
  }
}
