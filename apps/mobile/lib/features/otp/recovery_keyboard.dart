// App 自带的键盘（docs/20-otp-authenticator-plan.md 第 4.2 节）：输恢复密钥、手动输入种子用，按下的字符直接进 OTPWard 的
// 输入缓冲区，不经过系统输入法、不变成 Dart 的字符串。
// 排列和手机键盘一样（数字一行，下面三行 QWERTY），位置不变；字母表里没有的键照样占着位置，灰着、按不了：恢复密钥
// （Crockford Base32）是 I、L、O、U，种子（RFC 4648 Base32）是 0、1、8、9。键上的字是常量；按了哪些只在 OTPWard 和
// 回显用的原生内存里。
import 'package:cupertino_ui/cupertino_ui.dart';
import 'package:flutter/services.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';

import '../../domain/otp/otp_ward.dart' show RecoveryGlyphs;

class RecoveryKeyboard extends StatelessWidget {
  const RecoveryKeyboard({
    super.key,
    required this.onKey,
    required this.onBackspace,
    required this.backspaceLabel,
    this.enabled = true,
    this.alphabet = RecoveryGlyphs.alphabet,
  });

  /// 键上的字在这个字母表里的位置就是 [onKey] 的参数；不在里面的键按不了
  final String alphabet;

  /// 按下字母表里第 index 个字符
  final void Function(int index) onKey;
  final VoidCallback onBackspace;
  final String backspaceLabel;
  final bool enabled;

  static const _rows = ['1234567890', 'QWERTYUIOP', 'ASDFGHJKL', 'ZXCVBNM'];

  @override
  Widget build(BuildContext context) {
    final background = CupertinoColors.secondarySystemGroupedBackground.resolveFrom(context);
    final label = CupertinoColors.label.resolveFrom(context);
    final unused = CupertinoColors.quaternaryLabel.resolveFrom(context);
    // 一行按 20 份分：一个键占 2 份（10 个键排满一行），第三行两边各空 1 份；最后一行也是两边各空 1 份、和第三行对齐，
    // 退格占 4 份（两个键宽），右边和 L 对齐
    Widget key({required Widget child, required Key key, VoidCallback? onPressed, String? semantics, int flex = 2}) =>
        Expanded(
          flex: flex,
          child: Padding(
            padding: const EdgeInsets.symmetric(horizontal: 3, vertical: 4),
            child: Semantics(
              button: true,
              label: semantics,
              child: CupertinoButton(
                key: key,
                padding: EdgeInsets.zero,
                minimumSize: const Size(0, 46),
                color: onPressed == null ? null : background,
                disabledColor: const Color(0x00000000),
                borderRadius: BorderRadius.circular(6),
                onPressed: enabled && onPressed != null
                    ? () {
                        HapticFeedback.selectionClick();
                        onPressed();
                      }
                    : null,
                child: child,
              ),
            ),
          ),
        );
    Widget letter(String char) {
      final index = alphabet.indexOf(char);
      return key(
        key: Key('otp-key-$char'),
        onPressed: index < 0 ? null : () => onKey(index),
        child: Text(
          char,
          style: TextStyle(fontFamily: 'monospace', fontSize: 21, color: index < 0 ? unused : label),
        ),
      );
    }

    return Padding(
      key: const Key('otp-keyboard'),
      padding: const EdgeInsets.symmetric(horizontal: 4),
      child: Column(
        children: [
          for (final row in _rows.take(2)) Row(children: [for (final char in row.split('')) letter(char)]),
          Row(children: [const Spacer(), for (final char in _rows[2].split('')) letter(char), const Spacer()]),
          Row(
            children: [
              const Spacer(),
              for (final char in _rows[3].split('')) letter(char),
              key(
                key: const Key('otp-key-backspace'),
                flex: 4,
                onPressed: onBackspace,
                semantics: backspaceLabel,
                child: Icon(LucideIcons.delete, color: label, size: 22),
              ),
              const Spacer(),
            ],
          ),
        ],
      ),
    );
  }
}
