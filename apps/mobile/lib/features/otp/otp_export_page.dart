// 导出（M13 阶段 8，otp_export.dart）：加密备份（推荐）、明文链接、逐个显示二维码。后两种先二次确认，写明风险。
// 文件由 OTPWard 直接写进主人选好的位置；二维码只给黑白方块（otp_qr_page.dart）。
import 'dart:async';

import 'package:cupertino_ui/cupertino_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:sn_api/sn_api.dart' show ApiException;

import '../../core/ui/app_dialog.dart';
import '../../core/ui/grouped_list.dart';
import '../../core/ui/ui_kit.dart';
import '../../domain/otp/otp_export.dart';
import '../../domain/otp/otp_items.dart';
import '../../domain/otp/otp_session.dart' show OtpSlotUnverifiedException;
import '../../domain/otp/otp_ward.dart';
import '../../l10n/app_localizations.dart';
import 'otp_add.dart' show OtpUnlockedScope;
import 'otp_page.dart' show describeOtpError;
import 'otp_verify.dart';

/// 明文导出、显示二维码之前的二次确认
Future<bool> confirmOtpPlain(BuildContext context, {required String title, required String message}) async {
  final l10n = AppLocalizations.of(context);
  final ok = await showCupertinoDialog<bool>(
    context: context,
    builder: (dialog) => AppDialog(
      title: Text(title),
      content: Text(message),
      actions: [
        AppDialogAction(onPressed: () => Navigator.pop(dialog, false), child: Text(l10n.cancel)),
        AppDialogAction(
          key: const Key('otp-plain-confirm'),
          isDestructiveAction: true,
          onPressed: () => Navigator.pop(dialog, true),
          child: Text(l10n.otpExportContinue),
        ),
      ],
    ),
  );
  return ok == true;
}

class OtpExportPage extends ConsumerStatefulWidget {
  const OtpExportPage({super.key});

  @override
  ConsumerState<OtpExportPage> createState() => _OtpExportPageState();
}

class _OtpExportPageState extends ConsumerState<OtpExportPage> {
  OtpWardExportKind? _busy;

  Future<void> _export(OtpWardExportKind kind) async {
    final l10n = AppLocalizations.of(context);
    if (ref.read(otpListingProvider).accountCount == 0) {
      Toast.post(l10n.otpExportEmpty);
      return;
    }
    final plain = kind == OtpWardExportKind.uriList;
    if (plain &&
        !await confirmOtpPlain(context, title: l10n.otpExportPlainTitle, message: l10n.otpExportPlainMessage)) {
      return;
    }
    // 导出带着全部种子：先验证是本人（安全审查 A-4）
    if (!mounted ||
        !await verifyOtpOwner(
          ref,
          l10n,
          title: plain ? l10n.otpExportPlainAuthTitle : l10n.otpExportBackupAuthTitle,
          reason: plain ? l10n.otpExportPlainMessage : l10n.otpExportBackupAuthReason,
          changes: false,
        )) {
      return;
    }
    if (!mounted) return;
    setState(() => _busy = kind);
    try {
      final count = await ref.read(otpExporterProvider).export(kind);
      if (count != null) Toast.post(l10n.otpExportDone(count));
    } on ApiException catch (error) {
      Toast.post(describeOtpError(l10n, error) ?? l10n.otpExportFailed);
    } on OtpSlotUnverifiedException {
      Toast.post(l10n.otpExportSlotUnverified);
    } catch (_) {
      Toast.post(l10n.otpExportFailed);
    } finally {
      if (mounted) setState(() => _busy = null);
    }
  }

  Future<void> _showCodes() async {
    final l10n = AppLocalizations.of(context);
    if (ref.read(otpListingProvider).accountCount == 0) {
      Toast.post(l10n.otpExportEmpty);
      return;
    }
    if (!await confirmOtpPlain(context, title: l10n.otpExportQrTitle, message: l10n.otpExportQrMessage)) return;
    if (!mounted ||
        !await verifyOtpOwner(
          ref,
          l10n,
          title: l10n.otpExportQrAuthTitle,
          reason: l10n.otpExportQrMessage,
          changes: false,
        )) {
      return;
    }
    if (mounted) unawaited(context.push('/otp/qr'));
  }

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context);
    final background = CupertinoColors.secondarySystemGroupedBackground.resolveFrom(context);
    final primary = CupertinoTheme.of(context).primaryColor;
    final orange = CupertinoColors.systemOrange.resolveFrom(context);
    Widget option({
      required Key key,
      required IconData icon,
      required Color color,
      required String title,
      required String note,
      required VoidCallback onTap,
      bool busy = false,
    }) => CupertinoListSection.insetGrouped(
      footer: SectionText.footer(note),
      children: [
        CupertinoListTile(
          key: key,
          backgroundColor: background,
          leading: Icon(icon, color: color),
          title: Text(title),
          trailing: busy ? const CupertinoActivityIndicator() : const CupertinoListTileChevron(),
          onTap: _busy == null ? onTap : null,
        ),
      ],
    );
    return OtpUnlockedScope(
      child: CupertinoPageScaffold(
        key: const Key('otp-export-page'),
        backgroundColor: CupertinoColors.systemGroupedBackground,
        navigationBar: CupertinoNavigationBar(middle: Text(l10n.otpExportTitle)),
        child: SafeArea(
          child: ListView(
            children: [
              option(
                key: const Key('otp-export-backup'),
                icon: LucideIcons.fileLock,
                color: primary,
                title: l10n.otpExportBackup,
                note: l10n.otpExportBackupNote,
                busy: _busy == OtpWardExportKind.backup,
                onTap: () => _export(OtpWardExportKind.backup),
              ),
              option(
                key: const Key('otp-export-links'),
                icon: LucideIcons.fileText,
                color: orange,
                title: l10n.otpExportLinks,
                note: l10n.otpExportLinksNote,
                busy: _busy == OtpWardExportKind.uriList,
                onTap: () => _export(OtpWardExportKind.uriList),
              ),
              option(
                key: const Key('otp-export-qr'),
                icon: LucideIcons.qrCode,
                color: orange,
                title: l10n.otpExportQr,
                note: l10n.otpExportQrNote,
                onTap: _showCodes,
              ),
            ],
          ),
        ),
      ),
    );
  }
}
