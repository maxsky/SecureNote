// 新手机：显示换手机的码，等旧手机扫码授权（M13 阶段 8，otp_transfer.dart）。码只有黑白方块，离开这一页就清零、
// 服务端那边的中转也取消；5 分钟过期，可以重新生成。收到之后马上弹这台手机的验证框存好，取消了可以再点。
import 'dart:async';

import 'package:clock/clock.dart';
import 'package:cupertino_ui/cupertino_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../core/platform/otp_platform.dart';
import '../../core/ui/ui_kit.dart';
import '../../domain/otp/otp_transfer.dart';
import '../../l10n/app_localizations.dart';
import '../vault/vault_texts.dart';
import 'otp_page.dart' show describeOtpError, otpPrompt;
import 'qr_view.dart';

class OtpTransferReceivePage extends ConsumerStatefulWidget {
  const OtpTransferReceivePage({super.key});

  @override
  ConsumerState<OtpTransferReceivePage> createState() => _OtpTransferReceivePageState();
}

class _OtpTransferReceivePageState extends ConsumerState<OtpTransferReceivePage> {
  Timer? _tick;
  String? _error;

  @override
  void initState() {
    super.initState();
    // 倒计时每秒走一次
    _tick = Timer.periodic(const Duration(seconds: 1), (_) {
      if (mounted) setState(() {});
    });
  }

  @override
  void dispose() {
    _tick?.cancel();
    super.dispose();
  }

  Future<void> _save() async {
    final l10n = AppLocalizations.of(context);
    setState(() => _error = null);
    try {
      await ref.read(otpTransferReceiveProvider.notifier).save(otpPrompt(ref, l10n.otpPromptSaveTitle));
      Toast.post(l10n.otpSetUpDone);
      if (mounted) context.pop();
    } catch (error) {
      if (mounted && error is! OtpKeyException) setState(() => _error = describeOtpError(l10n, error));
    }
  }

  static String _remaining(int expiresAt) {
    final left = Duration(milliseconds: (expiresAt - clock.now().millisecondsSinceEpoch).clamp(0, 1 << 31));
    final seconds = (left.inSeconds % 60).toString().padLeft(2, '0');
    return '${left.inMinutes}:$seconds';
  }

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context);
    final state = ref.watch(otpTransferReceiveProvider);
    // 收到了：马上弹验证框存好
    ref.listen(otpTransferReceiveProvider.select((s) => s.phase), (previous, phase) {
      if (phase == OtpReceivePhase.received && previous == OtpReceivePhase.waiting) unawaited(_save());
    });
    final secondary = CupertinoColors.secondaryLabel.resolveFrom(context);
    final List<Widget> body = switch (state.phase) {
      OtpReceivePhase.starting => const [
        Padding(padding: EdgeInsets.only(top: 96), child: CupertinoActivityIndicator()),
      ],
      OtpReceivePhase.waiting => [
        FormNote(l10n.otpReceiveSteps),
        FormGap.block,
        Center(
          child: QrView(key: const Key('otp-transfer-qr'), modules: state.qr!, label: l10n.otpQrLabel, size: 260),
        ),
        FormGap.block,
        Text(
          l10n.otpReceiveExpires(_remaining(state.expiresAt ?? 0)),
          key: const Key('otp-transfer-expires'),
          textAlign: TextAlign.center,
          style: TextStyle(fontSize: 13, color: secondary, fontFeatures: const [FontFeature.tabularFigures()]),
        ),
      ],
      OtpReceivePhase.received || OtpReceivePhase.saving => [
        FormAlert(
          state.phase == OtpReceivePhase.saving ? l10n.otpReceiveReceived : l10n.otpSaveRetry,
          key: const Key('otp-transfer-received'),
          color: state.phase == OtpReceivePhase.saving ? CupertinoColors.systemBlue : CupertinoColors.systemOrange,
        ),
        if (_error case final error?) ...[FormGap.block, FormAlert(error)],
        FormGap.button,
        PrimaryButton(
          key: const Key('otp-transfer-save'),
          label: l10n.otpSaveHere,
          busyLabel: state.phase == OtpReceivePhase.saving ? l10n.otpFinishing : null,
          padding: EdgeInsets.zero,
          onPressed: _save,
        ),
      ],
      OtpReceivePhase.done => const [],
      OtpReceivePhase.expired || OtpReceivePhase.failed => [
        FormAlert(switch (state) {
          OtpReceiveState(phase: OtpReceivePhase.expired) => l10n.otpReceiveExpired,
          OtpReceiveState(error: OtpReceiveError.offline) => l10n.otpErrorOffline,
          OtpReceiveState(error: OtpReceiveError.mismatch) => l10n.otpReceiveMismatch,
          _ => l10n.otpErrorGeneric,
        }, key: const Key('otp-transfer-error')),
        FormGap.button,
        PrimaryButton(
          key: const Key('otp-transfer-retry'),
          label: l10n.otpReceiveRetry,
          padding: EdgeInsets.zero,
          onPressed: () => unawaited(ref.read(otpTransferReceiveProvider.notifier).start()),
        ),
      ],
    };
    return CupertinoPageScaffold(
      key: const Key('otp-transfer-receive'),
      backgroundColor: CupertinoColors.systemGroupedBackground,
      navigationBar: CupertinoNavigationBar(
        middle: Text(l10n.otpReceiveTitle),
        leading: CupertinoButton(
          key: const Key('otp-transfer-cancel'),
          padding: EdgeInsets.zero,
          onPressed: () => context.pop(),
          child: Text(l10n.cancel),
        ),
      ),
      child: SafeArea(child: ListView(children: [FormGap.top, ...body])),
    );
  }
}
