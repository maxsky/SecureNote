// 验证码器的分组（M13 阶段 7）：新建、改名用的对话框，选分组的面板。分组的名字也是加密的，选的时候才解开。
// 改名、删除、排序在分组管理页（otp_groups_page.dart）。
import 'package:cupertino_ui/cupertino_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/ui/app_dialog.dart';
import '../../core/ui/ui_kit.dart';
import '../../domain/otp/otp_items.dart';
import '../../domain/otp/otp_session.dart';
import '../../domain/otp/otp_ward.dart';
import '../../l10n/app_localizations.dart';

/// 分组的名字（解开那一条）
String otpGroupName(WidgetRef ref, OtpEntry group) {
  final otpId = ref.read(otpSessionProvider).otpId;
  if (otpId == null) return '';
  try {
    return ref.read(otpWardProvider).details(otpId, group.id, group.version, group.envelope).groupName;
  } on OtpWardException {
    return '';
  }
}

/// 问一个名字，新建分组。返回新分组的 id；取消时为 null
Future<String?> createOtpGroup(BuildContext context, WidgetRef ref) async {
  final l10n = AppLocalizations.of(context);
  final name = await showCupertinoDialog<String>(
    context: context,
    builder: (_) => OtpGroupNameDialog(title: l10n.otpNewGroup, action: l10n.otpCreate),
  );
  if (name == null || name.trim().isEmpty) return null;
  try {
    final id = await ref.read(otpEditorProvider).addGroup(name.trim());
    Toast.post(l10n.otpGroupCreated);
    return id;
  } catch (_) {
    Toast.post(l10n.otpErrorGeneric);
    return null;
  }
}

/// 问分组的名字：新建时 [initial] 为空，改名时是原来的名字。返回填的名字；取消时为 null
class OtpGroupNameDialog extends StatefulWidget {
  const OtpGroupNameDialog({super.key, required this.title, required this.action, this.initial = ''});

  final String title;

  /// 确定按钮上的字：新建、保存
  final String action;
  final String initial;

  @override
  State<OtpGroupNameDialog> createState() => _OtpGroupNameDialogState();
}

class _OtpGroupNameDialogState extends State<OtpGroupNameDialog> {
  late final _name = TextEditingController(text: widget.initial);

  @override
  void initState() {
    super.initState();
    // 有没有名字决定「新建」能不能点
    _name.addListener(() => setState(() {}));
  }

  @override
  void dispose() {
    _name.dispose();
    super.dispose();
  }

  void _submit() {
    if (_name.text.trim().isEmpty) return;
    Navigator.of(context).pop(_name.text);
  }

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context);
    return AppDialog(
      key: const Key('otp-group-dialog'),
      title: Text(widget.title),
      content: Padding(
        padding: const EdgeInsets.only(top: 12),
        child: CupertinoTextField(
          key: const Key('otp-group-name'),
          controller: _name,
          placeholder: l10n.otpGroupName,
          autofocus: true,
          maxLength: 60,
          enableIMEPersonalizedLearning: false,
          onSubmitted: (_) => _submit(),
        ),
      ),
      actions: [
        AppDialogAction(onPressed: () => Navigator.of(context).pop(), child: Text(l10n.cancel)),
        AppDialogAction(
          key: const Key('otp-group-create'),
          isDefaultAction: true,
          onPressed: _name.text.trim().isEmpty ? null : _submit,
          child: Text(widget.action),
        ),
      ],
    );
  }
}

/// 选一个分组。返回 (id,)，(null,) 是「不分组」；取消时为 null
Future<(String?,)?> pickOtpGroup(BuildContext context, WidgetRef ref, {required String current}) async {
  final l10n = AppLocalizations.of(context);
  final groups = ref.read(otpListingProvider).groups;
  final choice = await showCupertinoModalPopup<(String?,)>(
    context: context,
    builder: (sheet) => CupertinoActionSheet(
      title: Text(l10n.otpPickGroup),
      actions: [
        CupertinoActionSheetAction(
          key: const Key('otp-group-none'),
          isDefaultAction: current.isEmpty,
          onPressed: () => Navigator.pop(sheet, (null,)),
          child: Text(l10n.otpNoGroup),
        ),
        for (final group in groups)
          CupertinoActionSheetAction(
            key: Key('otp-group-${group.id}'),
            isDefaultAction: current == group.id,
            onPressed: () => Navigator.pop(sheet, (group.id,)),
            child: Text(otpGroupName(ref, group)),
          ),
        CupertinoActionSheetAction(
          key: const Key('otp-group-new'),
          onPressed: () => Navigator.pop(sheet, ('',)),
          child: Text(l10n.otpNewGroupEllipsis),
        ),
      ],
      cancelButton: CupertinoActionSheetAction(onPressed: () => Navigator.pop(sheet), child: Text(l10n.cancel)),
    ),
  );
  // 「新建分组…」：先建，再选它
  if (choice case ('',)) {
    if (!context.mounted) return null;
    final id = await createOtpGroup(context, ref);
    return id == null ? null : (id,);
  }
  return choice;
}
