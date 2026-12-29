// 在新手机上用恢复密钥找回验证码器（M13 阶段 8，docs/20-otp-authenticator-plan.md 第 4.2 节）：用 App 自带的键盘输入
// 恢复密钥（直接进 OTPWard）→ 签挑战取回恢复密钥槽 → 解开、核对根签名公钥 → 用这台手机的验证框存好、解锁。
// 输成私密笔记本的恢复密钥时本地就能认出来（校验和的算法不同）。离开这一页时输了一半的、解开了没存的都清掉。
import 'dart:async';

import 'package:cupertino_ui/cupertino_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../core/platform/otp_platform.dart';
import '../../core/ui/ui_kit.dart';
import '../../domain/otp/otp_session.dart';
import '../../domain/otp/otp_ward.dart';
import '../../l10n/app_localizations.dart';
import '../vault/vault_texts.dart';
import 'otp_page.dart' show describeOtpError, otpPrompt;
import 'recovery_key_entry.dart';

/// 找回时的问题怎么说。取消了验证框时为 null（页面上另有「保存到这台手机」）
String? describeRecoveryError(AppLocalizations l10n, Object error) => switch (error) {
  OtpRecoveryException(error: OtpRecoveryError.malformed) => l10n.otpRecoverMalformed,
  OtpRecoveryException(error: OtpRecoveryError.vaultKey) => l10n.otpRecoverVaultKey,
  OtpRecoveryException(error: OtpRecoveryError.wrong) => l10n.otpRecoverWrong,
  OtpRecoveryException(error: OtpRecoveryError.mismatch) => l10n.otpRecoverMismatch,
  _ => describeOtpError(l10n, error),
};

class OtpRecoverPage extends ConsumerStatefulWidget {
  const OtpRecoverPage({super.key});

  @override
  ConsumerState<OtpRecoverPage> createState() => _OtpRecoverPageState();
}

class _OtpRecoverPageState extends ConsumerState<OtpRecoverPage> {
  final _entry = RecoveryKeyEntryController();
  bool _busy = false;
  String? _error;

  /// 解开了、还没存好（取消了验证框）
  bool _unsaved = false;

  // dispose 里还要用
  late final OtpSession _session = ref.read(otpSessionProvider.notifier);

  @override
  void initState() {
    super.initState();
    _session;
    _entry.addListener(_typed);
  }

  @override
  void dispose() {
    _entry.removeListener(_typed);
    _entry.dispose();
    // 输了一半的、输好了还在等服务端的恢复密钥，解开了没存的根密钥，都不留
    _session.dropPending(flows: true);
    super.dispose();
  }

  /// 又开始输了：上一次的错误不再显示（清空输入时留着）
  void _typed() {
    if (_error != null && _entry.typed > 0) setState(() => _error = null);
  }

  Future<void> _submit() async {
    final l10n = AppLocalizations.of(context);
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      await _session.recover(otpPrompt(ref, l10n.otpPromptSaveTitle));
      _done(l10n);
    } catch (error) {
      if (!mounted) return;
      final rootKept = ref.read(otpWardProvider).rootLoaded;
      setState(() {
        _unsaved = error is OtpKeyException && rootKept;
        _error = _unsaved ? null : describeRecoveryError(l10n, error);
      });
      // 恢复密钥已经从输入读进了 OTPWard（不对、对不上、连不上时都清零了）：回显也清掉，要重新输。只有格式不对、
      // 输成了私密笔记本的恢复密钥、锁定内存打不开时输入还在，可以改
      final kept = switch (error) {
        OtpRecoveryException(error: OtpRecoveryError.malformed || OtpRecoveryError.vaultKey) => true,
        OtpException(problem: OtpProblem.ward) => true,
        _ => false,
      };
      if (!kept && !_unsaved) _entry.clear();
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _save() async {
    final l10n = AppLocalizations.of(context);
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      await _session.savePending(otpPrompt(ref, l10n.otpPromptSaveTitle));
      _done(l10n);
    } catch (error) {
      if (!mounted) return;
      final rootKept = ref.read(otpWardProvider).rootLoaded;
      setState(() {
        _unsaved = rootKept;
        _error = error is OtpKeyException && rootKept ? null : describeRecoveryError(l10n, error);
      });
      if (!rootKept) _entry.clear();
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  void _done(AppLocalizations l10n) {
    Toast.post(l10n.otpSetUpDone);
    if (mounted) context.pop();
  }

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context);
    return CupertinoPageScaffold(
      key: const Key('otp-recover-page'),
      backgroundColor: CupertinoColors.systemGroupedBackground,
      navigationBar: CupertinoNavigationBar(
        middle: Text(l10n.otpRecoverTitle),
        leading: CupertinoButton(
          key: const Key('otp-recover-cancel'),
          padding: EdgeInsets.zero,
          onPressed: () => context.pop(),
          child: Text(l10n.cancel),
        ),
      ),
      child: SafeArea(
        child: RecoveryKeyEntry(
          controller: _entry,
          enabled: !_busy && !_unsaved,
          builder: (context, echo, keyboard) => Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Expanded(
                child: ListView(
                  children: [
                    FormGap.top,
                    FormNote(l10n.otpRecoverIntro),
                    FormGap.block,
                    echo,
                    if (_error case final error?) ...[
                      FormGap.block,
                      FormAlert(error, key: const Key('otp-recover-error')),
                    ],
                    if (_unsaved) ...[
                      FormGap.block,
                      FormAlert(
                        l10n.otpSaveRetry,
                        key: const Key('otp-recover-unsaved'),
                        color: CupertinoColors.systemOrange,
                      ),
                    ],
                    FormGap.button,
                    ListenableBuilder(
                      listenable: _entry,
                      builder: (context, _) => PrimaryButton(
                        key: const Key('otp-recover-submit'),
                        label: _unsaved ? l10n.otpSaveHere : l10n.otpRecoverSubmit,
                        busyLabel: _busy ? l10n.otpRecoverSubmitting : null,
                        padding: EdgeInsets.zero,
                        onPressed: _unsaved ? _save : (_entry.complete ? _submit : null),
                      ),
                    ),
                    if (!_unsaved)
                      ListenableBuilder(
                        listenable: _entry,
                        builder: (context, _) => FormLink(
                          key: const Key('otp-recover-clear'),
                          label: l10n.otpRecoverClear,
                          secondary: true,
                          onPressed: _entry.typed == 0 || _busy ? null : _entry.clear,
                        ),
                      ),
                  ],
                ),
              ),
              keyboard,
              const SizedBox(height: 8),
            ],
          ),
        ),
      ),
    );
  }
}
