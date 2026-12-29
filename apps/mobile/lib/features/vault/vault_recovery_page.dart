// 设置 · 私密笔记本 · 重新生成恢复密钥（M11 阶段 5，照 Web 设置里的「重新生成恢复密钥」）：
// 核对当前的二级密码 → 显示新的恢复密钥（复制、存成文件，和创建向导同一个面板）→ 抄三组核对 → 提交。
// 新的恢复密钥在第二步才在本机生成，最后一步提交之前旧的仍然有效；中途放弃的话服务端什么都不知道。
// 私密笔记本上了锁（这一页开着时自动上锁了）：整个流程作废，恢复密钥不留在页面上，换成「要先解锁」。
import 'package:cupertino_ui/cupertino_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:sn_api/sn_api.dart';

import '../../core/ui/ui_kit.dart';
import '../../domain/vault/vault_session.dart';
import '../../domain/vault/vault_setup.dart';
import '../../l10n/app_localizations.dart';
import 'recovery_key_panel.dart';
import 'vault_password_page.dart' show VaultNeedUnlock;
import 'vault_texts.dart';

enum _Step { verify, show, confirm }

class VaultRecoveryPage extends ConsumerStatefulWidget {
  const VaultRecoveryPage({super.key});

  @override
  ConsumerState<VaultRecoveryPage> createState() => _VaultRecoveryPageState();
}

class _VaultRecoveryPageState extends ConsumerState<VaultRecoveryPage> {
  _Step _step = _Step.verify;
  final _current = TextEditingController();
  String? _currentError;
  String? _error;
  UnlockStage? _stage;
  bool _busy = false;
  bool _saved = false;

  /// 当前的二级密码派生的认证值，和在本机生成好、等着提交的新恢复密钥
  String? _currentAuth;
  PreparedRecovery? _prepared;
  List<int> _picks = const [];
  List<TextEditingController> _groups = const [];
  List<bool> _wrong = const [];

  @override
  void dispose() {
    _reset();
    _current.dispose();
    super.dispose();
  }

  /// 回到第一步，生成好的恢复密钥丢掉
  void _reset() {
    _current.clear();
    _currentAuth = null;
    _prepared = null;
    _saved = false;
    for (final group in _groups) {
      group.dispose();
    }
    _groups = const [];
    _picks = const [];
    _wrong = const [];
    _step = _Step.verify;
  }

  /// 第一步：核对当前的二级密码，然后在本机生成新的恢复密钥。这时还没有提交，旧的仍然有效
  Future<void> _verify() async {
    if (_busy) return;
    final l10n = AppLocalizations.of(context);
    setState(() {
      _error = null;
      _currentError = _current.text.isEmpty ? l10n.vaultCurrentRequired : null;
    });
    if (_currentError != null) return;
    setState(() => _busy = true);
    final session = ref.read(vaultSessionProvider.notifier);
    try {
      final auth = await session.verifyPassword(
        _current.text,
        onStage: (stage) {
          if (mounted) setState(() => _stage = stage);
        },
      );
      final prepared = await session.prepareRecoveryChange();
      _current.clear();
      if (!mounted) return;
      setState(() {
        _currentAuth = auth;
        _prepared = prepared;
        _step = _Step.show;
      });
    } on ApiException catch (error) {
      if (!mounted) return;
      setState(() {
        if (isWrongSecret(error)) _current.clear();
        if (error.code == 'invalid_credentials') {
          _currentError = l10n.vaultCurrentWrong;
        } else {
          _error = describeVaultError(l10n, error);
        }
      });
    } catch (error) {
      if (mounted) setState(() => _error = describeVaultError(l10n, error));
    } finally {
      if (mounted) {
        setState(() {
          _busy = false;
          _stage = null;
        });
      }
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

  /// 最后一步：输入的几组都对上了才提交。提交成功后旧的恢复密钥作废
  Future<void> _finish() async {
    final prepared = _prepared;
    final auth = _currentAuth;
    if (_busy || prepared == null || auth == null) return;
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
      await ref.read(vaultSessionProvider.notifier).commitRecoveryChange(auth, prepared);
      _reset();
      Toast.post(l10n.vaultRegenerated);
      if (mounted) context.pop();
    } catch (error) {
      if (mounted) setState(() => _error = describeVaultError(l10n, error));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  List<Widget> _body(AppLocalizations l10n) {
    final (index, name) = switch (_step) {
      _Step.verify => (1, l10n.vaultStepVerify),
      _Step.show => (2, l10n.vaultStepNewRecovery),
      _Step.confirm => (3, l10n.vaultStepConfirm),
    };
    final error = _error;
    final errorAlert = [
      if (error != null) ...[FormGap.block, FormAlert(error, key: const Key('vault-regenerate-error'))],
    ];
    final children = <Widget>[
      FormGap.top,
      FormTitle(l10n.vaultCreateStep(index, name), key: Key('vault-regenerate-step-$index')),
    ];
    switch (_step) {
      case _Step.verify:
        final stage = switch (_stage) {
          UnlockStage.deriving => l10n.vaultStageDeriving,
          UnlockStage.verifying || UnlockStage.decrypting => l10n.vaultStageVerifying,
          null => _busy ? l10n.vaultStageVerifying : null,
        };
        children.addAll([
          FormGap.tight,
          FormNote(l10n.vaultRegenerateIntro),
          ...errorAlert,
          FormGap.block,
          FormCard(
            children: [
              SecretField(
                key: const Key('vault-regenerate-password'),
                controller: _current,
                placeholder: l10n.vaultCurrentPassword,
                enabled: !_busy,
                error: _currentError,
                textInputAction: TextInputAction.done,
                onSubmitted: (_) => _verify(),
              ),
            ],
          ),
          FormGap.button,
          PrimaryButton(
            key: const Key('vault-regenerate-verify'),
            label: l10n.vaultNext,
            busyLabel: stage,
            onPressed: _verify,
            padding: EdgeInsets.zero,
          ),
        ]);
      case _Step.show:
        children.addAll([
          ...errorAlert,
          FormGap.block,
          FormAlert(l10n.vaultRegenerateShow, color: CupertinoColors.systemOrange),
          FormGap.block,
          RecoveryKeyPanel(recoveryKey: _prepared!.recoveryKey),
          FormGap.tight,
          FormNote(l10n.vaultRecoveryLocalOnly),
          FormGap.block,
          FormCard(
            children: [
              CupertinoListTile(
                key: const Key('recovery-saved'),
                title: Text(l10n.vaultRegenerateSaved),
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
            key: const Key('vault-regenerate-to-confirm'),
            label: l10n.vaultNext,
            onPressed: _saved ? _toConfirm : null,
            padding: EdgeInsets.zero,
          ),
          FormGap.tight,
          FormLink(key: const Key('vault-regenerate-cancel'), label: l10n.cancel, onPressed: () => context.pop()),
        ]);
      case _Step.confirm:
        children.addAll([
          FormGap.tight,
          FormNote(l10n.vaultConfirmIntro),
          ...errorAlert,
          FormGap.block,
          RecoveryKeyConfirm(picks: _picks, controllers: _groups, wrong: _wrong, enabled: !_busy, onSubmitted: _finish),
          FormGap.button,
          PrimaryButton(
            key: const Key('vault-regenerate-finish'),
            label: l10n.vaultRegenerateFinish,
            busyLabel: _busy ? l10n.vaultRegenerating : null,
            onPressed: _finish,
            padding: EdgeInsets.zero,
          ),
          FormGap.tight,
          FormLink(
            key: const Key('vault-regenerate-back'),
            label: l10n.vaultBack,
            onPressed: _busy ? null : () => setState(() => _step = _Step.show),
          ),
        ]);
    }
    children.add(FormGap.button);
    return children;
  }

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context);
    final unlocked = ref.watch(vaultUnlockedProvider);
    // 上了锁：整个流程作废，新的恢复密钥不留在页面上
    ref.listen(vaultUnlockedProvider, (_, unlocked) {
      if (!unlocked) setState(_reset);
    });
    return CupertinoPageScaffold(
      backgroundColor: CupertinoColors.systemGroupedBackground,
      navigationBar: CupertinoNavigationBar(middle: Text(l10n.settingsVaultRegenerate)),
      child: SafeArea(
        child: ListView(
          key: const Key('vault-recovery-page'),
          keyboardDismissBehavior: ScrollViewKeyboardDismissBehavior.onDrag,
          children: unlocked ? _body(l10n) : const [VaultNeedUnlock()],
        ),
      ),
    );
  }
}
