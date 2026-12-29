// 设置 · 私密笔记本 · 修改二级密码（M11 阶段 5，照 Web 设置里的「修改二级密码」）：当前的二级密码、新的二级密码
// （至少 8 个字，强度估算照 Web，偏弱要确认）、再输一次。只重新加密 Vault Key：里面的内容、恢复密钥、指纹解锁都不变。
// 要解锁着、联网；当前的密码不对时服务端返回 401，同样计入解锁的失败锁定。
// 忘了当前的二级密码的，改输恢复密钥（实例的能力位 vault_password_reset，没有时不给切换）。
// 私密笔记本上了锁（这一页开着时自动上锁了）：输入框清空，换成「要先解锁」。
import 'package:cupertino_ui/cupertino_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:sn_api/sn_api.dart';
import 'package:sn_crypto/sn_crypto.dart' show InvalidRecoveryKeyError;

import '../../core/ui/ui_kit.dart';
import '../../domain/editor/editor_providers.dart' show syncStateRowProvider;
import '../../domain/vault/vault_session.dart';
import '../../domain/vault/vault_setup.dart';
import '../../l10n/app_localizations.dart';
import 'vault_entry.dart';
import 'vault_texts.dart';

class VaultPasswordPage extends ConsumerStatefulWidget {
  const VaultPasswordPage({super.key, this.useRecoveryKey = false});

  /// 打开时就是恢复密钥模式（用恢复密钥解锁之后的「去设置」，vault_reset_offer.dart）
  final bool useRecoveryKey;

  @override
  ConsumerState<VaultPasswordPage> createState() => _VaultPasswordPageState();
}

class _VaultPasswordPageState extends ConsumerState<VaultPasswordPage> {
  final _current = TextEditingController();
  final _recovery = TextEditingController();
  late bool _recoveryMode = widget.useRecoveryKey;
  final _password = TextEditingController();
  final _confirm = TextEditingController();
  String? _currentError;
  VaultPasswordError? _passwordError;
  VaultPasswordError? _confirmError;
  String? _error;
  UnlockStage? _stage;
  bool _busy = false;

  @override
  void initState() {
    super.initState();
    _password.addListener(_onPasswordChanged);
  }

  @override
  void dispose() {
    // 先摘掉监听：清空输入框会通知它，这时页面已经在拆了，不能再 setState
    _password.removeListener(_onPasswordChanged);
    _clear();
    _current.dispose();
    _recovery.dispose();
    _password.dispose();
    _confirm.dispose();
    super.dispose();
  }

  void _onPasswordChanged() => setState(() {});

  void _clear() {
    _current.clear();
    _recovery.clear();
    _password.clear();
    _confirm.clear();
  }

  void _switchMode() => setState(() {
    _recoveryMode = !_recoveryMode;
    _current.clear();
    _recovery.clear();
    _currentError = null;
    _error = null;
  });

  Future<void> _submit() async {
    if (_busy) return;
    final l10n = AppLocalizations.of(context);
    final recovery = _recoveryMode;
    // 口令原样使用；恢复密钥里的空白在解析时忽略
    final empty = recovery ? _recovery.text.trim().isEmpty : _current.text.isEmpty;
    final errors = validateVaultPassword(_password.text, _confirm.text);
    setState(() {
      _error = null;
      _currentError = empty ? (recovery ? l10n.vaultRecoveryRequired : l10n.vaultCurrentRequired) : null;
      _passwordError = errors.password;
      _confirmError = errors.confirm;
    });
    if (_currentError != null || errors.password != null || errors.confirm != null) return;
    if (estimatePasswordStrength(_password.text).level == PasswordStrengthLevel.weak) {
      final agreed = await confirmWeakPassword(context);
      if (!agreed || !mounted) return;
    }
    setState(() => _busy = true);
    try {
      await ref
          .read(vaultSessionProvider.notifier)
          .changePassword(
            recovery ? _recovery.text : _current.text,
            _password.text,
            recovery: recovery,
            onStage: (stage) {
              if (mounted) setState(() => _stage = stage);
            },
          );
      _clear();
      Toast.post(l10n.vaultChanged);
      if (mounted) context.pop();
    } catch (error) {
      if (!mounted) return;
      setState(() {
        // 恢复密钥很长，输错了也留着改
        if (!recovery && isWrongSecret(error)) _current.clear();
        if (isSameAsMaster(error)) {
          _passwordError = VaultPasswordError.sameAsMaster;
        } else if (error is InvalidRecoveryKeyError) {
          _currentError = describeVaultError(l10n, error);
        } else if (error is ApiException && error.code == 'invalid_credentials') {
          _currentError = recovery ? l10n.vaultErrorWrongRecoveryKey : l10n.vaultCurrentWrong;
        } else {
          _error = describeVaultError(l10n, error);
        }
      });
    } finally {
      if (mounted) {
        setState(() {
          _busy = false;
          _stage = null;
        });
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context);
    final unlocked = ref.watch(vaultUnlockedProvider);
    final canReset = ref.watch(syncStateRowProvider.select((s) => s.value?.vaultPasswordReset == true));
    // 上了锁：输入的密码不留在页面上
    ref.listen(vaultUnlockedProvider, (_, unlocked) {
      if (!unlocked) _clear();
    });
    final stage = switch (_stage) {
      UnlockStage.deriving => l10n.vaultStageDeriving,
      UnlockStage.verifying || UnlockStage.decrypting => l10n.vaultSaving,
      null => _busy ? l10n.vaultStageVerifying : null,
    };
    return CupertinoPageScaffold(
      backgroundColor: CupertinoColors.systemGroupedBackground,
      navigationBar: CupertinoNavigationBar(middle: Text(l10n.settingsVaultChangePassword)),
      child: SafeArea(
        child: ListView(
          key: const Key('vault-password-page'),
          keyboardDismissBehavior: ScrollViewKeyboardDismissBehavior.onDrag,
          children: unlocked
              ? [
                  FormGap.top,
                  FormNote(l10n.vaultChangePasswordIntro),
                  if (_error case final error?) ...[
                    FormGap.block,
                    FormAlert(error, key: const Key('vault-change-error')),
                  ],
                  FormGap.block,
                  FormCard(
                    children: [
                      if (_recoveryMode)
                        SecretField(
                          key: const Key('vault-current-recovery'),
                          controller: _recovery,
                          placeholder: l10n.vaultSheetRecoveryKey,
                          obscure: false,
                          lines: 3,
                          uppercase: true,
                          enabled: !_busy,
                          error: _currentError,
                        )
                      else
                        SecretField(
                          key: const Key('vault-current-password'),
                          controller: _current,
                          placeholder: l10n.vaultCurrentPassword,
                          enabled: !_busy,
                          error: _currentError,
                          textInputAction: TextInputAction.next,
                        ),
                    ],
                  ),
                  if (canReset || _recoveryMode)
                    FormLink(
                      key: const Key('vault-current-switch'),
                      label: _recoveryMode ? l10n.vaultCurrentUsePassword : l10n.vaultCurrentUseRecovery,
                      start: true,
                      onPressed: _busy ? null : _switchMode,
                    )
                  else
                    FormGap.block,
                  FormCard(
                    children: [
                      SecretField(
                        key: const Key('vault-new-password'),
                        controller: _password,
                        placeholder: l10n.vaultNewPasswordPlaceholder,
                        enabled: !_busy,
                        error: passwordErrorText(l10n, _passwordError),
                        textInputAction: TextInputAction.next,
                      ),
                      if (_password.text.isNotEmpty)
                        PasswordStrengthBar(_password.text, key: const Key('vault-strength')),
                      SecretField(
                        key: const Key('vault-new-password-confirm'),
                        controller: _confirm,
                        placeholder: l10n.vaultPasswordConfirm,
                        enabled: !_busy,
                        error: passwordErrorText(l10n, _confirmError),
                        textInputAction: TextInputAction.done,
                        onSubmitted: (_) => _submit(),
                      ),
                    ],
                  ),
                  FormGap.button,
                  PrimaryButton(
                    key: const Key('vault-change-submit'),
                    label: l10n.vaultChangeSubmit,
                    busyLabel: stage,
                    onPressed: _submit,
                    padding: EdgeInsets.zero,
                  ),
                  FormGap.button,
                ]
              : const [VaultNeedUnlock()],
        ),
      ),
    );
  }
}

/// 私密笔记本上着锁：说明要先解锁，按钮去私密笔记本解锁
class VaultNeedUnlock extends ConsumerWidget {
  const VaultNeedUnlock({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l10n = AppLocalizations.of(context);
    return Column(
      key: const Key('vault-need-unlock'),
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        FormGap.top,
        FormAlert(l10n.vaultNeedUnlock, color: CupertinoColors.systemBlue),
        FormGap.button,
        PrimaryButton(
          key: const Key('vault-need-unlock-go'),
          label: l10n.settingsVaultGoUnlock,
          onPressed: () => openVault(context, ref),
          padding: EdgeInsets.zero,
        ),
        FormGap.button,
      ],
    );
  }
}
