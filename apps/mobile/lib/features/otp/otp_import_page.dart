// 导入（M13 阶段 8，otp_import.dart）：选一个文件（Aegis、2FAS、Ente Auth、本 App 的加密备份、otpauth:// 链接列表），
// 或者连续扫 Google Authenticator 的导出码；加密的输密码（系统输入法，关掉个性化学习）或恢复密钥（App 自带的键盘）；
// 看摘要（导入几个、跳过哪些、为什么），确认后写进本地库、推送。
import 'dart:async';

import 'package:cupertino_ui/cupertino_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';

import '../../core/ui/grouped_list.dart';
import '../../core/ui/ui_kit.dart';
import '../../domain/otp/otp_import.dart';
import '../../domain/otp/otp_ward.dart';
import '../../l10n/app_localizations.dart';
import '../vault/vault_texts.dart';
import 'otp_add.dart' show OtpUnlockedScope;
import 'otp_page.dart' show describeOtpError;
import 'recovery_key_entry.dart';

/// 「来自哪里」：别家 App 的名字套进同一句；链接列表、自己的备份各写整句（中文不拼成「来自 链接列表」）
String otpImportFromText(AppLocalizations l10n, OtpWardImportFormat format) => switch (format) {
  OtpWardImportFormat.uriList => l10n.otpImportFromLinks,
  OtpWardImportFormat.backup => l10n.otpImportFromBackup,
  OtpWardImportFormat.googleAuthenticator => l10n.otpImportFrom('Google Authenticator'),
  OtpWardImportFormat.aegis => l10n.otpImportFrom('Aegis'),
  OtpWardImportFormat.twoFas => l10n.otpImportFrom('2FAS'),
  OtpWardImportFormat.ente => l10n.otpImportFrom('Ente Auth'),
};

String otpSkipReasonText(AppLocalizations l10n, OtpWardSkipReason reason) => switch (reason) {
  OtpWardSkipReason.duplicate => l10n.otpSkipDuplicate,
  OtpWardSkipReason.hotp => l10n.otpSkipHotp,
  OtpWardSkipReason.type => l10n.otpSkipType,
  OtpWardSkipReason.algorithm => l10n.otpSkipAlgorithm,
  OtpWardSkipReason.digits => l10n.otpSkipDigits,
  OtpWardSkipReason.period => l10n.otpSkipPeriod,
  OtpWardSkipReason.seed => l10n.otpSkipSeed,
  OtpWardSkipReason.limit => l10n.otpSkipLimit,
  OtpWardSkipReason.invalid => l10n.otpSkipInvalid,
  OtpWardSkipReason.trashed => l10n.otpSkipTrashed,
};

String _errorText(AppLocalizations l10n, OtpImportError error) => switch (error) {
  OtpImportError.format => l10n.otpImportErrorFormat,
  OtpImportError.damaged => l10n.otpImportErrorDamaged,
  OtpImportError.tooLarge => l10n.otpImportErrorTooLarge,
  OtpImportError.io => l10n.otpImportErrorIo,
  OtpImportError.wrongPassword => l10n.otpImportWrongPassword,
  OtpImportError.wrongRecoveryKey => l10n.otpRecoverWrong,
  OtpImportError.badRecoveryKey => l10n.otpRecoverMalformed,
  OtpImportError.scan => l10n.otpImportErrorScan,
  OtpImportError.failed => l10n.otpErrorGeneric,
};

class OtpImportPage extends ConsumerStatefulWidget {
  const OtpImportPage({super.key, this.scanned = false});

  /// 从扫码页、粘贴来的：OTPWard 里已经有一张导出码，进来就读
  final bool scanned;

  @override
  ConsumerState<OtpImportPage> createState() => _OtpImportPageState();
}

class _OtpImportPageState extends ConsumerState<OtpImportPage> {
  final _password = TextEditingController();
  final _entry = RecoveryKeyEntryController();
  bool _busy = false;

  @override
  void initState() {
    super.initState();
    if (widget.scanned) Future.microtask(() => _run(() => _notifier.scanned()));
  }

  @override
  void dispose() {
    _password.dispose();
    _entry.dispose();
    super.dispose();
  }

  OtpImport get _notifier => ref.read(otpImportProvider.notifier);

  Future<void> _run(Future<void> Function() action) async {
    if (_busy) return;
    setState(() => _busy = true);
    try {
      await action();
    } catch (error) {
      if (mounted) {
        if (describeOtpError(AppLocalizations.of(context), error) case final text?) Toast.post(text);
      }
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _scan() async {
    final scanned = await context.push<bool>('/otp/add/scan?purpose=import');
    if (scanned == true && mounted) await _run(_notifier.scanned);
  }

  Future<void> _submitPassword() async {
    final text = _password.text;
    if (text.isEmpty) return;
    await _run(() => _notifier.submitPassword(text));
    // 读到了就清掉输入框；密码不对时留着改
    if (mounted && ref.read(otpImportProvider).step != OtpImportStep.password) _password.clear();
  }

  Future<void> _commit() async {
    final l10n = AppLocalizations.of(context);
    final accounts = ref.read(otpImportProvider).accounts;
    await _run(() async {
      await _notifier.commit();
      Toast.post(l10n.otpImportDone(accounts));
      if (mounted) context.pop();
    });
  }

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context);
    final state = ref.watch(otpImportProvider);
    final error = state.error == null ? null : _errorText(l10n, state.error!);
    final Widget body = switch (state.step) {
      OtpImportStep.idle => _idle(l10n, error),
      OtpImportStep.password => _passwordStep(l10n, error),
      OtpImportStep.recoveryKey => _recoveryStep(l10n, error),
      OtpImportStep.review || OtpImportStep.saving || OtpImportStep.done => _review(l10n, state, error),
    };
    return OtpUnlockedScope(
      child: CupertinoPageScaffold(
        key: const Key('otp-import-page'),
        backgroundColor: CupertinoColors.systemGroupedBackground,
        navigationBar: CupertinoNavigationBar(
          middle: Text(l10n.otpImportTitle),
          leading: CupertinoButton(
            key: const Key('otp-import-cancel'),
            padding: EdgeInsets.zero,
            onPressed: () => context.pop(),
            child: Text(l10n.cancel),
          ),
        ),
        child: SafeArea(child: body),
      ),
    );
  }

  Widget _idle(AppLocalizations l10n, String? error) => ListView(
    key: const Key('otp-import-idle'),
    children: [
      FormGap.top,
      FormNote(l10n.otpImportIntro),
      if (error != null) ...[FormGap.block, FormAlert(error, key: const Key('otp-import-error'))],
      FormGap.button,
      PrimaryButton(
        key: const Key('otp-import-file'),
        label: l10n.otpImportPickFile,
        busyLabel: _busy ? l10n.otpImportPickFile : null,
        padding: EdgeInsets.zero,
        onPressed: () => _run(_notifier.pickFile),
      ),
      FormLink(
        key: const Key('otp-import-scan'),
        icon: LucideIcons.scanQrCode,
        label: l10n.otpImportScan,
        onPressed: _busy ? null : _scan,
      ),
    ],
  );

  Widget _passwordStep(AppLocalizations l10n, String? error) => ListView(
    key: const Key('otp-import-password-step'),
    children: [
      FormGap.top,
      FormTitle(l10n.otpImportPasswordTitle),
      FormGap.tight,
      FormNote(l10n.otpImportPasswordIntro),
      FormGap.block,
      FormCard(
        children: [
          Padding(
            padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
            child: CupertinoTextField.borderless(
              key: const Key('otp-import-password'),
              controller: _password,
              placeholder: l10n.otpImportPassword,
              obscureText: true,
              autofocus: true,
              autocorrect: false,
              enableSuggestions: false,
              // 别家备份的密码是唯一经过 Dart 的秘密：不让输入法学习、不让自动填充记下，也不让密码管理器把保存的登录密码
              // 填进来（不给提示时 cupertino_ui 默认是空列表，仍然参与自动填充；null 才关掉）（docs/05-threat-model.md 第 8.5 节）
              enableIMEPersonalizedLearning: false,
              autofillHints: null,
              keyboardType: TextInputType.visiblePassword,
              textInputAction: TextInputAction.done,
              onSubmitted: (_) => _submitPassword(),
              padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 12),
            ),
          ),
        ],
      ),
      if (error != null) ...[FormGap.block, FormAlert(error, key: const Key('otp-import-error'))],
      FormGap.button,
      PrimaryButton(
        key: const Key('otp-import-open'),
        label: l10n.otpImportOpen,
        busyLabel: _busy ? l10n.otpImportOpen : null,
        padding: EdgeInsets.zero,
        onPressed: _submitPassword,
      ),
      FormLink(
        key: const Key('otp-import-skip'),
        label: l10n.otpImportSkipFile,
        secondary: true,
        onPressed: () {
          _password.clear();
          _notifier.skipFile();
        },
      ),
    ],
  );

  Widget _recoveryStep(AppLocalizations l10n, String? error) => RecoveryKeyEntry(
    controller: _entry,
    enabled: !_busy,
    builder: (context, echo, keyboard) => Column(
      key: const Key('otp-import-recovery-step'),
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Expanded(
          child: ListView(
            children: [
              FormGap.top,
              FormTitle(l10n.otpImportRecoveryTitle),
              FormGap.tight,
              FormNote(l10n.otpImportRecoveryIntro),
              FormGap.block,
              echo,
              if (error != null) ...[FormGap.block, FormAlert(error, key: const Key('otp-import-error'))],
              FormGap.button,
              ListenableBuilder(
                listenable: _entry,
                builder: (context, _) => PrimaryButton(
                  key: const Key('otp-import-open'),
                  label: l10n.otpImportOpen,
                  busyLabel: _busy ? l10n.otpImportOpen : null,
                  padding: EdgeInsets.zero,
                  onPressed: _entry.complete ? () => _run(_notifier.submitRecoveryKey) : null,
                ),
              ),
              FormLink(
                key: const Key('otp-import-skip'),
                label: l10n.otpImportSkipFile,
                secondary: true,
                onPressed: _notifier.skipFile,
              ),
            ],
          ),
        ),
        keyboard,
        const SizedBox(height: 8),
      ],
    ),
  );

  Widget _review(AppLocalizations l10n, OtpImportState state, String? error) {
    final background = CupertinoColors.secondarySystemGroupedBackground.resolveFrom(context);
    final secondary = CupertinoColors.secondaryLabel.resolveFrom(context);
    final total = state.accounts + state.groups;
    return ListView(
      key: const Key('otp-import-review'),
      children: [
        CupertinoListSection.insetGrouped(
          header: state.format == null ? null : SectionText.header(otpImportFromText(l10n, state.format!)),
          children: [
            CupertinoListTile(
              key: const Key('otp-import-accounts'),
              backgroundColor: background,
              leading: const Icon(LucideIcons.shieldCheck),
              title: Text(state.accounts == 0 ? l10n.otpImportNothing : l10n.otpImportAccounts(state.accounts)),
            ),
            if (state.groups > 0)
              CupertinoListTile(
                backgroundColor: background,
                leading: const Icon(LucideIcons.folder),
                title: Text(l10n.otpImportGroups(state.groups)),
              ),
          ],
        ),
        if (state.shortened > 0) ...[
          FormAlert(l10n.otpImportShortened(state.shortened), color: CupertinoColors.systemOrange),
          FormGap.block,
        ],
        if (state.batchSize case final size?) ...[
          FormAlert(
            l10n.otpImportBatches(size, state.batchesSeen.length),
            key: const Key('otp-import-batches'),
            color: state.batchesMissing ? CupertinoColors.systemOrange : CupertinoColors.systemBlue,
          ),
          FormGap.block,
        ],
        if (error != null) ...[FormAlert(error, key: const Key('otp-import-error')), FormGap.block],
        if (state.skippedTotal > 0)
          CupertinoListSection.insetGrouped(
            key: const Key('otp-import-skipped'),
            header: SectionText.header(l10n.otpImportSkipped(state.skippedTotal)),
            footer: state.skippedTotal > state.skipped.length
                ? SectionText.footer(l10n.otpImportSkippedUnlisted(state.skippedTotal - state.skipped.length))
                : null,
            children: [
              for (final entry in state.skipped)
                CupertinoListTile(
                  backgroundColor: background,
                  title: Text(
                    [entry.issuer, entry.name].where((t) => t.isNotEmpty).join(' · ').ifEmpty(l10n.otpSkippedNoName),
                    overflow: TextOverflow.ellipsis,
                  ),
                  subtitle: Text(otpSkipReasonText(l10n, entry.reason), style: TextStyle(color: secondary)),
                ),
            ],
          ),
        FormGap.button,
        if (state.batchesMissing)
          PrimaryButton(
            key: const Key('otp-import-scan-next'),
            label: l10n.otpImportScanNext,
            padding: EdgeInsets.zero,
            onPressed: _busy ? null : _scan,
          ),
        if (total > 0)
          (state.batchesMissing
              ? FormLink(
                  key: const Key('otp-import-submit'),
                  label: l10n.otpImportSubmit,
                  onPressed: _busy ? null : _commit,
                )
              : PrimaryButton(
                  key: const Key('otp-import-submit'),
                  label: l10n.otpImportSubmit,
                  busyLabel: state.step == OtpImportStep.saving ? l10n.otpImportSaving : null,
                  padding: EdgeInsets.zero,
                  onPressed: _busy ? null : _commit,
                )),
        if (!state.batchesMissing)
          FormLink(
            key: const Key('otp-import-another'),
            label: l10n.otpImportAnotherFile,
            secondary: total > 0,
            onPressed: _busy ? null : () => _run(_notifier.pickFile),
          ),
        FormGap.block,
      ],
    );
  }
}

extension on String {
  String ifEmpty(String fallback) => isEmpty ? fallback : this;
}
