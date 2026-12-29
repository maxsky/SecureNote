// 去私密笔记本（D53）：笔记首页导航栏左边的盾牌，以及设置、移动、修改二级密码等处的「去解锁」「创建」。
// 私密笔记本在「笔记」标签里、首页的下一层（/vault，router.dart），返回回到首页。上着锁、开了指纹解锁的话，
// 解锁页一显示就弹一次指纹框（VaultSession.takeDevicePrompt）。
import 'package:cupertino_ui/cupertino_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';

import '../../domain/vault/vault_session.dart';
import '../../l10n/app_localizations.dart';

/// 打开私密笔记本（下面垫着笔记首页）
void openVault(BuildContext context, WidgetRef ref) {
  ref.read(vaultSessionProvider.notifier).requestDevicePrompt();
  context.go('/vault');
}

/// 笔记首页导航栏左边带钥匙孔的盾牌（用户 2026-12-22 定的，和网页一样）：点进私密笔记本。读屏读作「私密笔记本」
class VaultEntryButton extends ConsumerWidget {
  const VaultEntryButton({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l10n = AppLocalizations.of(context);
    return CupertinoButton(
      key: const Key('library-vault'),
      padding: EdgeInsets.zero,
      minimumSize: const Size(44, 44),
      onPressed: () => openVault(context, ref),
      child: Icon(LucideIcons.shieldKeyhole, semanticLabel: l10n.vaultName),
    );
  }
}
