// 换恢复密钥（M13 阶段 8，otp_rekey.dart）：先选两个选项（同时删除实例备份、全部标成建议重新绑定），再显示新的恢复密钥、
// 核对 3 组（和启用共用，recovery_key_steps.dart），然后在服务端换上、用验证框在这台手机上存好。
// 在服务端换上之前离开就放弃，新生成的恢复密钥作废。
import 'dart:async';

import 'package:cupertino_ui/cupertino_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';

import '../../core/ui/app_dialog.dart';
import '../../core/ui/grouped_list.dart';
import '../../core/ui/ui_kit.dart';
import '../../domain/otp/otp_rekey.dart';
import '../../domain/otp/otp_ward.dart';
import '../../l10n/app_localizations.dart';
import '../vault/vault_texts.dart';
import 'otp_add.dart' show OtpUnlockedScope;
import 'otp_page.dart' show askOtpReauth, describeOtpError, otpPrompt;
import 'recovery_key_steps.dart';

String? _errorText(AppLocalizations l10n, OtpRekeyError? error) => switch (error) {
  null || OtpRekeyError.sealCanceled => null,
  OtpRekeyError.offline => l10n.otpErrorOffline,
  OtpRekeyError.pending => l10n.otpRekeyPending,
  OtpRekeyError.changed => l10n.otpRekeyChanged,
  OtpRekeyError.keyChanged => l10n.otpRekeyKeyChanged,
  OtpRekeyError.tooMany => l10n.otpRekeyTooMany,
  OtpRekeyError.databaseFull => l10n.otpRekeyDatabaseFull,
  OtpRekeyError.backupsKept => l10n.otpRekeyBackupsKept,
  OtpRekeyError.failed => l10n.otpErrorGeneric,
};

enum _KeyStep { show, confirm, finish }

class OtpRekeyPage extends ConsumerStatefulWidget {
  const OtpRekeyPage({super.key});

  @override
  ConsumerState<OtpRekeyPage> createState() => _OtpRekeyPageState();
}

class _OtpRekeyPageState extends ConsumerState<OtpRekeyPage> {
  /// 默认值都是关（docs/06-crypto-spec.md 第 9.10 节）
  bool _deleteBackups = false;
  bool _markRebind = false;
  _KeyStep _keyStep = _KeyStep.show;
  RecoveryGlyphs? _glyphs;
  String? _error;

  @override
  void dispose() {
    _glyphs?.dispose();
    super.dispose();
  }

  OtpRekey get _notifier => ref.read(otpRekeyProvider.notifier);

  Future<void> _begin() async {
    setState(() => _error = null);
    try {
      await _notifier.begin(markRebind: _markRebind, deleteBackups: _deleteBackups);
      if (!mounted) return;
      setState(() {
        _glyphs = ref.read(otpWardProvider).recoveryGlyphs();
        _keyStep = _KeyStep.show;
      });
    } catch (error) {
      if (mounted && error is! OtpRekeyException) {
        setState(() => _error = describeOtpError(AppLocalizations.of(context), error));
      }
    }
  }

  Future<void> _commit() async {
    final l10n = AppLocalizations.of(context);
    setState(() => _error = null);
    try {
      await _notifier.commit(otpPrompt(ref, l10n.otpPromptSaveTitle), reauth: () => askOtpReauth(context));
    } catch (error) {
      if (mounted && error is! OtpRekeyException) setState(() => _error = describeOtpError(l10n, error));
    }
    // 服务端换好了：恢复密钥用不着再显示
    if (ref.read(otpRekeyProvider).step.index >= OtpRekeyStep.sealing.index) {
      _glyphs?.dispose();
      _glyphs = null;
    }
  }

  Future<void> _seal() async {
    final l10n = AppLocalizations.of(context);
    try {
      await _notifier.seal(otpPrompt(ref, l10n.otpPromptSaveTitle), reauth: () => askOtpReauth(context));
    } catch (_) {
      // 状态里写着（sealCanceled），页面上有「保存到这台手机」
    }
  }

  Future<bool> _confirmLeave() async {
    final l10n = AppLocalizations.of(context);
    final leave = await showCupertinoDialog<bool>(
      context: context,
      builder: (dialog) => AppDialog(
        title: Text(l10n.otpCancelRekeyTitle),
        content: Text(l10n.otpCancelRekeyMessage),
        actions: [
          AppDialogAction(onPressed: () => Navigator.pop(dialog, false), child: Text(l10n.otpCancelRekeyKeep)),
          AppDialogAction(
            key: const Key('otp-rekey-abandon'),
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
    final state = ref.watch(otpRekeyProvider);
    final error = _error ?? _errorText(l10n, state.error);
    final glyphs = _glyphs;
    final Widget body = switch (state.step) {
      OtpRekeyStep.options => _options(l10n, error),
      OtpRekeyStep.preparing => _busyView(l10n.otpRekeyPreparing),
      OtpRekeyStep.key || OtpRekeyStep.committing when glyphs != null => switch (_keyStep) {
        _KeyStep.show => RecoveryKeyShow(
          glyphs: glyphs,
          title: l10n.otpRekeyKeyTitle,
          intro: l10n.otpRekeyKeyIntro,
          keyPrefix: 'otp-rekey',
          onNext: () => setState(() => _keyStep = _KeyStep.confirm),
        ),
        _KeyStep.confirm => RecoveryKeyConfirm(
          keyPrefix: 'otp-rekey',
          onConfirmed: () => setState(() => _keyStep = _KeyStep.finish),
          onBack: () => setState(() => _keyStep = _KeyStep.show),
        ),
        _KeyStep.finish => _finish(l10n, state, error),
      },
      OtpRekeyStep.key || OtpRekeyStep.committing => _busyView(l10n.otpRekeyCommitting),
      OtpRekeyStep.sealing => _sealing(l10n, state),
      OtpRekeyStep.done => _done(l10n, state, error),
    };
    // 服务端换上之前离开要确认（新的恢复密钥作废）；正在换的时候不让走
    final guarded = state.step == OtpRekeyStep.key && glyphs != null;
    final blocked = state.step == OtpRekeyStep.preparing || state.step == OtpRekeyStep.committing;
    return OtpUnlockedScope(
      child: PopScope(
        canPop: !guarded && !blocked,
        onPopInvokedWithResult: (didPop, _) async {
          if (didPop || !guarded) return;
          if (!await _confirmLeave() || !mounted) return;
          _glyphs?.dispose();
          setState(() => _glyphs = null);
          WidgetsBinding.instance.addPostFrameCallback((_) {
            if (mounted) context.pop();
          });
        },
        child: CupertinoPageScaffold(
          key: const Key('otp-rekey-page'),
          backgroundColor: CupertinoColors.systemGroupedBackground,
          navigationBar: CupertinoNavigationBar(
            middle: Text(l10n.otpRekeyTitle),
            // 完成了只留「完成」按钮，不要自动加的「取消」
            automaticallyImplyLeading: state.step != OtpRekeyStep.done,
            leading: state.step == OtpRekeyStep.done
                ? null
                : CupertinoButton(
                    key: const Key('otp-rekey-cancel'),
                    padding: EdgeInsets.zero,
                    onPressed: blocked ? null : () => Navigator.maybePop(context),
                    child: Text(l10n.cancel),
                  ),
          ),
          child: SafeArea(child: body),
        ),
      ),
    );
  }

  Widget _busyView(String label) => Padding(
    padding: const EdgeInsets.only(top: 96),
    child: Column(
      children: [
        const CupertinoActivityIndicator(),
        const SizedBox(height: 12),
        Text(label, style: TextStyle(color: CupertinoColors.secondaryLabel.resolveFrom(context))),
      ],
    ),
  );

  Widget _options(AppLocalizations l10n, String? error) {
    final background = CupertinoColors.secondarySystemGroupedBackground.resolveFrom(context);
    final primary = CupertinoTheme.of(context).primaryColor;
    return ListView(
      key: const Key('otp-rekey-options'),
      children: [
        FormGap.top,
        FormNote(l10n.otpRekeyIntro),
        FormGap.block,
        // 先换密钥、再重新绑定（06 第 9.10 节，2026-12-15 定的：选项页和完成页都写）
        FormAlert(l10n.otpRekeyOrder, key: const Key('otp-rekey-order'), color: CupertinoColors.systemOrange),
        CupertinoListSection.insetGrouped(
          footer: SectionText.footer(l10n.otpRekeyDeleteBackupsNote),
          children: [
            SwitchTile(
              switchKey: const Key('otp-rekey-delete-backups'),
              backgroundColor: background,
              leading: Icon(LucideIcons.databaseBackup, color: primary),
              title: Text(l10n.otpRekeyDeleteBackups),
              value: _deleteBackups,
              onChanged: (value) => setState(() => _deleteBackups = value),
            ),
          ],
        ),
        CupertinoListSection.insetGrouped(
          footer: SectionText.footer(l10n.otpRekeyMarkRebindNote),
          children: [
            SwitchTile(
              switchKey: const Key('otp-rekey-mark-rebind'),
              backgroundColor: background,
              leading: Icon(LucideIcons.link2, color: primary),
              title: Text(l10n.otpRekeyMarkRebind),
              value: _markRebind,
              onChanged: (value) => setState(() => _markRebind = value),
            ),
          ],
        ),
        if (error != null) ...[FormAlert(error, key: const Key('otp-rekey-error')), FormGap.block],
        FormGap.tight,
        PrimaryButton(
          key: const Key('otp-rekey-start'),
          label: l10n.otpRekeyStart,
          padding: EdgeInsets.zero,
          onPressed: _begin,
        ),
        FormGap.block,
      ],
    );
  }

  Widget _finish(AppLocalizations l10n, OtpRekeyState state, String? error) => ListView(
    key: const Key('otp-rekey-finish'),
    children: [
      FormGap.top,
      FormTitle(l10n.otpFinishTitle),
      FormGap.tight,
      FormNote(l10n.otpRekeyFinishIntro),
      if (error != null) ...[FormGap.block, FormAlert(error, key: const Key('otp-rekey-error'))],
      FormGap.button,
      PrimaryButton(
        key: const Key('otp-rekey-commit'),
        label: l10n.otpRekeyCommit,
        busyLabel: state.step == OtpRekeyStep.committing ? l10n.otpRekeyCommitting : null,
        padding: EdgeInsets.zero,
        onPressed: _commit,
      ),
    ],
  );

  Widget _sealing(AppLocalizations l10n, OtpRekeyState state) => ListView(
    key: const Key('otp-rekey-sealing'),
    children: [
      FormGap.top,
      if (state.error == OtpRekeyError.sealCanceled)
        FormAlert(l10n.otpRekeySealRetry, key: const Key('otp-rekey-unsaved'), color: CupertinoColors.systemOrange)
      else
        FormNote(l10n.otpRekeyFinishIntro),
      FormGap.button,
      PrimaryButton(
        key: const Key('otp-rekey-seal'),
        label: l10n.otpSaveHere,
        busyLabel: state.error == null ? l10n.otpFinishing : null,
        padding: EdgeInsets.zero,
        onPressed: _seal,
      ),
    ],
  );

  Widget _done(AppLocalizations l10n, OtpRekeyState state, String? error) => ListView(
    key: const Key('otp-rekey-done'),
    children: [
      FormGap.top,
      FormTitle(l10n.otpRekeyDoneTitle),
      FormGap.tight,
      FormNote(l10n.otpRekeyDoneIntro),
      FormGap.block,
      FormAlert(l10n.otpRekeyDoneOrder, key: const Key('otp-rekey-done-order'), color: CupertinoColors.systemBlue),
      if (_notifier.markedRebind) ...[
        FormGap.block,
        FormAlert(l10n.otpRekeyDoneRebind, key: const Key('otp-rekey-rebind'), color: CupertinoColors.systemOrange),
      ],
      if (error != null) ...[
        FormGap.block,
        FormAlert(error, key: const Key('otp-rekey-error'), color: CupertinoColors.systemOrange),
      ] else if (_deleteBackups) ...[
        FormGap.block,
        FormAlert(l10n.otpRekeyBackupsDeleted(state.backupsDeleted), color: CupertinoColors.systemBlue),
      ],
      FormGap.button,
      PrimaryButton(
        key: const Key('otp-rekey-close'),
        label: l10n.otpRekeyDone,
        padding: EdgeInsets.zero,
        onPressed: () => context.pop(),
      ),
    ],
  );
}
