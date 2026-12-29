// 旧手机：扫到新手机上的换手机的码之后，确认是谁发起的再授权（M13 阶段 8，otp_transfer.dart）。
// 显示服务端记录的发起设备名和登录时间（短码不做，D45）；授权前再验证一次是本人；授权后 OTPWard 给那台包好根密钥、
// 放进中转。中转是这台手机自己的会话发起的（服务端的 own，或者放入时 403）不让授权，说明原因（安全审查 A-3）。
import 'dart:async';

import 'package:cupertino_ui/cupertino_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../core/ui/ui_kit.dart';
import '../../domain/library/library_providers.dart';
import '../../domain/otp/otp_transfer.dart';
import '../../l10n/app_localizations.dart';
import '../vault/vault_texts.dart';
import 'otp_add.dart' show OtpUnlockedScope;
import 'otp_page.dart' show describeOtpError;
import 'otp_verify.dart';

String describeSendError(AppLocalizations l10n, Object error) => switch (error) {
  OtpSendException(error: OtpSendError.badCode) => l10n.otpSendBadCode,
  OtpSendException(error: OtpSendError.otherInstance) => l10n.otpSendOtherInstance,
  OtpSendException(error: OtpSendError.expired) => l10n.otpSendExpired,
  OtpSendException(error: OtpSendError.ownSession) => l10n.otpSendOwnSession,
  OtpSendException(error: OtpSendError.offline) => l10n.otpErrorOffline,
  _ => describeOtpError(l10n, error) ?? l10n.otpErrorGeneric,
};

class OtpTransferSendPage extends ConsumerStatefulWidget {
  const OtpTransferSendPage({super.key});

  @override
  ConsumerState<OtpTransferSendPage> createState() => _OtpTransferSendPageState();
}

class _OtpTransferSendPageState extends ConsumerState<OtpTransferSendPage> {
  OtpTransferRequest? _request;
  String? _error;
  bool _loading = true;
  bool _busy = false;

  @override
  void initState() {
    super.initState();
    unawaited(_inspect());
  }

  Future<void> _inspect() async {
    try {
      final request = await ref.read(otpTransferSenderProvider).inspect();
      if (mounted) setState(() => _request = request);
    } catch (error) {
      if (mounted) setState(() => _error = describeSendError(AppLocalizations.of(context), error));
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _send() async {
    final request = _request;
    if (request == null || _busy) return;
    final l10n = AppLocalizations.of(context);
    // 授权后那台手机能打开全部验证码：先验证是本人（安全审查 A-4）
    if (!await verifyOtpOwner(ref, l10n, title: l10n.otpSendTitle, reason: l10n.otpSendAuthReason, changes: false)) {
      return;
    }
    if (!mounted) return;
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      await ref.read(otpTransferSenderProvider).send(request);
      Toast.post(l10n.otpSendDone);
      if (mounted) context.pop();
    } catch (error) {
      if (mounted) {
        setState(() {
          _error = describeSendError(l10n, error);
          // 发出去的那一份作废了（OTPWard 发一次就结束），要重新扫
          _request = null;
        });
      }
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context);
    final request = _request;
    final time = ref.watch(timeFormatProvider);
    final List<Widget> body;
    if (_loading) {
      body = const [Padding(padding: EdgeInsets.only(top: 96), child: CupertinoActivityIndicator())];
    } else if (request == null) {
      body = [
        FormAlert(_error ?? l10n.otpErrorGeneric, key: const Key('otp-send-error')),
        FormGap.button,
        PrimaryButton(
          key: const Key('otp-send-rescan'),
          label: l10n.otpSendScanAgain,
          padding: EdgeInsets.zero,
          onPressed: () => context.pushReplacement('/otp/add/scan?purpose=transfer'),
        ),
      ];
    } else {
      body = [
        FormNote(l10n.otpSendIntro),
        FormGap.block,
        FormCard(
          children: [
            CupertinoListTile(
              title: Text(l10n.otpSendDevice),
              additionalInfo: Text(request.deviceName ?? l10n.otpSendUnknown, key: const Key('otp-send-device')),
            ),
            CupertinoListTile(
              title: Text(l10n.otpSendSignedIn),
              additionalInfo: Text(
                request.signedInAt == null ? l10n.otpSendUnknown : time.full(request.signedInAt!),
                key: const Key('otp-send-signed-in'),
              ),
            ),
          ],
        ),
        if (_error case final error?) ...[FormGap.block, FormAlert(error, key: const Key('otp-send-error'))],
        FormGap.button,
        PrimaryButton(
          key: const Key('otp-send-confirm'),
          label: l10n.otpSendConfirm,
          busyLabel: _busy ? l10n.otpSendSending : null,
          padding: EdgeInsets.zero,
          onPressed: _send,
        ),
      ];
    }
    return OtpUnlockedScope(
      child: CupertinoPageScaffold(
        key: const Key('otp-transfer-send'),
        backgroundColor: CupertinoColors.systemGroupedBackground,
        navigationBar: CupertinoNavigationBar(
          middle: Text(l10n.otpSendTitle),
          leading: CupertinoButton(
            key: const Key('otp-send-cancel'),
            padding: EdgeInsets.zero,
            onPressed: () => context.pop(),
            child: Text(l10n.cancel),
          ),
        ),
        child: SafeArea(child: ListView(children: [FormGap.top, ...body])),
      ),
    );
  }
}
