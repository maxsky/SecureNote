// 私密笔记本的解锁页（照移动 Web 的 VaultUnlockPanel）：输入二级密码，可以改用恢复密钥。派生密钥、验证、解密时
// 按钮上显示进行到哪一步。用二级密码、恢复密钥解锁要联网；离线只能用指纹。
// 两样都找不到时只能重建，重建只在 Web 里做（2026-12-03 定的，D43），这里只说明去哪里。
//
// 开了指纹解锁时（阶段 5，第 6.1 节）多一个「用指纹解锁」，并且自动弹一次指纹框：上了锁、从首页点进私密笔记本、
// 切回开着它的「笔记」标签、点了「去解锁」、从后台回到 App 之后，这一页看得见时（VaultSession.takeDevicePrompt）。手动上锁的那一次不弹（人刚锁上）；应用锁盖着时
// 等它揭开再弹；取消了不再自动弹。指纹框上的按钮是「改用二级密码」，点了把光标放进密码框。
import 'package:cupertino_ui/cupertino_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';

import '../../core/platform/vault_key.dart';
import '../../core/ui/ui_kit.dart';
import '../../domain/instances/instances_controller.dart';
import '../../domain/lock/app_lock.dart';
import '../../domain/vault/a11y_gate.dart';
import '../../domain/vault/private_window.dart';
import '../../domain/vault/vault_device.dart';
import '../../domain/vault/vault_session.dart';
import '../../l10n/app_localizations.dart';
import 'vault_guard_view.dart';
import 'vault_texts.dart';
import '../../core/ui/app_dialog.dart';

class VaultUnlockView extends ConsumerStatefulWidget {
  const VaultUnlockView({super.key});

  @override
  ConsumerState<VaultUnlockView> createState() => _VaultUnlockViewState();
}

class _VaultUnlockViewState extends ConsumerState<VaultUnlockView> {
  final _password = TextEditingController();
  final _passwordFocus = FocusNode();
  final _recovery = TextEditingController();
  bool _recoveryMode = false;
  String? _fieldError;
  String? _error;
  UnlockStage? _stage;
  bool _submitting = false;

  /// 指纹框开着
  bool _prompting = false;

  /// 这一页正显示着（没被别的标签盖住）
  bool _visible = false;

  late final AppLifecycleListener _lifecycle;

  @override
  void initState() {
    super.initState();
    // 回到前台（resumed）时看要不要弹
    _lifecycle = AppLifecycleListener(onResume: _scheduleAutoPrompt);
  }

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    _visible = TickerMode.valuesOf(context).enabled;
    _scheduleAutoPrompt();
  }

  @override
  void dispose() {
    _lifecycle.dispose();
    _password.clear();
    _recovery.clear();
    _password.dispose();
    _passwordFocus.dispose();
    _recovery.dispose();
    super.dispose();
  }

  void _scheduleAutoPrompt() => WidgetsBinding.instance.addPostFrameCallback((_) => _maybeAutoPrompt());

  void _maybeAutoPrompt() {
    if (!mounted || !_visible || _prompting || _submitting) return;
    if (WidgetsBinding.instance.lifecycleState != AppLifecycleState.resumed) return;
    if (ref.read(appLockProvider).hidden) return;
    // 私密页面盖着（离开前台、进入前的无障碍检查问着）：揭开之后再弹
    if (ref.read(privateWindowProvider).covered || ref.read(a11yGateProvider).covering) return;
    if (!ref.read(vaultSessionProvider.notifier).takeDevicePrompt()) return;
    _fingerprint();
  }

  Future<void> _fingerprint() async {
    if (_prompting || _submitting) return;
    final l10n = AppLocalizations.of(context);
    // 登记了几个实例时，副标题写是哪一个（只有一个时和系统显示的 App 名重复，不写）
    final instances = ref.read(instancesProvider);
    final instance = instances.records.length > 1 ? instances.current?.title : null;
    // 开着无障碍服务时，提示也写在指纹框上（第 6.3 节）
    final services = ref.read(a11yGateProvider).services;
    setState(() {
      _prompting = true;
      _error = null;
      _fieldError = null;
    });
    try {
      await ref
          .read(vaultSessionProvider.notifier)
          .unlockWithDevice(
            BiometricPromptText(
              title: l10n.vaultFingerprintPromptTitle,
              subtitle: instance,
              description: services.isEmpty ? null : a11yWarningText(l10n, services),
              negative: l10n.vaultFingerprintPromptNegative,
            ),
          );
    } on VaultDeviceException catch (error) {
      if (!mounted) return;
      switch (error.problem) {
        case VaultDeviceProblem.usePassword:
          if (_recoveryMode) _switchMode();
          _passwordFocus.requestFocus();
        case VaultDeviceProblem.canceled:
          break;
        // 密钥失效了、服务端不认了：会话那边记下了，写在页面顶上
        case VaultDeviceProblem.invalidated || VaultDeviceProblem.revoked:
          break;
        default:
          setState(() => _error = describeDeviceProblem(l10n, error.problem));
      }
    } catch (error) {
      if (mounted) setState(() => _error = describeVaultError(l10n, error));
    } finally {
      if (mounted) setState(() => _prompting = false);
    }
  }

  void _switchMode() {
    setState(() {
      _recoveryMode = !_recoveryMode;
      _password.clear();
      _recovery.clear();
      _fieldError = null;
      _error = null;
    });
  }

  Future<void> _submit() async {
    if (_submitting || _prompting) return;
    final l10n = AppLocalizations.of(context);
    final recovery = _recoveryMode;
    // 口令原样使用，不裁剪空白；恢复密钥里的空白在解析时忽略
    final empty = recovery ? _recovery.text.trim().isEmpty : _password.text.isEmpty;
    setState(() {
      _error = null;
      _fieldError = empty ? (recovery ? l10n.vaultRecoveryRequired : l10n.vaultPasswordRequired) : null;
    });
    if (empty) return;
    setState(() => _submitting = true);
    final session = ref.read(vaultSessionProvider.notifier);
    void onStage(UnlockStage stage) {
      if (mounted) setState(() => _stage = stage);
    }

    try {
      if (recovery) {
        await session.unlockWithRecoveryKey(_recovery.text, onStage: onStage);
      } else {
        await session.unlockWithPassword(_password.text, onStage: onStage);
      }
      // 解锁之后这一页换成里面的内容
      _password.clear();
      _recovery.clear();
    } catch (error) {
      if (!mounted) return;
      setState(() {
        _error = describeVaultError(l10n, error, recovery: recovery);
        // 输错了就清掉，重新输入；断网、服务器出错时留着（isWrongSecret）。恢复密钥很长，不清
        if (!recovery && isWrongSecret(error)) _password.clear();
      });
    } finally {
      if (mounted) {
        setState(() {
          _submitting = false;
          _stage = null;
        });
      }
    }
  }

  void _forgotAll() {
    final l10n = AppLocalizations.of(context);
    showCupertinoDialog<void>(
      context: context,
      builder: (context) => AppDialog(
        key: const Key('vault-forgot-dialog'),
        title: Text(l10n.vaultForgotAllTitle),
        content: Text(l10n.vaultForgotAllMessage),
        actions: [
          AppDialogAction(isDefaultAction: true, onPressed: () => Navigator.pop(context), child: Text(l10n.ok)),
        ],
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context);
    final device = ref.watch(vaultSessionProvider.select((s) => s.deviceUnlock)) == true;
    final problem = ref.watch(vaultSessionProvider.select((s) => s.deviceProblem));
    final problemText = problem == null ? null : describeDeviceProblem(l10n, problem);
    final reason = problemText ?? lockReasonText(l10n, ref.watch(vaultSessionProvider.select((s) => s.lockReason)));
    // 读到了数据块、应用锁揭开了：该弹的话弹一次指纹框
    ref.listen(vaultSessionProvider.select((s) => s.deviceUnlock), (_, _) => _scheduleAutoPrompt());
    ref.listen(appLockProvider.select((s) => s.hidden), (_, hidden) {
      if (!hidden) _scheduleAutoPrompt();
    });
    ref.listen(privateWindowProvider.select((s) => s.covered), (_, covered) {
      if (!covered) _scheduleAutoPrompt();
    });
    ref.listen(a11yGateProvider.select((s) => s.covering), (_, covering) {
      if (!covering) _scheduleAutoPrompt();
    });
    final stage = switch (_stage) {
      UnlockStage.deriving => l10n.vaultStageDeriving,
      UnlockStage.verifying => l10n.vaultStageVerifying,
      UnlockStage.decrypting => l10n.vaultStageDecrypting,
      null => _submitting ? l10n.vaultStageVerifying : null,
    };
    return Column(
      key: const Key('vault-unlock'),
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        FormGap.top,
        const VaultA11yAlert(),
        if (reason != null) ...[
          FormAlert(
            reason,
            key: Key(problemText != null ? 'vault-device-problem' : 'vault-lock-reason'),
            color: problemText != null ? CupertinoColors.systemOrange : CupertinoColors.systemBlue,
          ),
          FormGap.block,
        ],
        FormTitle(l10n.vaultUnlockTitle),
        FormGap.tight,
        FormNote(
          _recoveryMode
              ? l10n.vaultUnlockRecoveryIntro
              : device
              ? l10n.vaultUnlockIntroDevice
              : l10n.vaultUnlockIntro,
        ),
        FormGap.block,
        FormCard(
          children: [
            if (_recoveryMode)
              SecretField(
                key: const Key('vault-recovery-key'),
                controller: _recovery,
                placeholder: l10n.vaultRecoveryPlaceholder,
                obscure: false,
                lines: 3,
                uppercase: true,
                enabled: !_submitting,
                error: _fieldError,
              )
            else
              SecretField(
                key: const Key('vault-password'),
                controller: _password,
                focusNode: _passwordFocus,
                placeholder: l10n.vaultPasswordLabel,
                enabled: !_submitting,
                error: _fieldError,
                textInputAction: TextInputAction.done,
                onSubmitted: (_) => _submit(),
              ),
          ],
        ),
        if (_error case final error?) ...[FormGap.block, FormAlert(error, key: const Key('vault-unlock-error'))],
        FormGap.button,
        PrimaryButton(
          key: const Key('vault-unlock-submit'),
          label: l10n.vaultUnlockSubmit,
          busyLabel: stage,
          onPressed: _submit,
          padding: EdgeInsets.zero,
        ),
        FormGap.tight,
        if (device && !_recoveryMode)
          FormLink(
            key: const Key('vault-unlock-fingerprint'),
            label: l10n.vaultUseFingerprint,
            icon: LucideIcons.fingerprintPattern,
            onPressed: _submitting || _prompting ? null : _fingerprint,
          ),
        FormLink(
          key: const Key('vault-unlock-switch'),
          label: _recoveryMode ? l10n.vaultUsePassword : l10n.vaultUseRecovery,
          onPressed: _submitting ? null : _switchMode,
        ),
        if (_recoveryMode)
          FormLink(
            key: const Key('vault-unlock-forgot'),
            label: l10n.vaultForgotAll,
            secondary: true,
            onPressed: _submitting ? null : _forgotAll,
          ),
        FormGap.button,
      ],
    );
  }
}
