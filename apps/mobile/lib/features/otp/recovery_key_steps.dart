// 新的恢复密钥的两步（启用、换恢复密钥共用，docs/20-otp-authenticator-plan.md 第 4.2、4.4 节）：
//   1. 逐个画出恢复密钥；可以存成文件（OTPWard 直接写）、复制（敏感，30 秒后清空）
//   2. 用 App 自带的键盘输入其中 3 组核对（按下的字符直接进 OTPWard，不经过系统输入法）
// 恢复密钥在 OTPWard 里，这里只有字形编号（原生内存，离开就清零）。
import 'dart:async';
import 'dart:math';

import 'package:cupertino_ui/cupertino_ui.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';

import '../../core/platform/otp_platform.dart';
import '../../core/ui/ui_kit.dart';
import '../../domain/instances/instances_controller.dart';
import '../../domain/library/library_providers.dart';
import '../../domain/otp/otp_session.dart';
import '../../domain/otp/otp_ward.dart';
import '../../l10n/app_localizations.dart';
import '../vault/vault_texts.dart';
import 'glyphs.dart';
import 'recovery_keyboard.dart';

/// 要核对的组数
const recoveryConfirmGroups = 3;

/// 第 1 步：显示新的恢复密钥，存成文件、复制
class RecoveryKeyShow extends ConsumerWidget {
  const RecoveryKeyShow({
    super.key,
    required this.glyphs,
    required this.title,
    required this.intro,
    required this.onNext,
    this.keyPrefix = 'otp-enable',
  });

  final RecoveryGlyphs glyphs;
  final String title;
  final String intro;
  final VoidCallback onNext;

  /// 测试找这一步用的键的前缀（`<prefix>-show`、`<prefix>-next`）
  final String keyPrefix;

  Future<void> _copy(WidgetRef ref, AppLocalizations l10n) async {
    try {
      final systemToast = await ref.read(otpPlatformProvider).copyRecoveryKey();
      if (!systemToast) Toast.post(l10n.otpRecoveryCopied);
    } on OtpKeyException {
      Toast.post(l10n.otpErrorGeneric);
    }
  }

  Future<void> _save(WidgetRef ref, AppLocalizations l10n) async {
    final origin = ref.read(instancesProvider).current?.origin ?? '';
    final now = DateTime.now();
    String two(int value) => value.toString().padLeft(2, '0');
    final name = 'securenote-authenticator-recovery-key-${now.year}${two(now.month)}${two(now.day)}.txt';
    try {
      // 系统的保存界面开着时不算离开 App
      final fd = await ref
          .read(otpSessionProvider.notifier)
          .whileAway(() => ref.read(otpPlatformProvider).createDocument(name));
      if (fd == null) return;
      final header = otpRecoveryFileHeader(
        title: l10n.otpSheetTitle,
        origin:
            '${l10n.otpSheetInstance}: $origin\n${l10n.otpSheetGeneratedAt}: ${ref.read(timeFormatProvider).full(now.millisecondsSinceEpoch)}',
        warning: l10n.otpSheetWarning,
      );
      try {
        ref.read(otpWardProvider).writeRecoveryKey(fd, header);
      } catch (_) {
        // 写了一半的文件删掉（OTPWard 已经关掉了它）
        await ref.read(otpPlatformProvider).deleteCreatedDocument().catchError((Object _) {});
        rethrow;
      }
      await ref.read(otpPlatformProvider).forgetDocuments().catchError((Object _) {});
      Toast.post(l10n.otpRecoverySaved);
    } catch (_) {
      Toast.post(l10n.otpRecoverySaveFailed);
    }
  }

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l10n = AppLocalizations.of(context);
    Widget action(String key, IconData icon, String label, VoidCallback onPressed) => Expanded(
      child: CupertinoButton.tinted(
        key: Key(key),
        sizeStyle: CupertinoButtonSize.medium,
        onPressed: onPressed,
        child: Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            Icon(icon, size: 18),
            const SizedBox(width: 6),
            Flexible(child: Text(label, overflow: TextOverflow.ellipsis)),
          ],
        ),
      ),
    );
    return ListView(
      key: Key('$keyPrefix-show'),
      children: [
        FormGap.top,
        FormTitle(title),
        FormGap.tight,
        FormNote(intro),
        FormGap.block,
        Container(
          margin: const EdgeInsets.symmetric(horizontal: formInset),
          padding: const EdgeInsets.all(16),
          decoration: BoxDecoration(
            color: CupertinoColors.secondarySystemGroupedBackground.resolveFrom(context),
            borderRadius: BorderRadius.circular(10),
          ),
          child: RecoveryKeyGlyphs(glyphs: glyphs, label: l10n.otpRecoveryKeyLabel),
        ),
        const SizedBox(height: 12),
        Padding(
          padding: const EdgeInsets.symmetric(horizontal: formInset),
          child: Row(
            children: [
              action('otp-recovery-copy', LucideIcons.copy, l10n.otpRecoveryCopy, () => _copy(ref, l10n)),
              const SizedBox(width: 12),
              action('otp-recovery-save', LucideIcons.download, l10n.otpRecoverySave, () => _save(ref, l10n)),
            ],
          ),
        ),
        FormGap.block,
        FormAlert(l10n.otpKeyWarning, color: CupertinoColors.systemOrange),
        FormGap.button,
        PrimaryButton(key: Key('$keyPrefix-next'), label: l10n.otpKeyNext, padding: EdgeInsets.zero, onPressed: onNext),
      ],
    );
  }
}

/// 第 2 步：用 App 自带的键盘输入其中 3 组核对。都对了调 [onConfirmed]
class RecoveryKeyConfirm extends ConsumerStatefulWidget {
  const RecoveryKeyConfirm({super.key, required this.onConfirmed, required this.onBack, this.keyPrefix = 'otp-enable'});

  final VoidCallback onConfirmed;

  /// 回去再看一眼恢复密钥
  final VoidCallback onBack;

  /// 测试找这一步用的键的前缀（`<prefix>-confirm`）
  final String keyPrefix;

  @override
  ConsumerState<RecoveryKeyConfirm> createState() => _RecoveryKeyConfirmState();
}

class _RecoveryKeyConfirmState extends ConsumerState<RecoveryKeyConfirm> {
  /// 要核对的几组（0 到 10），按顺序
  late final List<int> _picks = () {
    final groups = List.generate(RecoveryGlyphs.groups, (i) => i)..shuffle(Random.secure());
    return groups.take(recoveryConfirmGroups).toList()..sort();
  }();
  int _current = 0;

  /// 这一组输了几个；回显画的时候从 OTPWard 的输入缓冲区逐个取
  int _typed = 0;
  final _echoChanged = ValueNotifier(0);
  bool _wrong = false;

  // dispose 里还要用
  late final OtpWardPort _ward = ref.read(otpWardProvider);

  @override
  void initState() {
    super.initState();
    _ward;
  }

  @override
  void dispose() {
    _echoChanged.dispose();
    try {
      _ward.inputClear();
    } catch (_) {}
    super.dispose();
  }

  void _key(int index) {
    if (_typed >= RecoveryGlyphs.groupLength) return;
    if (_typed == 0) {
      _ward.inputClear();
      if (_wrong) setState(() => _wrong = false);
    }
    _ward.inputPush(RecoveryGlyphs.alphabet.codeUnitAt(index));
    _typed++;
    _echoChanged.value++;
    if (_typed == RecoveryGlyphs.groupLength) _check();
    setState(() {});
  }

  void _backspace() {
    if (_typed == 0) return;
    _ward.inputPop();
    _typed--;
    _echoChanged.value++;
    setState(() {});
  }

  void _clearEcho() {
    _ward.inputClear();
    _typed = 0;
    _echoChanged.value++;
  }

  void _check() {
    final matches = _ward.recoveryGroupMatches(_picks[_current]);
    _clearEcho();
    if (!matches) {
      HapticFeedback.heavyImpact();
      setState(() => _wrong = true);
      return;
    }
    if (_current + 1 < _picks.length) {
      setState(() {
        _current++;
        _wrong = false;
      });
      return;
    }
    setState(() => _wrong = false);
    widget.onConfirmed();
  }

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context);
    final red = CupertinoColors.systemRed.resolveFrom(context);
    final at = GlyphIndex.recovery.typed(_ward, _typed);
    return Column(
      key: Key('${widget.keyPrefix}-confirm'),
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Expanded(
          child: ListView(
            children: [
              FormGap.top,
              FormTitle(l10n.otpConfirmTitle),
              FormGap.tight,
              FormNote(l10n.otpConfirmIntro(recoveryConfirmGroups)),
              FormGap.block,
              FormCard(
                children: [
                  Padding(
                    padding: const EdgeInsets.fromLTRB(16, 14, 16, 14),
                    child: Row(
                      children: [
                        Text(
                          l10n.otpConfirmGroup(_picks[_current] + 1),
                          key: Key('otp-confirm-group-${_picks[_current]}'),
                          style: _wrong ? TextStyle(color: red) : null,
                        ),
                        const Spacer(),
                        Semantics(
                          label: l10n.otpConfirmTyped(_typed, RecoveryGlyphs.groupLength),
                          child: ExcludeSemantics(
                            child: GlyphRun(
                              at: at,
                              from: 0,
                              count: RecoveryGlyphs.groupLength,
                              spacing: 6,
                              repaint: _echoChanged,
                              style: const TextStyle(fontSize: 22, letterSpacing: 0),
                            ),
                          ),
                        ),
                      ],
                    ),
                  ),
                ],
              ),
              FormGap.tight,
              Padding(
                padding: const EdgeInsets.symmetric(horizontal: formTextInset),
                child: Text(
                  _wrong ? l10n.otpConfirmWrong : l10n.otpConfirmProgress(_current + 1, _picks.length),
                  key: Key(_wrong ? 'otp-confirm-wrong' : 'otp-confirm-progress'),
                  style: TextStyle(
                    fontSize: 13,
                    color: _wrong ? red : CupertinoColors.secondaryLabel.resolveFrom(context),
                  ),
                ),
              ),
              FormGap.tight,
              FormLink(
                key: const Key('otp-confirm-back'),
                label: l10n.otpConfirmBack,
                onPressed: () {
                  _clearEcho();
                  widget.onBack();
                },
              ),
            ],
          ),
        ),
        RecoveryKeyboard(onKey: _key, onBackspace: _backspace, backspaceLabel: l10n.otpKeyBackspace),
        const SizedBox(height: 8),
      ],
    );
  }
}
