// 设置 · 验证码器（M13 阶段 7，2026-12-11 定的）：「直接显示验证码」「显示下一个验证码」，都默认关，只在这台手机上。
// 不直接显示时，列表里点一下那一行就显示并复制，30 秒后藏起来；藏着时不算码。下一个验证码很多网站现在就认，所以要自己打开。
// 「离开多久后上锁」（D55）：立即（默认）、15 秒、30 秒、1 分钟、5 分钟，只在这台手机上；说明里写明代价。
// 「最近删除」保留几天（2026-12-14 定的）：所有手机共用，存在验证码器自己的加密设置记录里，解锁后才看得到、改得了；
// 调短要确认、再验证一次身份（otp_retention.dart）。「图标」进子页面（otp_icons_page.dart，第 7 步）。
// 放在「设置 · 验证码器」那一页里（D54）；实例支持验证码器时才有内容。
import 'dart:async';

import 'package:cupertino_ui/cupertino_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';

import '../../core/ui/dialogs.dart';
import '../../core/ui/grouped_list.dart';
import '../../core/ui/ui_kit.dart';
import '../../data/settings/app_settings.dart';
import '../../domain/editor/editor_providers.dart' show syncStateRowProvider;
import '../../domain/otp/icons/otp_icons.dart';
import '../../domain/otp/otp_items.dart';
import '../../domain/otp/otp_session.dart';
import '../../l10n/app_localizations.dart';
import '../otp/otp_retention.dart';
import 'otp_icons_page.dart';
import 'pages/security_page.dart' show appLockAfterLabel;

class OtpSettingsSection extends ConsumerWidget {
  const OtpSettingsSection({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    if (!ref.watch(syncStateRowProvider.select((s) => s.value?.otpCapable == true))) return const SizedBox.shrink();
    final l10n = AppLocalizations.of(context);
    final background = CupertinoColors.secondarySystemGroupedBackground.resolveFrom(context);
    final primary = CupertinoTheme.of(context).primaryColor;
    final display = ref.watch(otpDisplayProvider);
    final unlocked = ref.watch(otpSessionProvider.select((s) => s.phase == OtpPhase.unlocked));
    final days = unlocked ? ref.watch(otpListingProvider.select((l) => l.retentionDays)) : null;
    final lockAfter = ref.watch(otpLockAfterProvider);
    // 页面的标题就是「验证码器」（settings/pages/otp_settings_page.dart），这一组不再写组名
    final codes = CupertinoListSection.insetGrouped(
      footer: SectionText.footer(l10n.settingsOtpFooter),
      children: [
        SwitchTile(
          switchKey: const Key('settings-otp-show-codes'),
          backgroundColor: background,
          leading: Icon(LucideIcons.eye, color: primary),
          title: Text(l10n.settingsOtpShowCodes),
          value: display.showCodes,
          onChanged: (value) => ref.read(otpDisplayProvider.notifier).set(showCodes: value),
        ),
        SwitchTile(
          switchKey: const Key('settings-otp-show-next'),
          backgroundColor: background,
          leading: Icon(LucideIcons.skipForward, color: primary),
          title: Text(l10n.settingsOtpShowNext),
          value: display.showNext,
          onChanged: (value) => ref.read(otpDisplayProvider.notifier).set(showNext: value),
        ),
      ],
    );
    final lock = CupertinoListSection.insetGrouped(
      footer: SectionText.footer(l10n.settingsOtpLockAfterFooter),
      children: [
        CupertinoListTile(
          key: const Key('settings-otp-lock-after'),
          backgroundColor: background,
          leading: Icon(LucideIcons.timer, color: primary),
          title: Text(l10n.settingsOtpLockAfter),
          additionalInfo: Text(appLockAfterLabel(l10n, lockAfter)),
          trailing: const CupertinoListTileChevron(),
          onTap: () => _pickLockAfter(context, ref, lockAfter),
        ),
      ],
    );
    final deleted = CupertinoListSection.insetGrouped(
      header: SectionText.header(l10n.settingsOtpDeleted),
      footer: SectionText.footer(l10n.settingsOtpRetentionFooter),
      children: [
        CupertinoListTile(
          key: const Key('settings-otp-retention'),
          backgroundColor: background,
          leading: Icon(LucideIcons.trash2, color: primary),
          title: Text(l10n.settingsOtpRetention),
          additionalInfo: Text(days == null ? l10n.settingsOtpRetentionLocked : l10n.settingsOtpRetentionDays(days)),
          trailing: const CupertinoListTileChevron(),
          onTap: () {
            if (days == null) {
              Toast.post(l10n.settingsOtpRetentionUnlock);
              return;
            }
            unawaited(editOtpRetention(context, ref));
          },
        ),
      ],
    );
    final icons = CupertinoListSection.insetGrouped(
      children: [
        CupertinoListTile(
          key: const Key('settings-otp-icons-entry'),
          backgroundColor: background,
          leading: Icon(LucideIcons.shapes, color: primary),
          title: Text(l10n.settingsOtpIcons),
          additionalInfo: Text(
            otpIconsSummary(l10n, ref.watch(otpIconDownloadProvider), ref.watch(otpIconsProvider).value),
          ),
          trailing: const CupertinoListTileChevron(),
          onTap: () => context.push('/settings/otp-icons'),
        ),
      ],
    );
    return Column(mainAxisSize: MainAxisSize.min, children: [codes, lock, icons, deleted]);
  }

  void _pickLockAfter(BuildContext context, WidgetRef ref, int current) {
    final l10n = AppLocalizations.of(context);
    showActionSheet(
      context,
      title: l10n.settingsOtpLockAfter,
      actions: [
        for (final seconds in AppSettings.otpLockAfters)
          SheetAction(
            appLockAfterLabel(l10n, seconds),
            seconds == current ? LucideIcons.check : LucideIcons.timer,
            () => ref.read(otpLockAfterProvider.notifier).set(seconds),
            selected: seconds == current,
            key: Key('otp-lock-after-$seconds'),
          ),
      ],
    );
  }
}
