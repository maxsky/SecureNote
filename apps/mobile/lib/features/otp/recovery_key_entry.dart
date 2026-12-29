// 输入一个完整的恢复密钥（M13 阶段 8：在新手机上找回、导入自己的加密备份）：App 自带的键盘，按下的字符直接进 OTPWard 的
// 输入缓冲区，不经过系统输入法、不变成 Dart 的字符串。上面按 11 组回显，排法和显示新的恢复密钥一样（3 列或 2 列、
// 带序号，core/ui/recovery_key_grid.dart），正在输的那一组衬底；字形编号在原生内存里，离开就清零，没输到的画成点。
// 输满 55 个之后再交给 OTPWard 解析（docs/06-crypto-spec.md 第 4.1、9.10 节的放宽规则）。
import 'package:cupertino_ui/cupertino_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/ui/recovery_key_grid.dart';
import '../../domain/otp/otp_ward.dart';
import '../../l10n/app_localizations.dart';
import '../vault/vault_texts.dart';
import 'glyphs.dart';
import 'recovery_keyboard.dart';

/// 输入框和键盘之间的控制：清空（输错了重来）
class RecoveryKeyEntryController extends ChangeNotifier {
  int _typed = 0;

  /// 输了几个字符
  int get typed => _typed;

  bool get complete => _typed == RecoveryGlyphs.length;

  VoidCallback? _clear;

  /// 清空输入（OTPWard 的输入缓冲区和回显）
  void clear() => _clear?.call();

  void _set(int typed) {
    _typed = typed;
    notifyListeners();
  }
}

/// 回显（上面）和键盘（下面）分开放：页面把回显放在可以滚动的内容里，键盘贴着底部
class RecoveryKeyEntry extends ConsumerStatefulWidget {
  const RecoveryKeyEntry({super.key, required this.controller, required this.builder, this.enabled = true});

  final RecoveryKeyEntryController controller;

  /// 用回显和键盘拼出页面
  final Widget Function(BuildContext context, Widget echo, Widget keyboard) builder;
  final bool enabled;

  @override
  ConsumerState<RecoveryKeyEntry> createState() => _RecoveryKeyEntryState();
}

class _RecoveryKeyEntryState extends ConsumerState<RecoveryKeyEntry> {
  final _echoChanged = ValueNotifier(0);
  int _typed = 0;

  // dispose 里还要用
  late final OtpWardPort _ward = ref.read(otpWardProvider);

  @override
  void initState() {
    super.initState();
    try {
      _ward.prepare();
      _ward.inputClear();
    } on OtpWardException {
      // 锁定内存打不开：交给 OTPWard 时再报
    }
    widget.controller._clear = _clearAll;
  }

  @override
  void dispose() {
    widget.controller._clear = null;
    _echoChanged.dispose();
    try {
      _ward.inputClear();
    } catch (_) {}
    super.dispose();
  }

  void _changed() {
    _echoChanged.value++;
    widget.controller._set(_typed);
    setState(() {});
  }

  void _clearAll() {
    _ward.inputClear();
    _typed = 0;
    _changed();
  }

  void _key(int index) {
    if (_typed >= RecoveryGlyphs.length) return;
    _ward.inputPush(RecoveryGlyphs.alphabet.codeUnitAt(index));
    _typed++;
    _changed();
  }

  void _backspace() {
    if (_typed == 0) return;
    _ward.inputPop();
    _typed--;
    _changed();
  }

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context);
    final at = GlyphIndex.recovery.typed(_ward, _typed);
    final echo = Container(
      margin: const EdgeInsets.symmetric(horizontal: formInset),
      padding: const EdgeInsets.all(16),
      decoration: BoxDecoration(
        color: CupertinoColors.secondarySystemGroupedBackground.resolveFrom(context),
        borderRadius: BorderRadius.circular(10),
      ),
      child: Semantics(
        label: l10n.otpRecoverTyped(_typed),
        child: ExcludeSemantics(
          child: RecoveryKeyGrid(
            key: const Key('otp-recovery-entry'),
            groups: RecoveryGlyphs.groups,
            current: _typed < RecoveryGlyphs.length ? _typed ~/ RecoveryGlyphs.groupLength : null,
            group: (group) => GlyphRun(
              at: at,
              from: group * RecoveryGlyphs.groupLength,
              count: RecoveryGlyphs.groupLength,
              style: RecoveryKeyGrid.groupStyle,
              repaint: _echoChanged,
            ),
          ),
        ),
      ),
    );
    final keyboard = RecoveryKeyboard(
      onKey: _key,
      onBackspace: _backspace,
      backspaceLabel: l10n.otpKeyBackspace,
      enabled: widget.enabled,
    );
    return widget.builder(context, echo, keyboard);
  }
}
