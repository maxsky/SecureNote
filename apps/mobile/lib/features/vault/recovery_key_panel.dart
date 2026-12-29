// 恢复密钥的显示、保存和抄写确认（照 Web 的 RecoveryKeyPanel、RecoveryKeyConfirm）。创建向导和
// 设置里的「重新生成恢复密钥」（vault_recovery_page.dart）用。显示成 3 列（放不下 2 列）、带序号（core/ui/recovery_key_grid.dart）；
// App 里能复制（剪贴板标成敏感）、存成文件（文本文件），这两样照旧是带短横线的整串；Web 还有打印、发邮件。
import 'package:cupertino_ui/cupertino_ui.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';

import '../../core/platform/sensitive_clipboard.dart';
import '../../core/ui/recovery_key_grid.dart';
import '../../core/ui/time_format.dart';
import '../../domain/library/library_providers.dart';
import '../../core/ui/ui_kit.dart';
import '../../domain/instances/instances_controller.dart';
import '../../domain/lock/app_lock.dart';
import '../../domain/vault/recovery_file.dart';
import '../../domain/vault/vault_setup.dart';
import '../../l10n/app_localizations.dart';
import 'vault_texts.dart';

/// 「恢复密钥单」的文字：存成的文件就是它
({String fileName, String text}) recoverySheet(
  AppLocalizations l10n,
  TimeFormat time,
  String recoveryKey,
  String origin,
  DateTime at,
) {
  final lines = [
    l10n.vaultSheetTitle,
    '',
    '${l10n.vaultSheetRecoveryKey}: $recoveryKey',
    '${l10n.vaultSheetInstance}: $origin',
    '${l10n.vaultSheetGeneratedAt}: ${time.full(at.millisecondsSinceEpoch)}',
    '',
    for (final note in [l10n.vaultSheetNote1, l10n.vaultSheetNote2, l10n.vaultSheetNote3, l10n.vaultSheetNote4])
      '- $note',
    '',
  ];
  String two(int value) => value.toString().padLeft(2, '0');
  final stamp = '${at.year}${two(at.month)}${two(at.day)}';
  return (fileName: 'securenote-recovery-key-$stamp.txt', text: lines.join('\n'));
}

class RecoveryKeyPanel extends ConsumerStatefulWidget {
  const RecoveryKeyPanel({super.key, required this.recoveryKey});

  final String recoveryKey;

  @override
  ConsumerState<RecoveryKeyPanel> createState() => _RecoveryKeyPanelState();
}

class _RecoveryKeyPanelState extends ConsumerState<RecoveryKeyPanel> {
  /// 单子上的「生成日期」：恢复密钥显示出来的那一刻
  final _generatedAt = DateTime.now();

  Future<void> _copy() async {
    final l10n = AppLocalizations.of(context);
    final systemToast = await copySensitive(widget.recoveryKey);
    if (!systemToast) Toast.post(l10n.vaultRecoveryCopied);
  }

  Future<void> _save() async {
    final l10n = AppLocalizations.of(context);
    final origin = ref.read(instancesProvider).current?.origin ?? '';
    final sheet = recoverySheet(l10n, ref.read(timeFormatProvider), widget.recoveryKey, origin, _generatedAt);
    try {
      // 系统的保存界面开着时不算离开 App
      final saved = await ref
          .read(appLockProvider.notifier)
          .whileAway(() => ref.read(textFileSaverProvider)(sheet.fileName, sheet.text));
      if (saved) Toast.post(l10n.vaultRecoverySaved);
    } catch (_) {
      Toast.post(l10n.vaultRecoverySaveFailed);
    }
  }

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context);
    final groups = recoveryKeyGroups(widget.recoveryKey);
    final card = CupertinoColors.secondarySystemGroupedBackground.resolveFrom(context);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Container(
          margin: const EdgeInsets.symmetric(horizontal: formInset),
          padding: const EdgeInsets.all(16),
          decoration: BoxDecoration(color: card, borderRadius: BorderRadius.circular(10)),
          child: Semantics(
            label: l10n.vaultSheetRecoveryKey,
            value: groups.join(' '),
            child: ExcludeSemantics(
              // 3 列（放不下 2 列）、带序号（和验证码器同一套排法）
              child: RecoveryKeyGrid(
                key: const Key('recovery-key'),
                groups: groups.length,
                // 字距 1.2：5 个字后面各加一份，合起来和验证码器逐字画的一样宽（那边每个字的格子带着 Cupertino 默认的
                // 字距 -0.41，字间另空 2），两处在同样的宽度、字号下列数一样
                group: (i) => Text(
                  groups[i],
                  key: Key('recovery-key-group-$i'),
                  style: RecoveryKeyGrid.groupStyle.copyWith(letterSpacing: 1.2),
                ),
              ),
            ),
          ),
        ),
        const SizedBox(height: 12),
        Padding(
          padding: const EdgeInsets.symmetric(horizontal: formInset),
          child: Row(
            children: [
              Expanded(
                child: CupertinoButton.tinted(
                  key: const Key('recovery-copy'),
                  sizeStyle: CupertinoButtonSize.medium,
                  onPressed: _copy,
                  child: Row(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      const Icon(LucideIcons.copy, size: 18),
                      const SizedBox(width: 6),
                      Text(l10n.vaultRecoveryCopy),
                    ],
                  ),
                ),
              ),
              const SizedBox(width: 12),
              Expanded(
                child: CupertinoButton.tinted(
                  key: const Key('recovery-save'),
                  sizeStyle: CupertinoButtonSize.medium,
                  onPressed: _save,
                  child: Row(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      const Icon(LucideIcons.download, size: 18),
                      const SizedBox(width: 6),
                      Flexible(child: Text(l10n.vaultRecoverySave, overflow: TextOverflow.ellipsis)),
                    ],
                  ),
                ),
              ),
            ],
          ),
        ),
      ],
    );
  }
}

/// 抄写确认：挑出的几组，照着保存的那份输入
class RecoveryKeyConfirm extends StatelessWidget {
  const RecoveryKeyConfirm({
    super.key,
    required this.picks,
    required this.controllers,
    required this.wrong,
    this.enabled = true,
    this.onSubmitted,
  });

  final List<int> picks;
  final List<TextEditingController> controllers;
  final List<bool> wrong;
  final bool enabled;
  final VoidCallback? onSubmitted;

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context);
    final red = CupertinoColors.systemRed.resolveFrom(context);
    return FormCard(
      children: [
        for (var i = 0; i < picks.length; i++)
          Padding(
            padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 4),
            child: Row(
              children: [
                SizedBox(
                  width: 72,
                  child: Text(l10n.vaultGroupLabel(picks[i] + 1), style: wrong[i] ? TextStyle(color: red) : null),
                ),
                Expanded(
                  child: CupertinoTextField.borderless(
                    key: Key('recovery-group-${picks[i]}'),
                    controller: controllers[i],
                    enabled: enabled,
                    placeholder: l10n.vaultGroupPlaceholder,
                    placeholderStyle: plainPlaceholder(context),
                    autocorrect: false,
                    enableSuggestions: false,
                    enableIMEPersonalizedLearning: false,
                    textCapitalization: TextCapitalization.characters,
                    inputFormatters: [LengthLimitingTextInputFormatter(7)],
                    style: const TextStyle(fontFamily: 'monospace', letterSpacing: 1.5),
                    padding: const EdgeInsets.symmetric(vertical: 10),
                    textInputAction: i == picks.length - 1 ? TextInputAction.done : TextInputAction.next,
                    onSubmitted: i == picks.length - 1 ? (_) => onSubmitted?.call() : null,
                  ),
                ),
              ],
            ),
          ),
        if (wrong.any((item) => item))
          Padding(
            padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 10),
            child: Text(
              l10n.vaultGroupWrong,
              key: const Key('recovery-group-wrong'),
              style: TextStyle(color: red),
            ),
          ),
      ],
    );
  }
}
