// 路由（go_router）。页面一律用 CupertinoPage：go_router 认不出 cupertino_ui 的 CupertinoApp，不写的话没有 iOS 式的转场。
// 还没有登记任何实例时只能待在连接实例的两页（docs/15-mobile-client.md 第 3 节）。
// 私密笔记本（M11）的页面都在 /vault 下面，和普通区的是同一套页面（包在 SpaceScope 里）。它在「笔记」标签里、首页的
// 下一层（D53：底部没有它的标签，入口是首页导航栏左边的盾牌），返回回到首页；私密笔记本上着锁时只能待在 /vault
// （解锁页），上锁时开着的私密页面全部回到那里。
import 'dart:async';

import 'package:cupertino_ui/cupertino_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:riverpod_annotation/riverpod_annotation.dart';

import '../../domain/instances/instances_controller.dart';
import '../../domain/library/space.dart';
import '../../domain/receive/received_share.dart';
import '../../domain/vault/vault_session.dart';
import '../licenses/license_groups.dart';
import '../ui/ui_kit.dart';
import 'route_matches.dart';
import '../../l10n/app_localizations.dart';
import '../../features/connect/connect_page.dart';
import '../../features/connect/login_page.dart';
import '../../features/library/library_page.dart';
import '../../features/note/note_page.dart';
import '../../features/otp/otp_add.dart';
import '../../features/otp/otp_deleted_page.dart';
import '../../features/otp/otp_enable_page.dart';
import '../../features/otp/otp_export_page.dart';
import '../../features/otp/otp_groups_page.dart';
import '../../features/otp/otp_import_page.dart';
import '../../features/otp/otp_item_page.dart';
import '../../features/otp/otp_page.dart';
import '../../features/otp/otp_qr_page.dart';
import '../../features/otp/otp_recover_page.dart';
import '../../features/otp/otp_rekey_page.dart';
import '../../features/otp/otp_scan_page.dart';
import '../../features/otp/otp_transfer_receive_page.dart';
import '../../features/otp/otp_transfer_send_page.dart';
import '../../features/receive/receive_page.dart';
import '../../features/search/search_page.dart';
import '../../features/settings/licenses_page.dart';
import '../../features/settings/otp_icons_page.dart';
import '../../features/settings/pages/about_page.dart';
import '../../features/settings/pages/otp_settings_page.dart';
import '../../features/settings/pages/preferences_page.dart';
import '../../features/settings/pages/security_page.dart';
import '../../features/settings/pages/sync_page.dart';
import '../../features/settings/settings_page.dart';
import '../../features/share/shares_page.dart';
import '../../features/shell/main_shell.dart';
import '../../features/trash/trash_page.dart';
import '../../features/vault/vault_page.dart';
import '../../features/vault/vault_password_page.dart';
import '../../features/vault/vault_recovery_page.dart';
import '../../features/instances/instances_page.dart';
import '../../features/instances/service_token_page.dart';

part 'router.g.dart';

/// 根导航器：笔记页、实例列表、连接页盖在标签栏上面；提示条在发起的那一行不在了时也放在它上面
final rootNavigatorKey = GlobalKey<NavigatorState>(debugLabel: 'root');

@Riverpod(keepAlive: true)
GoRouter router(Ref ref) {
  // 实例的清单变了（添加了第一个、移除了最后一个）时重新判断该在哪一页
  final refresh = ValueNotifier(0);
  ref.listen(instancesProvider.select((s) => s.records.isEmpty), (_, _) => refresh.value++);
  ref.onDispose(refresh.dispose);
  Toast.rootNavigator = rootNavigatorKey;
  late final GoRouter router;
  // 私密笔记本上了锁：开着的私密页面（里面的文件夹、回收站、搜索，盖在标签上面的笔记页）都回到解锁页。重定向管不到
  // 用 push 打开的页面，所以直接换地址；/vault 自己由那一页换成解锁页。在别的标签上时不动（切回「笔记」时由 MainShell
  // 从解锁页开始）
  ref.listen(vaultSessionProvider.select((s) => s.handle != null), (_, unlocked) {
    final inVault = anyRouteMatch(router.routerDelegate.currentConfiguration, isVaultInnerPath);
    if (!unlocked && inVault) {
      router.go('/vault');
      return;
    }
    refresh.value++;
  });
  // 别的 App 分享来了内容（M12 阶段 6）：打开「保存到 SecureNote」。已经开着时由那一页换成新的；还没有实例时提示先连接
  ref.listen(incomingSharesProvider, (previous, share) {
    if (share == null || share.id == previous?.id) return;
    if (ref.read(instancesProvider).records.isEmpty) {
      ref.read(incomingSharesProvider.notifier).dismiss(share);
      final context = rootNavigatorKey.currentContext;
      if (context != null) Toast.post(AppLocalizations.of(context).receiveNoInstance);
      return;
    }
    final current = router.routerDelegate.currentConfiguration;
    final showing = current.matches.any((match) => match.matchedLocation == '/receive');
    if (!showing) unawaited(router.push('/receive'));
  });
  return router = GoRouter(
    refreshListenable: refresh,
    redirect: (context, state) {
      final empty = ref.read(instancesProvider).records.isEmpty;
      final connecting = state.matchedLocation.startsWith('/connect');
      if (empty && !connecting) return '/connect';
      // 带着连接页结果过来的登录页，结果丢了（比如进程被回收后恢复）就回到连接页
      if (state.matchedLocation == '/connect/login' && state.extra is! LoginTarget) return '/connect';
      if (state.matchedLocation.startsWith('/vault/') && ref.read(vaultSessionProvider).handle == null) return '/vault';
      return null;
    },
    navigatorKey: rootNavigatorKey,
    routes: [
      StatefulShellRoute.indexedStack(
        builder: (context, state, shell) => MainShell(shell: shell),
        branches: [
          // 笔记：首页、文件夹、回收站、搜索；私密笔记本（/vault，按状态显示创建向导、解锁页或者里面的内容，vault_page.dart）
          // 是首页的下一层，go('/vault') 时下面垫着首页
          StatefulShellBranch(
            routes: [
              GoRoute(
                path: '/',
                pageBuilder: (context, state) => const CupertinoPage<void>(child: LibraryPage()),
                routes: [
                  // 搜索：从首页、「最新」、文件夹的导航栏 push 进来，盖在那一页上面，返回回到那里；直接到 /search 时下面垫着首页
                  GoRoute(
                    path: 'search',
                    pageBuilder: (context, state) => CupertinoPage<void>(key: state.pageKey, child: const SearchPage()),
                  ),
                  GoRoute(
                    path: 'vault',
                    pageBuilder: (context, state) => const CupertinoPage<void>(
                      child: SpaceScope(space: Space.vault, child: VaultPage()),
                    ),
                    routes: [
                      GoRoute(
                        path: 'folders/:id',
                        pageBuilder: (context, state) => CupertinoPage<void>(
                          key: state.pageKey,
                          child: SpaceScope(
                            space: Space.vault,
                            child: LibraryPage(space: Space.vault, folderId: state.pathParameters['id']),
                          ),
                        ),
                      ),
                      GoRoute(
                        path: 'trash',
                        pageBuilder: (context, state) => const CupertinoPage<void>(
                          child: SpaceScope(
                            space: Space.vault,
                            child: TrashPage(space: Space.vault),
                          ),
                        ),
                      ),
                      // 用恢复密钥解锁后的「去设置」：凭恢复密钥设新的二级密码（设置里的同一页，直接是恢复密钥模式）
                      GoRoute(
                        path: 'password',
                        pageBuilder: (context, state) =>
                            const CupertinoPage<void>(child: VaultPasswordPage(useRecoveryKey: true)),
                      ),
                      GoRoute(
                        path: 'search',
                        pageBuilder: (context, state) => CupertinoPage<void>(
                          key: state.pageKey,
                          child: const SpaceScope(
                            space: Space.vault,
                            child: SearchPage(space: Space.vault),
                          ),
                        ),
                      ),
                    ],
                  ),
                ],
              ),
              GoRoute(
                path: '/recent',
                pageBuilder: (context, state) => const CupertinoPage<void>(child: LibraryPage.recent()),
              ),
              GoRoute(
                path: '/folders/:id',
                pageBuilder: (context, state) => CupertinoPage<void>(
                  key: state.pageKey,
                  child: LibraryPage(folderId: state.pathParameters['id']),
                ),
              ),
              GoRoute(
                path: '/trash',
                pageBuilder: (context, state) => const CupertinoPage<void>(child: TrashPage()),
              ),
            ],
          ),
          // 验证码器（M13）：标签栏上排在「笔记」后面，实例不支持时不显示（main_shell.dart）
          StatefulShellBranch(
            routes: [
              GoRoute(
                path: '/otp',
                pageBuilder: (context, state) => const CupertinoPage<void>(child: OtpPage()),
                routes: [
                  // 一个账号（M13 阶段 7）：在标签里往下一层
                  GoRoute(
                    path: 'item/:id',
                    pageBuilder: (context, state) => CupertinoPage<void>(
                      key: state.pageKey,
                      child: OtpItemPage(id: state.pathParameters['id']!),
                    ),
                  ),
                  // 最近删除、分组管理（M13 阶段 7 第 5 步）：「更多」里进来，也在标签里往下一层
                  GoRoute(
                    path: 'deleted',
                    pageBuilder: (context, state) => const CupertinoPage<void>(child: OtpDeletedPage()),
                  ),
                  GoRoute(
                    path: 'groups',
                    pageBuilder: (context, state) => const CupertinoPage<void>(child: OtpGroupsPage()),
                  ),
                  // 导出（M13 阶段 8）：「更多」里进来
                  GoRoute(
                    path: 'export',
                    pageBuilder: (context, state) => const CupertinoPage<void>(child: OtpExportPage()),
                  ),
                ],
              ),
            ],
          ),
          StatefulShellBranch(
            routes: [
              // 设置（D54）：两级菜单，这一页是一列入口，点一项进到下面的一页，返回回到这里
              GoRoute(
                path: '/settings',
                pageBuilder: (context, state) => const CupertinoPage<void>(child: SettingsPage()),
                routes: [
                  GoRoute(
                    path: 'preferences',
                    pageBuilder: (context, state) => const CupertinoPage<void>(child: PreferencesPage()),
                  ),
                  GoRoute(
                    path: 'security',
                    pageBuilder: (context, state) => const CupertinoPage<void>(child: SecurityPage()),
                  ),
                  GoRoute(
                    path: 'otp',
                    pageBuilder: (context, state) => const CupertinoPage<void>(child: OtpSettingsPage()),
                  ),
                  GoRoute(
                    path: 'sync',
                    pageBuilder: (context, state) => const CupertinoPage<void>(child: SyncPage()),
                  ),
                  GoRoute(
                    path: 'about',
                    pageBuilder: (context, state) => const CupertinoPage<void>(child: AboutPage()),
                  ),
                ],
              ),
              // 设置 · 分享：所有分享的列表和撤销（阶段 7½），设置里的「分享」直接进这一页
              GoRoute(
                path: '/settings/shares',
                pageBuilder: (context, state) => const CupertinoPage<void>(child: SharesPage()),
              ),
              // 设置 · 安全 · 私密笔记本：修改二级密码、重新生成恢复密钥（M11 阶段 5）。上着锁时页面自己说明要先解锁
              GoRoute(
                path: '/settings/vault/password',
                pageBuilder: (context, state) => const CupertinoPage<void>(child: VaultPasswordPage()),
              ),
              GoRoute(
                path: '/settings/vault/recovery',
                pageBuilder: (context, state) => const CupertinoPage<void>(child: VaultRecoveryPage()),
              ),
              // 设置 · 验证码器 · 图标（M13 阶段 7 第 7 步）：下载图标包的开关、版本、手动导入
              GoRoute(
                path: '/settings/otp-icons',
                pageBuilder: (context, state) => const CupertinoPage<void>(child: OtpIconsPage()),
              ),
              // 设置 · 关于 · 开源许可（M13 阶段 9）：分组 → 一组的包 → 同一前缀的包 → 一个包的全文。这几页都是从设置的某一页 push 进来的
              GoRoute(
                path: '/settings/licenses',
                pageBuilder: (context, state) => const CupertinoPage<void>(child: LicensesPage()),
                routes: [
                  GoRoute(
                    path: ':group',
                    pageBuilder: (context, state) => CupertinoPage<void>(
                      key: state.pageKey,
                      child: LicenseGroupPage(group: LicenseGroup.parse(state.pathParameters['group'])),
                    ),
                    routes: [
                      GoRoute(
                        path: 'prefix/:prefix',
                        pageBuilder: (context, state) => CupertinoPage<void>(
                          key: state.pageKey,
                          child: LicenseGroupPage(
                            group: LicenseGroup.parse(state.pathParameters['group']),
                            prefix: state.pathParameters['prefix'],
                          ),
                        ),
                      ),
                      GoRoute(
                        path: ':name',
                        pageBuilder: (context, state) => CupertinoPage<void>(
                          key: state.pageKey,
                          child: LicenseDetailPage(
                            group: LicenseGroup.parse(state.pathParameters['group']),
                            package: state.pathParameters['name']!,
                          ),
                        ),
                      ),
                    ],
                  ),
                ],
              ),
            ],
          ),
        ],
      ),
      // 启用验证码器：盖在标签栏上面（下面是 App 自带的键盘）
      GoRoute(
        path: '/otp/enable',
        parentNavigatorKey: rootNavigatorKey,
        pageBuilder: (context, state) => const CupertinoPage<void>(fullscreenDialog: true, child: OtpEnablePage()),
      ),
      // 添加账号：手动输入（下面是 App 自带的键盘）、扫到或粘贴之后的确认，都盖在标签栏上面
      GoRoute(
        path: '/otp/add/manual',
        parentNavigatorKey: rootNavigatorKey,
        // ?replace=<id>：给这个账号换种子（阶段 8）
        pageBuilder: (context, state) => CupertinoPage<void>(
          fullscreenDialog: true,
          child: OtpManualPage(replaceId: state.uri.queryParameters['replace']),
        ),
      ),
      // 扫码：黑底的相机页，扫到后确认页替换掉它
      GoRoute(
        path: '/otp/add/scan',
        parentNavigatorKey: rootNavigatorKey,
        // ?purpose=import|transfer|seed：导入里扫导出码、授权新手机、给账号换种子（阶段 8）
        pageBuilder: (context, state) => CupertinoPage<void>(
          fullscreenDialog: true,
          child: OtpScanPage(purpose: OtpScanPurpose.parse(state.uri.queryParameters['purpose'])),
        ),
      ),
      GoRoute(
        path: '/otp/add/scanned',
        parentNavigatorKey: rootNavigatorKey,
        pageBuilder: (context, state) => const CupertinoPage<void>(fullscreenDialog: true, child: OtpScannedPage()),
      ),
      // M13 阶段 8：找回、换手机、导入、二维码、换恢复密钥，都盖在标签栏上面（有的下面是 App 自带的键盘）
      GoRoute(
        path: '/otp/recover',
        parentNavigatorKey: rootNavigatorKey,
        pageBuilder: (context, state) => const CupertinoPage<void>(fullscreenDialog: true, child: OtpRecoverPage()),
      ),
      GoRoute(
        path: '/otp/transfer/receive',
        parentNavigatorKey: rootNavigatorKey,
        pageBuilder: (context, state) =>
            const CupertinoPage<void>(fullscreenDialog: true, child: OtpTransferReceivePage()),
      ),
      GoRoute(
        path: '/otp/transfer/send',
        parentNavigatorKey: rootNavigatorKey,
        pageBuilder: (context, state) =>
            const CupertinoPage<void>(fullscreenDialog: true, child: OtpTransferSendPage()),
      ),
      GoRoute(
        path: '/otp/import',
        parentNavigatorKey: rootNavigatorKey,
        // ?scanned=1：扫到、粘贴的是导出码，OTPWard 里留着，进来就读
        pageBuilder: (context, state) => CupertinoPage<void>(
          fullscreenDialog: true,
          child: OtpImportPage(scanned: state.uri.queryParameters['scanned'] == '1'),
        ),
      ),
      GoRoute(
        path: '/otp/qr',
        parentNavigatorKey: rootNavigatorKey,
        // ?id=：只看这一个账号；没有时按列表的顺序逐个看全部
        pageBuilder: (context, state) =>
            CupertinoPage<void>(fullscreenDialog: true, child: OtpQrPage(id: state.uri.queryParameters['id'])),
      ),
      GoRoute(
        path: '/otp/rekey',
        parentNavigatorKey: rootNavigatorKey,
        pageBuilder: (context, state) => const CupertinoPage<void>(fullscreenDialog: true, child: OtpRekeyPage()),
      ),
      GoRoute(
        path: '/notes/:id',
        parentNavigatorKey: rootNavigatorKey,
        pageBuilder: (context, state) => CupertinoPage<void>(
          key: state.pageKey,
          // ?edit=1：直接进编辑（新建的笔记、被拒绝后「去修改」）。否则先是阅读视图（D37）
          child: NotePage(id: state.pathParameters['id']!, edit: state.uri.queryParameters['edit'] == '1'),
        ),
      ),
      GoRoute(
        path: '/vault/notes/:id',
        parentNavigatorKey: rootNavigatorKey,
        pageBuilder: (context, state) => CupertinoPage<void>(
          key: state.pageKey,
          child: SpaceScope(
            space: Space.vault,
            child: NotePage(
              id: state.pathParameters['id']!,
              space: Space.vault,
              edit: state.uri.queryParameters['edit'] == '1',
            ),
          ),
        ),
      ),
      // 保存到 SecureNote（接收分享）：盖在标签栏上面，从下面升起
      GoRoute(
        path: '/receive',
        parentNavigatorKey: rootNavigatorKey,
        pageBuilder: (context, state) => const CupertinoPage<void>(fullscreenDialog: true, child: ReceivePage()),
      ),
      GoRoute(
        path: '/connect',
        parentNavigatorKey: rootNavigatorKey,
        pageBuilder: (context, state) => const CupertinoPage<void>(child: ConnectPage()),
        routes: [
          GoRoute(
            path: 'login',
            pageBuilder: (context, state) => CupertinoPage<void>(child: LoginPage.fresh(state.extra! as LoginTarget)),
          ),
        ],
      ),
      GoRoute(
        path: '/instances',
        parentNavigatorKey: rootNavigatorKey,
        pageBuilder: (context, state) => const CupertinoPage<void>(child: InstancesPage()),
        routes: [
          GoRoute(
            path: ':id/login',
            pageBuilder: (context, state) =>
                CupertinoPage<void>(child: LoginPage.existing(state.pathParameters['id']!)),
          ),
          GoRoute(
            path: ':id/service-token',
            pageBuilder: (context, state) =>
                CupertinoPage<void>(child: ServiceTokenPage(instanceId: state.pathParameters['id']!)),
          ),
        ],
      ),
    ],
  );
}
