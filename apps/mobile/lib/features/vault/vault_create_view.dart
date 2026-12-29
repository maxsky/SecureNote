// 创建私密笔记本的向导（照移动 Web 的 VaultCreateWizard，2026-12-03 定的 App 里也能创建，D43）：
// 设置二级密码 → 保存恢复密钥 → 确认抄对了 → 提交。
//
// 密钥、恢复密钥、两个密钥槽都在第一步里在本机生成好；最后一步确认通过才提交（POST /vault）。中途放弃的话服务端
// 什么都不知道，生成的东西清零丢掉。提交要求最近再次验证过主密码：服务端要求时弹出主密码的输入框。
import 'package:cupertino_ui/cupertino_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:sn_api/sn_api.dart';

import '../../core/ui/ui_kit.dart';
import '../../domain/auth/reauth.dart';
import '../../domain/vault/vault_session.dart';
import '../../domain/vault/vault_setup.dart';
import '../../l10n/app_localizations.dart';
import 'reauth_dialog.dart';
import 'recovery_key_panel.dart';
import 'vault_guard_view.dart';
import 'vault_texts.dart';

enum _Step { password, recovery, confirm }

class VaultCreateView extends ConsumerStatefulWidget {
  const VaultCreateView({super.key});

  @override
  ConsumerState<VaultCreateView> createState() => _VaultCreateViewState();
}

class _VaultCreateViewState extends ConsumerState<VaultCreateView> {
  _Step _step = _Step.password;
  final _password = TextEditingController();
  final _confirm = TextEditingController();
  VaultPasswordError? _passwordError;
  VaultPasswordError? _confirmError;
  String? _error;
  bool _busy = false;
  bool _saved = false;

  /// 第一步里生成好、等着提交的东西（里面有 Vault Key）
  PreparedVault? _prepared;
  List<int> _picks = const [];
  List<TextEditingController> _groups = const [];
  List<bool> _wrong = const [];

  @override
  void initState() {
    super.initState();
    _password.addListener(_onPasswordChanged);
  }

  @override
  void dispose() {
    _discard();
    _password.clear();
    _confirm.clear();
    _password.dispose();
    _confirm.dispose();
    for (final group in _groups) {
      group.dispose();
    }
    super.dispose();
  }

  void _onPasswordChanged() => setState(() {});

  void _discard() {
    _prepared?.discard();
    _prepared = null;
    _saved = false;
  }

  /// 第一步：检查二级密码，在本机生成密钥和恢复密钥
  Future<void> _submitPassword() async {
    if (_busy) return;
    final l10n = AppLocalizations.of(context);
    final errors = validateVaultPassword(_password.text, _confirm.text);
    setState(() {
      _error = null;
      _passwordError = errors.password;
      _confirmError = errors.confirm;
    });
    if (errors.password != null || errors.confirm != null) return;
    if (estimatePasswordStrength(_password.text).level == PasswordStrengthLevel.weak) {
      final agreed = await confirmWeakPassword(context);
      if (!agreed || !mounted) return;
    }
    setState(() => _busy = true);
    try {
      _discard();
      _prepared = await ref.read(vaultSessionProvider.notifier).prepareCreation(_password.text);
      // 二级密码已经用完，不在页面上多留
      _password.clear();
      _confirm.clear();
      if (mounted) setState(() => _step = _Step.recovery);
    } catch (error) {
      if (!mounted) return;
      setState(() {
        if (isSameAsMaster(error)) {
          _passwordError = VaultPasswordError.sameAsMaster;
        } else {
          _error = describeVaultError(l10n, error);
        }
      });
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  void _toConfirm() {
    if (!_saved) return;
    for (final group in _groups) {
      group.dispose();
    }
    setState(() {
      _picks = pickConfirmGroups();
      _groups = [for (final _ in _picks) TextEditingController()];
      _wrong = [for (final _ in _picks) false];
      _error = null;
      _step = _Step.confirm;
    });
  }

  /// 第三步：输入的几组都对上了才提交
  Future<void> _finish() async {
    final prepared = _prepared;
    if (_busy || prepared == null) return;
    final l10n = AppLocalizations.of(context);
    final wrong = [
      for (var i = 0; i < _picks.length; i++) !matchesGroup(prepared.recoveryKey, _picks[i], _groups[i].text),
    ];
    setState(() {
      _wrong = wrong;
      _error = null;
    });
    if (wrong.any((item) => item)) return;
    setState(() => _busy = true);
    try {
      await ref.read(vaultSessionProvider.notifier).commitCreation(prepared, reauth: _askReauth);
      _prepared = null;
      Toast.post(l10n.vaultCreated);
      // 创建成功后直接是解锁态，这一页换成里面的内容
    } on ReauthCancelled {
      // 取消了再次验证：留在这一步
    } on ApiException catch (error) {
      if (error.code == 'conflict') {
        // 已经在别处创建过了：这一份作废，回到解锁页
        _discard();
        Toast.post(l10n.vaultCreateExists);
        await ref.read(vaultSessionProvider.notifier).refresh();
        return;
      }
      if (mounted) setState(() => _error = describeVaultError(l10n, error));
    } catch (error) {
      if (mounted) setState(() => _error = describeVaultError(l10n, error));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  /// 服务端要求再次验证主密码：弹框期间下面的按钮不转圈（等的是人，不是网络）
  Future<bool> _askReauth() async {
    if (!mounted) return false;
    setState(() => _busy = false);
    final ok = await showReauthDialog(context);
    if (mounted && ok) setState(() => _busy = true);
    return ok;
  }

  void _cancel() {
    _discard();
    setState(() {
      _error = null;
      _step = _Step.password;
    });
  }

  Widget _stepHeader(AppLocalizations l10n) {
    final (index, name) = switch (_step) {
      _Step.password => (1, l10n.vaultStepPassword),
      _Step.recovery => (2, l10n.vaultStepRecovery),
      _Step.confirm => (3, l10n.vaultStepConfirm),
    };
    return FormTitle(l10n.vaultCreateStep(index, name), key: Key('vault-create-step-$index'));
  }

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context);
    // 开着无障碍服务时顶上写出来（第 6.3 节：创建就是验证这一步）
    final children = <Widget>[FormGap.top, const VaultA11yAlert(), _stepHeader(l10n)];
    // 出错的说明放在标题下面
    void error() {
      if (_error case final error?) {
        children.addAll([FormGap.block, FormAlert(error, key: const Key('vault-create-error'))]);
      }
    }

    switch (_step) {
      case _Step.password:
        children.add(FormGap.tight);
        final intro = [l10n.vaultCreateIntro1, l10n.vaultCreateIntro2, l10n.vaultCreateIntro3];
        for (var i = 0; i < intro.length; i++) {
          if (i > 0) children.add(const SizedBox(height: 8));
          children.add(FormNote(intro[i]));
        }
        error();
        children.addAll([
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
              if (_password.text.isNotEmpty) PasswordStrengthBar(_password.text, key: const Key('vault-strength')),
              SecretField(
                key: const Key('vault-new-password-confirm'),
                controller: _confirm,
                placeholder: l10n.vaultPasswordConfirm,
                enabled: !_busy,
                error: passwordErrorText(l10n, _confirmError),
                textInputAction: TextInputAction.done,
                onSubmitted: (_) => _submitPassword(),
              ),
            ],
          ),
          FormGap.button,
          PrimaryButton(
            key: const Key('vault-create-next'),
            label: l10n.vaultNext,
            busyLabel: _busy ? l10n.vaultStageDeriving : null,
            onPressed: _submitPassword,
            padding: EdgeInsets.zero,
          ),
        ]);
      case _Step.recovery:
        error();
        children.addAll([
          FormGap.block,
          FormAlert(l10n.vaultRecoveryIntro, color: CupertinoColors.systemOrange),
          FormGap.block,
          RecoveryKeyPanel(recoveryKey: _prepared!.recoveryKey),
          FormGap.tight,
          FormNote(l10n.vaultRecoveryLocalOnly),
          FormGap.block,
          FormCard(
            children: [
              CupertinoListTile(
                key: const Key('recovery-saved'),
                title: Text(l10n.vaultRecoverySavedCheck),
                leading: CupertinoCheckbox(
                  value: _saved,
                  onChanged: (value) => setState(() => _saved = value ?? false),
                ),
                onTap: () => setState(() => _saved = !_saved),
              ),
            ],
          ),
          FormGap.button,
          PrimaryButton(
            key: const Key('vault-create-to-confirm'),
            label: l10n.vaultNext,
            onPressed: _saved ? _toConfirm : null,
            padding: EdgeInsets.zero,
          ),
          FormGap.tight,
          FormLink(key: const Key('vault-create-cancel'), label: l10n.cancel, onPressed: _cancel),
        ]);
      case _Step.confirm:
        children.addAll([FormGap.tight, FormNote(l10n.vaultConfirmIntro)]);
        error();
        children.addAll([
          FormGap.block,
          RecoveryKeyConfirm(picks: _picks, controllers: _groups, wrong: _wrong, enabled: !_busy, onSubmitted: _finish),
          FormGap.button,
          PrimaryButton(
            key: const Key('vault-create-finish'),
            label: l10n.vaultCreateFinish,
            busyLabel: _busy ? l10n.vaultCreating : null,
            onPressed: _finish,
            padding: EdgeInsets.zero,
          ),
          FormGap.tight,
          FormLink(
            key: const Key('vault-create-back'),
            label: l10n.vaultBack,
            onPressed: _busy ? null : () => setState(() => _step = _Step.recovery),
          ),
        ]);
    }
    children.add(FormGap.button);
    return Column(key: const Key('vault-create'), crossAxisAlignment: CrossAxisAlignment.stretch, children: children);
  }
}
