// 用恢复密钥解锁之后问一次「设置新的二级密码？」：多半是忘了二级密码。私密页（vault_page.dart）在解锁后调用，
// 「去设置」打开修改二级密码页，直接是恢复密钥模式（恢复密钥要重新输入）。实例不支持时不问。
import 'package:cupertino_ui/cupertino_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../core/ui/dialogs.dart';
import '../../domain/sync/sync_controller.dart';
import '../../domain/vault/vault_session.dart';
import '../../l10n/app_localizations.dart';

Future<void> offerPasswordReset(BuildContext context, WidgetRef ref) async {
  if (!ref.read(vaultSessionProvider.notifier).takePasswordResetOffer()) return;
  final db = await ref.read(currentStoreProvider.future);
  final capable = db != null && (await db.readState()).vaultPasswordReset == true;
  if (!capable || !context.mounted || !ref.read(vaultUnlockedProvider)) return;
  final l10n = AppLocalizations.of(context);
  final agreed = await showConfirm(
    context,
    title: l10n.vaultResetOfferTitle,
    message: l10n.vaultResetOfferMessage,
    confirmText: l10n.vaultResetOfferConfirm,
    cancelText: l10n.vaultResetOfferLater,
    confirmKey: const Key('vault-reset-offer-confirm'),
  );
  // 问着的时候上了锁：那一页进不去
  if (agreed && context.mounted && ref.read(vaultUnlockedProvider)) context.push('/vault/password');
}
