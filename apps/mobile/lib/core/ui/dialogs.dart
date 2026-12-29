// 几种对话框，全 App 共用：确认、动作面板（对应移动 Web 的 van-action-sheet，菜单项和 Web 同一份）、输入名称。
// 动作面板是 Cupertino 现成的；提示框用 app_dialog.dart 的 AppDialog（照 Cupertino 的画，宽一些）。这里只是把重复的
// 样板收在一处。
import 'package:cupertino_ui/cupertino_ui.dart';

import '../../l10n/app_localizations.dart';
import 'app_dialog.dart';

/// 问一句「确定吗」。[destructive] 时确认的按钮是红的
Future<bool> showConfirm(
  BuildContext context, {
  required String title,
  String? message,
  required String confirmText,
  String? cancelText,
  bool destructive = false,
  Key? confirmKey,
}) async {
  final l10n = AppLocalizations.of(context);
  final result = await showCupertinoDialog<bool>(
    context: context,
    builder: (context) => AppDialog(
      title: Text(title),
      content: message == null ? null : Text(message),
      actions: [
        AppDialogAction(onPressed: () => Navigator.of(context).pop(false), child: Text(cancelText ?? l10n.cancel)),
        AppDialogAction(
          key: confirmKey,
          isDestructiveAction: destructive,
          isDefaultAction: !destructive,
          onPressed: () => Navigator.of(context).pop(true),
          child: Text(confirmText),
        ),
      ],
    ),
  );
  return result ?? false;
}

/// 只有「好」的提示
Future<void> showNotice(BuildContext context, String message) {
  final l10n = AppLocalizations.of(context);
  return showCupertinoDialog<void>(
    context: context,
    builder: (context) => AppDialog(
      content: Text(message),
      actions: [
        AppDialogAction(isDefaultAction: true, onPressed: () => Navigator.of(context).pop(), child: Text(l10n.ok)),
      ],
    ),
  );
}

/// 动作面板里的一项
class SheetAction {
  const SheetAction(this.label, this.icon, this.onTap, {this.destructive = false, this.selected = false, this.key});

  final String label;
  final IconData icon;
  final VoidCallback onTap;
  final bool destructive;

  /// 当前选中的那一项（几选一时）：加粗，读屏念「已选中」
  final bool selected;
  final Key? key;
}

/// 从底部弹出的动作面板。点了一项先关掉面板，再执行
Future<void> showActionSheet(BuildContext context, {String? title, required List<SheetAction> actions}) async {
  final l10n = AppLocalizations.of(context);
  final chosen = await showCupertinoModalPopup<SheetAction>(
    context: context,
    builder: (context) {
      final primary = CupertinoTheme.of(context).primaryColor;
      final red = CupertinoColors.systemRed.resolveFrom(context);
      return CupertinoActionSheet(
        title: title == null || title.isEmpty ? null : Text(title, maxLines: 2, overflow: TextOverflow.ellipsis),
        actions: [
          for (final action in actions)
            CupertinoActionSheetAction(
              key: action.key,
              isDestructiveAction: action.destructive,
              isDefaultAction: action.selected,
              onPressed: () => Navigator.of(context).pop(action),
              child: Semantics(
                selected: action.selected,
                child: Row(
                  mainAxisAlignment: MainAxisAlignment.center,
                  children: [
                    Icon(action.icon, size: 20, color: action.destructive ? red : primary),
                    const SizedBox(width: 8),
                    Flexible(child: Text(action.label)),
                  ],
                ),
              ),
            ),
        ],
        cancelButton: CupertinoActionSheetAction(
          isDefaultAction: true,
          onPressed: () => Navigator.of(context).pop(),
          child: Text(l10n.cancel),
        ),
      );
    },
  );
  chosen?.onTap();
}

/// 输入一个名称（新建、重命名文件夹）。[validate] 返回错误的说法，null 表示可以；取消时返回 null。
/// [private]：私密笔记本里用的，关掉输入法的个性化学习（docs/15 第 6.3 节）
Future<String?> showNameDialog(
  BuildContext context, {
  required String title,
  String initial = '',
  required String placeholder,
  required String confirmText,
  required String? Function(String value) validate,
  TextInputType? keyboardType,
  bool private = false,
}) => showCupertinoDialog<String>(
  context: context,
  builder: (context) => _NameDialog(
    title: title,
    initial: initial,
    placeholder: placeholder,
    confirmText: confirmText,
    validate: validate,
    keyboardType: keyboardType,
    private: private,
  ),
);

class _NameDialog extends StatefulWidget {
  const _NameDialog({
    required this.title,
    required this.initial,
    required this.placeholder,
    required this.confirmText,
    required this.validate,
    this.keyboardType,
    this.private = false,
  });

  final String title;
  final String initial;
  final String placeholder;
  final String confirmText;
  final String? Function(String value) validate;
  final TextInputType? keyboardType;
  final bool private;

  @override
  State<_NameDialog> createState() => _NameDialogState();
}

class _NameDialogState extends State<_NameDialog> {
  late final _controller = TextEditingController(text: widget.initial)
    ..selection = TextSelection(baseOffset: 0, extentOffset: widget.initial.length);
  String? _error;

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  void _submit() {
    final error = widget.validate(_controller.text);
    if (error != null) {
      setState(() => _error = error);
      return;
    }
    Navigator.of(context).pop(_controller.text.trim());
  }

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context);
    return AppDialog(
      title: Text(widget.title),
      content: Padding(
        padding: const EdgeInsets.only(top: 12),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            CupertinoTextField(
              key: const Key('name-dialog-field'),
              controller: _controller,
              placeholder: widget.placeholder,
              autofocus: true,
              keyboardType: widget.keyboardType,
              autocorrect: widget.keyboardType != TextInputType.url,
              enableIMEPersonalizedLearning: !widget.private,
              textInputAction: TextInputAction.done,
              onSubmitted: (_) => _submit(),
              onChanged: (_) {
                if (_error != null) setState(() => _error = null);
              },
            ),
            if (_error case final error?)
              Padding(
                padding: const EdgeInsets.only(top: 6),
                child: Semantics(
                  liveRegion: true,
                  child: Text(
                    error,
                    key: const Key('name-dialog-error'),
                    style: TextStyle(fontSize: 13, color: CupertinoColors.systemRed.resolveFrom(context)),
                  ),
                ),
              ),
          ],
        ),
      ),
      actions: [
        AppDialogAction(onPressed: () => Navigator.of(context).pop(), child: Text(l10n.cancel)),
        AppDialogAction(
          key: const Key('name-dialog-confirm'),
          isDefaultAction: true,
          onPressed: _submit,
          child: Text(widget.confirmText),
        ),
      ],
    );
  }
}
