// 「最近删除」保留几天（M13 阶段 7 第 5 步，2026-12-14 定的）：默认 90 天，30 到 3650 天，所有手机共用，
// 存在验证码器自己的设置记录里（docs/06-crypto-spec.md 第 9.5、9.6 节）。
// 调长直接改。调短（维护者定的，避免误操作）：先说明后果（「最近删除」里已经超过新天数的有几条会马上彻底删除），确认一次，
// 再用系统的验证框验证一次身份（指纹或锁屏密码），都通过才改；改完满了天数的由 OtpExpiry 彻底删除。
import 'package:cupertino_ui/cupertino_ui.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import 'package:sn_store/sn_store.dart' show OtpRetention;

import '../../core/ui/app_dialog.dart';
import '../../core/ui/ui_kit.dart';
import '../../domain/otp/otp_items.dart';
import '../../l10n/app_localizations.dart';
import 'otp_verify.dart';

/// 问保留几天、按规矩改。没改（取消、没通过验证）时返回 false
Future<bool> editOtpRetention(BuildContext context, WidgetRef ref) async {
  final l10n = AppLocalizations.of(context);
  final current = ref.read(otpListingProvider).retentionDays;
  final days = await showCupertinoDialog<int>(
    context: context,
    builder: (_) => _RetentionDialog(current: current),
  );
  if (days == null || days == current || !context.mounted) return false;
  if (days < current) {
    final count = ref.read(otpListingProvider).expired(ref.read(otpEditorProvider).expiryNow, days: days).length;
    if (!await _confirmShorten(context, days, count) || !context.mounted) return false;
    if (!await verifyOtpOwner(ref, l10n, title: l10n.otpRetentionAuthTitle, reason: l10n.otpRetentionAuthReason)) {
      return false;
    }
  }
  try {
    await ref.read(otpEditorProvider).setRetention(days);
    Toast.post(l10n.otpRetentionSaved(days));
    return true;
  } catch (_) {
    Toast.post(l10n.otpErrorGeneric);
    return false;
  }
}

/// 调短之前确认：说清楚会马上彻底删除几条、以后只留几天
Future<bool> _confirmShorten(BuildContext context, int days, int count) async {
  final l10n = AppLocalizations.of(context);
  final ok = await showCupertinoDialog<bool>(
    context: context,
    builder: (dialog) => AppDialog(
      key: const Key('otp-retention-shorten'),
      title: Text(l10n.otpRetentionShortenTitle(days)),
      content: Text(count > 0 ? l10n.otpRetentionShortenPurge(days, count) : l10n.otpRetentionShortenMessage(days)),
      actions: [
        AppDialogAction(onPressed: () => Navigator.pop(dialog, false), child: Text(l10n.cancel)),
        AppDialogAction(
          key: const Key('otp-retention-shorten-confirm'),
          isDestructiveAction: true,
          onPressed: () => Navigator.pop(dialog, true),
          child: Text(l10n.otpRetentionShortenConfirm),
        ),
      ],
    ),
  );
  return ok == true;
}

class _RetentionDialog extends StatefulWidget {
  const _RetentionDialog({required this.current});

  final int current;

  @override
  State<_RetentionDialog> createState() => _RetentionDialogState();
}

class _RetentionDialogState extends State<_RetentionDialog> {
  late final _days = TextEditingController(text: '${widget.current}');

  @override
  void initState() {
    super.initState();
    _days.addListener(() => setState(() {}));
  }

  @override
  void dispose() {
    _days.dispose();
    super.dispose();
  }

  int? get _value {
    final days = int.tryParse(_days.text.trim());
    if (days == null || days < OtpRetention.minDays || days > OtpRetention.maxDays) return null;
    return days;
  }

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context);
    final value = _value;
    final invalid = _days.text.trim().isNotEmpty && value == null;
    return AppDialog(
      key: const Key('otp-retention-dialog'),
      title: Text(l10n.otpRetentionTitle),
      content: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          const SizedBox(height: 4),
          Text(l10n.otpRetentionHint),
          const SizedBox(height: 12),
          CupertinoTextField(
            key: const Key('otp-retention-days'),
            controller: _days,
            placeholder: l10n.otpRetentionPlaceholder,
            autofocus: true,
            keyboardType: TextInputType.number,
            inputFormatters: [FilteringTextInputFormatter.digitsOnly, LengthLimitingTextInputFormatter(4)],
            textAlign: TextAlign.center,
            suffix: Padding(padding: const EdgeInsets.only(right: 10), child: Text(l10n.otpDaysUnit)),
            onSubmitted: (_) {
              if (value != null) Navigator.pop(context, value);
            },
          ),
          if (invalid) ...[
            const SizedBox(height: 8),
            Text(
              l10n.otpRetentionInvalid,
              style: TextStyle(fontSize: 13, color: CupertinoColors.systemRed.resolveFrom(context)),
            ),
          ],
        ],
      ),
      actions: [
        AppDialogAction(onPressed: () => Navigator.pop(context), child: Text(l10n.cancel)),
        AppDialogAction(
          key: const Key('otp-retention-save'),
          isDefaultAction: true,
          onPressed: value == null ? null : () => Navigator.pop(context, value),
          child: Text(l10n.otpSave),
        ),
      ],
    );
  }
}
