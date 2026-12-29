// 验证码器的同步通知（M13 阶段 7 第 5 步，docs/06-crypto-spec.md 第 9.6 节）：同步引擎在后台记下的（sn_store 的
// OtpNoticeKind），解锁后在列表上面一条一条说明，「知道了」就不再显示。服务端彻底删除了这台手机上还不该删的那条时，
// 可以「重新上传」：同一份记录换一个 id 推上去（服务端留着旧 id 的墓碑）。
import 'package:cupertino_ui/cupertino_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:sn_store/sn_store.dart';

import '../../core/ui/ui_kit.dart';
import '../../domain/otp/otp_items.dart';
import '../../l10n/app_localizations.dart';
import 'otp_list.dart' show otpTitle;

class OtpNoticeBanners extends ConsumerWidget {
  const OtpNoticeBanners({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final notices = ref.watch(otpNoticesProvider).value ?? const <SyncNoticeRow>[];
    if (notices.isEmpty) return const SizedBox.shrink();
    return Column(
      key: const Key('otp-notices'),
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [for (final notice in notices) _NoticeBanner(key: ValueKey('otp-notice-${notice.id}'), notice: notice)],
    );
  }
}

class _NoticeBanner extends ConsumerWidget {
  const _NoticeBanner({super.key, required this.notice});

  final SyncNoticeRow notice;

  String _reason(AppLocalizations l10n) => switch (notice.code) {
    'too_many_items' => l10n.otpRejectTooMany,
    'database_full' => l10n.otpRejectDatabaseFull,
    'bad_version' => l10n.otpRejectBadVersion,
    _ => l10n.otpRejectOther,
  };

  Future<void> _reupload(WidgetRef ref, AppLocalizations l10n, String id) async {
    try {
      await ref.read(otpEditorProvider).reupload(id);
      Toast.post(l10n.otpReuploaded);
    } catch (_) {
      Toast.post(l10n.otpErrorGeneric);
    }
  }

  Future<void> _dismiss(WidgetRef ref, AppLocalizations l10n) async {
    try {
      await ref.read(otpEditorProvider).dismissNotice(notice.id);
    } catch (_) {
      Toast.post(l10n.otpErrorGeneric);
    }
  }

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l10n = AppLocalizations.of(context);
    final id = notice.entityId ?? '';
    final entry = ref.watch(otpListingProvider.select((l) => l.byId[id]));
    final details = entry == null ? null : ref.watch(otpDetailsProvider(id));
    final title = details == null
        ? l10n.otpNoticeUnknownItem
        : entry!.isGroup
        ? details.groupName
        : otpTitle(l10n, details);
    final text = switch (notice.kind) {
      OtpNoticeKind.keptAfterDelete => l10n.otpNoticeKeptAfterDelete(title),
      OtpNoticeKind.rollback => l10n.otpNoticeRollback(title),
      OtpNoticeKind.swapped => l10n.otpNoticeSwapped(title),
      OtpNoticeKind.invalid => l10n.otpNoticeInvalid,
      OtpNoticeKind.serverDeleted => l10n.otpNoticeServerDeleted(title),
      OtpNoticeKind.rejected => l10n.otpNoticeRejected(title, _reason(l10n)),
      OtpNoticeKind.mergeFailed when notice.code == OtpMergeException.staleKey => l10n.otpNoticeStaleKey(title),
      OtpNoticeKind.mergeFailed => l10n.otpNoticeMergeFailed(title),
      _ => l10n.otpNoticeInvalid,
    };
    final info = notice.kind == OtpNoticeKind.keptAfterDelete;
    final canReupload = notice.kind == OtpNoticeKind.serverDeleted && entry != null;
    Widget button(String label, Key key, VoidCallback onPressed) => CupertinoButton(
      key: key,
      padding: const EdgeInsets.symmetric(horizontal: 6),
      minimumSize: const Size(0, 28),
      onPressed: onPressed,
      child: Text(label, style: const TextStyle(fontSize: 14)),
    );
    return Padding(
      padding: const EdgeInsets.only(bottom: 1),
      child: NoticeBar(
        text,
        icon: info ? LucideIcons.info : LucideIcons.triangleAlert,
        color: info ? CupertinoColors.systemBlue : CupertinoColors.systemOrange,
        action: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.end,
          children: [
            if (canReupload)
              button(l10n.otpNoticeReupload, Key('otp-notice-reupload-${notice.id}'), () => _reupload(ref, l10n, id)),
            button(l10n.otpNoticeDismiss, Key('otp-notice-dismiss-${notice.id}'), () => _dismiss(ref, l10n)),
          ],
        ),
      ),
    );
  }
}
