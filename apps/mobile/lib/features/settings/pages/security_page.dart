// 设置 · 安全（D54，和网页的「设置 · 安全」对齐）：应用锁、本地数据、私密笔记本、root 检测，各自原来的那一组。
// 应用锁（第 6 节）：开关和离开多久后要验证，这台手机上的设置，打开、关掉、改长都要先验证。
// 本地数据（D44）：只在手机解锁时打开（local_data_section.dart）。
// 私密笔记本（M11 阶段 5）：状态、指纹解锁、离开多久后上锁、修改二级密码、重新生成恢复密钥（vault_settings_section.dart），
// 要重新登录时没有这一组。root 检测：要不要提醒（root_section.dart）。
import 'package:cupertino_ui/cupertino_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';

import '../../../core/platform/device_auth.dart';
import '../../../core/ui/dialogs.dart';
import '../../../core/ui/grouped_list.dart';
import '../../../core/ui/ui_kit.dart';
import '../../../data/settings/app_settings.dart';
import '../../../domain/instances/instances_controller.dart';
import '../../../domain/lock/app_lock.dart';
import '../../../l10n/app_localizations.dart';
import '../local_data_section.dart';
import '../root_section.dart';
import '../vault_settings_section.dart';
import 'settings_subpage.dart';

/// 离开多久后要验证、上锁：立即、N 秒、N 分钟
String appLockAfterLabel(AppLocalizations l10n, int seconds) => seconds == 0
    ? l10n.appLockAfterImmediately
    : seconds < 60
    ? l10n.appLockAfterSeconds(seconds)
    : l10n.appLockAfterMinutes(seconds ~/ 60);

class SecurityPage extends ConsumerWidget {
  const SecurityPage({super.key});

  /// 应用锁的开关：打开时先验证一次（也确认手机能验证），关掉要先验证
  Future<void> _toggleAppLock(BuildContext context, WidgetRef ref, bool on) async {
    final l10n = AppLocalizations.of(context);
    final lock = ref.read(appLockProvider.notifier);
    final outcome = on
        ? await lock.enable((
            title: l10n.appLockPromptEnable,
            hint: l10n.appLockPromptHint,
            reason: l10n.appLockReasonEnable,
            cancel: l10n.cancel,
          ))
        : await lock.disable((
            title: l10n.appLockPromptDisable,
            hint: l10n.appLockPromptHint,
            reason: l10n.appLockReasonDisable,
            cancel: l10n.cancel,
          ));
    if (!context.mounted) return;
    switch (outcome) {
      case AuthOutcome.noCredentials:
        await showNotice(context, l10n.appLockNoCredentials);
      case AuthOutcome.lockedOut:
        Toast.post(l10n.appLockLockedOut);
      case AuthOutcome.failed:
        Toast.post(l10n.appLockFailed);
      case AuthOutcome.ok || AuthOutcome.canceled:
        break;
    }
  }

  void _pickAppLockAfter(BuildContext context, WidgetRef ref, int current) {
    final l10n = AppLocalizations.of(context);
    showActionSheet(
      context,
      title: l10n.settingsAppLockAfter,
      actions: [
        for (final seconds in AppSettings.appLockAfters)
          SheetAction(
            appLockAfterLabel(l10n, seconds),
            seconds == current ? LucideIcons.check : LucideIcons.timer,
            () async {
              final outcome = await ref.read(appLockProvider.notifier).setAfter(seconds, (
                title: l10n.appLockPromptChange,
                hint: l10n.appLockPromptHint,
                reason: l10n.appLockReasonChange,
                cancel: l10n.cancel,
              ));
              if (outcome == AuthOutcome.lockedOut) Toast.post(l10n.appLockLockedOut);
              if (outcome == AuthOutcome.failed) Toast.post(l10n.appLockFailed);
            },
            selected: seconds == current,
            key: Key('app-lock-after-$seconds'),
          ),
      ],
    );
  }

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l10n = AppLocalizations.of(context);
    final record = ref.watch(instancesProvider.select((s) => s.current));
    final canChange = record != null && !record.needsLogin;
    final appLock = ref.watch(appLockProvider);
    final background = CupertinoColors.secondarySystemGroupedBackground.resolveFrom(context);
    final primary = CupertinoTheme.of(context).primaryColor;
    return SettingsSubpage(
      key: const Key('settings-security-page'),
      title: l10n.settingsSecurity,
      children: [
        CupertinoListSection.insetGrouped(
          header: SectionText.header(l10n.settingsAppLock),
          footer: SectionText.footer(l10n.settingsAppLockFooter),
          children: [
            SwitchTile(
              switchKey: const Key('settings-app-lock'),
              backgroundColor: background,
              leading: Icon(LucideIcons.lock, color: primary),
              title: Text(l10n.settingsAppLock),
              value: appLock.enabled,
              onChanged: (value) => _toggleAppLock(context, ref, value),
            ),
            if (appLock.enabled)
              CupertinoListTile(
                key: const Key('settings-app-lock-after'),
                backgroundColor: background,
                leading: Icon(LucideIcons.timer, color: primary),
                title: Text(l10n.settingsAppLockAfter),
                additionalInfo: Text(appLockAfterLabel(l10n, appLock.after)),
                trailing: const CupertinoListTileChevron(),
                onTap: () => _pickAppLockAfter(context, ref, appLock.after),
              ),
          ],
        ),
        const LocalDataSection(),
        if (canChange) const VaultSettingsSection(),
        const RootSection(),
      ],
    );
  }
}
