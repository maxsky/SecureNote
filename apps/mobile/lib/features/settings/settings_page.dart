// 设置（D54，和网页的设置对齐，docs/15-mobile-client.md 第 4.6 节）：两级菜单。这一页只有一列入口：
// - 最上面是当前实例（名称和地址），点进去是实例列表（切换、添加、移除）；
// - 偏好、安全、验证码器（实例支持时）；同步和缓存（行尾是上次同步的时间）、分享；关于；
// - 最后是登出。
// 点一项进到它的页面（settings/pages/ 下面，Cupertino 的二级页面，返回回到这里），里面是原来设置页上的那几组，
// 说明文字和行为照旧。「分享」只有一行「管理分享」，直接进分享的列表（shares_page.dart）。
import 'package:cupertino_ui/cupertino_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';

import '../../core/ui/dialogs.dart';
import '../../core/ui/grouped_list.dart';
import '../../domain/editor/editor_providers.dart' show syncStateRowProvider;
import '../../domain/instances/instances_controller.dart';
import '../../domain/library/library_providers.dart';
import '../../domain/sync/sync_controller.dart';
import '../../l10n/app_localizations.dart';

/// 设置里的各页（路由在 /settings/<名字>，测试和读屏的 key 是 settings-section-<名字>）
enum SettingsSection {
  preferences,
  security,
  otp,
  sync,
  shares,
  about;

  String get path => '/settings/$name';
}

class SettingsPage extends ConsumerWidget {
  const SettingsPage({super.key});

  Future<void> _logout(BuildContext context, WidgetRef ref) async {
    final l10n = AppLocalizations.of(context);
    final record = ref.read(instancesProvider).current;
    if (record == null) return;
    final pending = await ref.read(instancesProvider.notifier).unsyncedCount(record.id);
    if (!context.mounted) return;
    final confirmed = await showConfirm(
      context,
      title: l10n.settingsLogoutTitle(record.title),
      message: [l10n.settingsLogoutMessage, if (pending > 0) l10n.settingsLogoutPending(pending)].join('\n\n'),
      confirmText: l10n.settingsLogout,
      destructive: true,
      confirmKey: const Key('settings-logout-confirm'),
    );
    if (!confirmed) return;
    final revoked = await ref.read(instancesProvider.notifier).logout(record.id);
    if (!revoked && context.mounted) await showNotice(context, l10n.settingsLogoutOffline);
  }

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l10n = AppLocalizations.of(context);
    final record = ref.watch(instancesProvider.select((s) => s.current));
    final otp = ref.watch(syncStateRowProvider.select((s) => s.value?.otpCapable == true));
    final last = ref.watch(syncControllerProvider.select((s) => s.lastSyncedAt));
    final background = CupertinoColors.secondarySystemGroupedBackground.resolveFrom(context);
    final secondary = CupertinoColors.secondaryLabel.resolveFrom(context);
    final primary = CupertinoTheme.of(context).primaryColor;
    final loggedIn = record != null && !record.needsLogin;

    Widget entry(SettingsSection section, IconData icon, String title, {String? detail}) => CupertinoListTile(
      key: Key('settings-section-${section.name}'),
      backgroundColor: background,
      leading: Icon(icon, color: primary),
      title: Text(title),
      additionalInfo: detail == null ? null : Text(detail, key: Key('settings-section-${section.name}-detail')),
      trailing: const CupertinoListTileChevron(),
      onTap: () => context.push(section.path),
    );

    return CupertinoPageScaffold(
      backgroundColor: CupertinoColors.systemGroupedBackground,
      child: CustomScrollView(
        slivers: [
          CupertinoSliverNavigationBar(largeTitle: Text(l10n.tabSettings)),
          SliverSafeArea(
            top: false,
            sliver: SliverList.list(
              children: [
                // 当前实例：点进去管理实例（切换、添加、移除）
                CupertinoListSection.insetGrouped(
                  header: SectionText.header(l10n.settingsInstance),
                  children: [
                    Semantics(
                      hint: l10n.settingsManageInstances,
                      child: CupertinoListTile(
                        key: const Key('settings-instances'),
                        backgroundColor: background,
                        leading: Icon(LucideIcons.server, color: primary),
                        title: Text(record?.title ?? l10n.settingsManageInstances),
                        subtitle: record == null ? null : Text(record.origin, style: TextStyle(color: secondary)),
                        trailing: const CupertinoListTileChevron(),
                        onTap: () => context.push('/instances'),
                      ),
                    ),
                  ],
                ),
                CupertinoListSection.insetGrouped(
                  children: [
                    entry(SettingsSection.preferences, LucideIcons.slidersHorizontal, l10n.settingsPreferences),
                    entry(SettingsSection.security, LucideIcons.shieldHalf, l10n.settingsSecurity),
                    if (otp) entry(SettingsSection.otp, LucideIcons.shieldCheck, l10n.settingsOtp),
                  ],
                ),
                CupertinoListSection.insetGrouped(
                  children: [
                    entry(
                      SettingsSection.sync,
                      LucideIcons.refreshCw,
                      l10n.settingsSyncAndCache,
                      detail: last == null
                          ? l10n.settingsNeverSynced
                          : ref.watch(timeFormatProvider).list(last.millisecondsSinceEpoch),
                    ),
                    if (loggedIn) entry(SettingsSection.shares, LucideIcons.share2, l10n.settingsShares),
                  ],
                ),
                CupertinoListSection.insetGrouped(
                  children: [entry(SettingsSection.about, LucideIcons.info, l10n.settingsAbout)],
                ),
                if (loggedIn)
                  CupertinoListSection.insetGrouped(
                    children: [
                      CupertinoListTile(
                        key: const Key('settings-logout'),
                        backgroundColor: background,
                        title: Text(
                          l10n.settingsLogout,
                          style: TextStyle(color: CupertinoColors.systemRed.resolveFrom(context)),
                        ),
                        onTap: () => _logout(context, ref),
                      ),
                    ],
                  ),
                const SizedBox(height: 24),
              ],
            ),
          ),
        ],
      ),
    );
  }
}
