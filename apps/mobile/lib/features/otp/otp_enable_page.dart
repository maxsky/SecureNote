// 启用验证码器（M13 阶段 6，docs/20-otp-authenticator-plan.md 第 4.2、4.4 节）：
//   1. 生成根密钥和恢复密钥（都在 OTPWard 里），逐个画出恢复密钥；可以存成文件（OTPWard 直接写）、复制（敏感，30 秒后清空）
//   2. 用 App 自带的键盘输入其中 3 组核对（按下的字符直接进 OTPWard，不经过系统输入法）
//      这两步和换恢复密钥共用（recovery_key_steps.dart）
//   3. 系统验证框确认，在这台手机上用 Keystore 包好根密钥，上传两把公钥和恢复密钥槽
// 中途离开这一页（返回、取消）就放弃：刚生成的钥匙清零，恢复密钥作废。
import 'dart:async';

import 'package:cupertino_ui/cupertino_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../core/ui/app_dialog.dart';
import '../../core/ui/ui_kit.dart';
import '../../domain/otp/otp_session.dart';
import '../../domain/otp/otp_ward.dart';
import '../../l10n/app_localizations.dart';
import '../vault/vault_texts.dart';
import 'otp_page.dart' show describeOtpError, otpPrompt;
import 'recovery_key_steps.dart';

enum _Step { show, confirm, finish }

class OtpEnablePage extends ConsumerStatefulWidget {
  const OtpEnablePage({super.key});

  @override
  ConsumerState<OtpEnablePage> createState() => _OtpEnablePageState();
}

class _OtpEnablePageState extends ConsumerState<OtpEnablePage> {
  _Step _step = _Step.show;
  RecoveryGlyphs? _glyphs;
  String? _error;
  bool _busy = false;
  bool _done = false;

  // dispose 里还要用，先拿到手（那时 ref 已经不能用了）
  late final OtpWardPort _ward = ref.read(otpWardProvider);
  late final OtpSession _session = ref.read(otpSessionProvider.notifier);

  @override
  void initState() {
    super.initState();
    _ward;
    _session;
    unawaited(_start());
  }

  @override
  void dispose() {
    _glyphs?.dispose();
    if (!_done) _session.cancelEnabling();
    super.dispose();
  }

  Future<void> _start() async {
    try {
      await _session.startEnabling();
      if (!mounted) return;
      setState(() => _glyphs = _ward.recoveryGlyphs());
    } catch (error) {
      if (mounted) setState(() => _error = describeOtpError(AppLocalizations.of(context), error));
    }
  }

  // ---------------------------------------------------------------- 3. 完成

  Future<void> _finish() async {
    final l10n = AppLocalizations.of(context);
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      await _session.finishEnabling(otpPrompt(ref, l10n.otpPromptEnableTitle));
      _done = true;
      if (!mounted) return;
      Toast.post(l10n.otpEnabled);
      context.pop();
    } catch (error) {
      if (mounted) setState(() => _error = describeOtpError(l10n, error));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<bool> _confirmLeave() async {
    final l10n = AppLocalizations.of(context);
    final leave = await showCupertinoDialog<bool>(
      context: context,
      builder: (dialog) => AppDialog(
        title: Text(l10n.otpCancelEnableTitle),
        content: Text(l10n.otpCancelEnableMessage),
        actions: [
          AppDialogAction(onPressed: () => Navigator.pop(dialog, false), child: Text(l10n.otpCancelEnableKeep)),
          AppDialogAction(
            key: const Key('otp-enable-abandon'),
            isDestructiveAction: true,
            onPressed: () => Navigator.pop(dialog, true),
            child: Text(l10n.otpCancelEnableConfirm),
          ),
        ],
      ),
    );
    return leave == true;
  }

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context);
    final glyphs = _glyphs;
    final Widget body;
    if (glyphs == null) {
      body = _error == null
          ? const Padding(padding: EdgeInsets.only(top: 96), child: CupertinoActivityIndicator())
          : Padding(
              padding: const EdgeInsets.only(top: 16),
              child: FormAlert(_error!, key: const Key('otp-enable-error')),
            );
    } else {
      body = switch (_step) {
        _Step.show => RecoveryKeyShow(
          glyphs: glyphs,
          title: l10n.otpKeyTitle,
          intro: l10n.otpKeyIntro,
          onNext: () => setState(() => _step = _Step.confirm),
        ),
        _Step.confirm => RecoveryKeyConfirm(
          onConfirmed: () => setState(() => _step = _Step.finish),
          onBack: () => setState(() => _step = _Step.show),
        ),
        _Step.finish => _finishView(l10n),
      };
    }
    return PopScope(
      canPop: _done || _glyphs == null,
      onPopInvokedWithResult: (didPop, _) async {
        if (didPop) return;
        final leave = await _confirmLeave();
        if (!leave || !mounted) return;
        _glyphs?.dispose();
        _session.cancelEnabling();
        setState(() => _glyphs = null);
        WidgetsBinding.instance.addPostFrameCallback((_) {
          if (mounted) context.pop();
        });
      },
      child: CupertinoPageScaffold(
        key: const Key('otp-enable-page'),
        backgroundColor: CupertinoColors.systemGroupedBackground,
        navigationBar: CupertinoNavigationBar(
          middle: Text(l10n.otpEnableTitle),
          leading: CupertinoButton(
            key: const Key('otp-enable-cancel'),
            padding: EdgeInsets.zero,
            onPressed: () => Navigator.maybePop(context),
            child: Text(l10n.cancel),
          ),
        ),
        child: SafeArea(child: body),
      ),
    );
  }

  Widget _finishView(AppLocalizations l10n) => ListView(
    key: const Key('otp-enable-finish'),
    children: [
      FormGap.top,
      FormTitle(l10n.otpFinishTitle),
      FormGap.tight,
      FormNote(l10n.otpFinishIntro),
      if (_error case final error?) ...[FormGap.block, FormAlert(error, key: const Key('otp-enable-error'))],
      FormGap.button,
      PrimaryButton(
        key: const Key('otp-enable-finish-submit'),
        label: l10n.otpFinish,
        busyLabel: _busy ? l10n.otpFinishing : null,
        padding: EdgeInsets.zero,
        onPressed: _finish,
      ),
    ],
  );
}
