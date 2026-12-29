// 再次验证主密码的对话框（照 Web 的 ReauthDialog）：服务端要求再次验证时弹出，验证成功返回 true，取消返回 false。
// 主密码只在本机派生成登录认证值（domain/auth/reauth.dart），不发给服务端。
import 'package:cupertino_ui/cupertino_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:sn_api/sn_api.dart';

import '../../domain/auth/reauth.dart';
import '../../l10n/app_localizations.dart';
import 'vault_texts.dart';
import '../../core/ui/app_dialog.dart';

Future<bool> showReauthDialog(BuildContext context) async =>
    await showCupertinoDialog<bool>(context: context, builder: (context) => const _ReauthDialog()) ?? false;

class _ReauthDialog extends ConsumerStatefulWidget {
  const _ReauthDialog();

  @override
  ConsumerState<_ReauthDialog> createState() => _ReauthDialogState();
}

class _ReauthDialogState extends ConsumerState<_ReauthDialog> {
  final _password = TextEditingController();
  String? _error;
  bool _busy = false;

  @override
  void dispose() {
    _password.clear();
    _password.dispose();
    super.dispose();
  }

  Future<void> _submit() async {
    if (_busy || _password.text.isEmpty) return;
    final l10n = AppLocalizations.of(context);
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      await ref.read(masterPasswordVerifierProvider)(_password.text);
      if (mounted) Navigator.of(context).pop(true);
    } catch (error) {
      if (!mounted) return;
      setState(() {
        _error = error is ApiException && error.code == 'invalid_credentials'
            ? l10n.reauthWrong
            : describeVaultError(l10n, error);
        if (isWrongSecret(error)) _password.clear();
      });
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context);
    return AppDialog(
      key: const Key('reauth-dialog'),
      title: Text(l10n.reauthTitle),
      content: Column(
        children: [
          Text(l10n.reauthMessage),
          const SizedBox(height: 12),
          CupertinoTextField(
            key: const Key('reauth-password'),
            controller: _password,
            placeholder: l10n.reauthPlaceholder,
            obscureText: true,
            autofocus: true,
            enabled: !_busy,
            autocorrect: false,
            enableSuggestions: false,
            enableIMEPersonalizedLearning: false,
            // 只有登录页让密码管理器填主密码；这里关掉（2026-12-16 定的）
            autofillHints: null,
            onSubmitted: (_) => _submit(),
          ),
          if (_error case final error?)
            Padding(
              padding: const EdgeInsets.only(top: 8),
              child: Text(
                error,
                key: const Key('reauth-error'),
                style: TextStyle(fontSize: 13, color: CupertinoColors.systemRed.resolveFrom(context)),
              ),
            ),
          if (_busy) const Padding(padding: EdgeInsets.only(top: 8), child: CupertinoActivityIndicator()),
        ],
      ),
      actions: [
        AppDialogAction(
          key: const Key('reauth-cancel'),
          onPressed: _busy ? null : () => Navigator.of(context).pop(false),
          child: Text(l10n.cancel),
        ),
        AppDialogAction(
          key: const Key('reauth-submit'),
          isDefaultAction: true,
          onPressed: _busy ? null : _submit,
          child: Text(l10n.reauthSubmit),
        ),
      ],
    );
  }
}
