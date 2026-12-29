// 主界面底部的标签：笔记、验证码、设置（D53）；实例不支持验证码器时没有「验证码」（M13）。私密笔记本没有自己的标签，
// 入口是笔记首页导航栏左边的盾牌（library_page.dart），它的页面在「笔记」标签里、首页的下一层（router.dart）。
// 搜索也不是标签：入口是首页、「最新」和各文件夹导航栏右边的放大镜，搜索页算在「笔记」标签里。
// 标签栏是悬浮的胶囊（2026-12-10 选的，只改 App，网页照旧）：离屏幕两边和手势条各留一点，毛玻璃，页面内容一直画到屏幕底、
// 从它下面透过去；选中的那一项衬一块浅灰的胶囊，换标签时滑过去。
// 页面拿到的底部留白（MediaQuery 的 padding）是标签栏占的高度，列表最后一行能滚到它上面；键盘弹出时标签栏被键盘盖住，留白归零。
// 每个标签有自己的导航栈，切走再切回来还是原来的那一层；点亮着的标签回到它的最上一层。
// 笔记页、实例列表、连接页盖在标签栏上面（路由里放在根导航器上）。
// 进了主界面就在后台建好编辑页的 WebView（docs/15-mobile-client.md 第 5 节），开始前台的上传（没传完的接着传）
// 和 Wi-Fi 下预先下载图片（M10 阶段 7）。
import 'dart:ui' show ImageFilter;

import 'package:cupertino_ui/cupertino_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:lucide_icons_flutter/lucide_icons_300.dart';

import '../../core/router/route_matches.dart';
import '../../domain/attachments/attachments.dart';
import '../../domain/editor/editor_providers.dart' show syncStateRowProvider;
import '../../domain/otp/otp_session.dart';
import '../../domain/vault/vault_session.dart';
import '../../l10n/app_localizations.dart';
import '../note/editor_warmup.dart';

/// 各标签在路由里的分支（router.dart 的 StatefulShellRoute，按标签栏上的顺序排）
const notesTab = 0;
const otpTab = 1;
const settingsTab = 2;

/// 悬浮标签栏的高度、离手势条的距离；页面底部留白是这两项加上手势条和 [_barClearance]
const _barHeight = 64.0;
const _barGap = 8.0;

/// 列表最后一行和标签栏之间再空一点
const _barClearance = 8.0;

/// 页面（标签栏上面那一层）底部要让开的高度：手势条、标签栏和上下的空隙。提示条（Toast）也用它浮在标签栏上面
double tabBarInset(MediaQueryData media) => media.viewPadding.bottom + _barGap + _barHeight + _barClearance;

class MainShell extends ConsumerStatefulWidget {
  const MainShell({super.key, required this.shell});

  final StatefulNavigationShell shell;

  @override
  ConsumerState<MainShell> createState() => _MainShellState();
}

class _MainShellState extends ConsumerState<MainShell> {
  /// 「笔记」标签里开着私密笔记本（首页下面的 /vault 和更里面的）：切到别的标签时记下，切回来时要看锁没锁
  bool _notesInVault = false;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    // 进了主界面就在后台建好编辑页的 WebView（界面语言变了会重建）
    warmEditor(context, ref);
  }

  @override
  Widget build(BuildContext context) {
    final shell = widget.shell;
    final l10n = AppLocalizations.of(context);
    final media = MediaQuery.of(context);
    // 只是让它们开始工作，状态变了不用重建这里
    ref.listen(uploadControllerProvider, (_, _) {});
    ref.listen(imagePrefetcherProvider, (_, _) {});
    if (shell.currentIndex == notesTab) {
      _notesInVault = anyRouteMatch(shell.shellRouteContext.routeMatchList, isVaultNotebookPath);
    }
    // 实例支持验证码器时多一个「验证码」标签，排在「笔记」后面
    final otp = ref.watch(syncStateRowProvider.select((s) => s.value?.otpCapable == true));
    final branches = [notesTab, if (otp) otpTab, settingsTab];
    // 正显示着验证码器时实例不再支持（换了实例）：回到笔记
    if (!otp && shell.currentIndex == otpTab) {
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (mounted) _select(notesTab);
      });
    }
    final keyboard = media.viewInsets.bottom > 0;
    return Stack(
      children: [
        Positioned.fill(
          child: MediaQuery(
            data: media.copyWith(padding: media.padding.copyWith(bottom: keyboard ? 0 : tabBarInset(media))),
            child: shell,
          ),
        ),
        Positioned(
          left: 16,
          right: 16,
          bottom: media.viewPadding.bottom + _barGap,
          child: Center(
            child: ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 480),
              child: _FloatingTabBar(
                key: const Key('tabbar'),
                currentIndex: branches.indexOf(shell.currentIndex).clamp(0, branches.length - 1),
                onTap: (tab) => _select(branches[tab]),
                items: [
                  (icon: LucideIcons300.notebook, key: const Key('tab-notes'), label: l10n.tabNotes),
                  if (otp) (icon: LucideIcons300.shieldCheck, key: const Key('tab-otp'), label: l10n.tabOtp),
                  (icon: LucideIcons300.settings, key: const Key('tab-settings'), label: l10n.tabSettings),
                ],
              ),
            ),
          ),
        ),
      ],
    );
  }

  /// 切到 [index] 这个标签；点亮着的标签回到它的最上一层
  void _select(int index) {
    final shell = widget.shell;
    final switching = index != shell.currentIndex;
    // 切到「验证码」：上着锁的话，解锁页一显示就弹验证框
    if (index == otpTab && switching) ref.read(otpSessionProvider.notifier).requestPrompt();
    // 切回「笔记」时里面开着私密笔记本、已经上了锁：从解锁页开始（上锁前里面打开过的页面不留，下面垫着首页），
    // 开了指纹解锁的话解锁页一显示就弹指纹框
    if (index == notesTab && switching && _notesInVault && !ref.read(vaultUnlockedProvider)) {
      ref.read(vaultSessionProvider.notifier).requestDevicePrompt();
      GoRouter.of(context).go('/vault');
      return;
    }
    shell.goBranch(index, initialLocation: !switching);
  }
}

typedef _TabItem = ({IconData icon, Key key, String label});

/// 悬浮的胶囊：毛玻璃底、细边、淡阴影；选中的那一项衬一块浅灰的胶囊，换标签时滑过去
class _FloatingTabBar extends StatelessWidget {
  const _FloatingTabBar({super.key, required this.currentIndex, required this.onTap, required this.items});

  final int currentIndex;
  final ValueChanged<int> onTap;
  final List<_TabItem> items;

  static const _radius = BorderRadius.all(Radius.circular(_barHeight / 2));
  static const _padding = 4.0;

  @override
  Widget build(BuildContext context) {
    final primary = CupertinoTheme.of(context).primaryColor;
    final idle = CupertinoColors.label.resolveFrom(context);
    final dark = CupertinoTheme.brightnessOf(context) == Brightness.dark;
    final surface = CupertinoColors.secondarySystemGroupedBackground.resolveFrom(context);
    final localizations = CupertinoLocalizations.of(context);
    return DecoratedBox(
      decoration: BoxDecoration(
        borderRadius: _radius,
        boxShadow: [
          BoxShadow(color: Color(dark ? 0x66000000 : 0x1F000000), blurRadius: 24, offset: const Offset(0, 6)),
        ],
      ),
      child: ClipRRect(
        borderRadius: _radius,
        child: BackdropFilter(
          filter: ImageFilter.blur(sigmaX: 20, sigmaY: 20),
          child: Container(
            height: _barHeight,
            padding: const EdgeInsets.all(_padding),
            decoration: BoxDecoration(
              color: surface.withValues(alpha: dark ? 0.72 : 0.8),
              borderRadius: _radius,
              border: Border.all(color: CupertinoColors.separator.resolveFrom(context), width: 0.5),
            ),
            child: LayoutBuilder(
              builder: (context, constraints) {
                final width = constraints.maxWidth / items.length;
                return Stack(
                  children: [
                    AnimatedPositioned(
                      duration: const Duration(milliseconds: 250),
                      curve: Curves.easeOutCubic,
                      left: width * currentIndex,
                      top: 0,
                      bottom: 0,
                      width: width,
                      child: DecoratedBox(
                        decoration: BoxDecoration(
                          color: CupertinoColors.tertiarySystemFill.resolveFrom(context),
                          borderRadius: const BorderRadius.all(Radius.circular(_barHeight / 2 - _padding)),
                        ),
                      ),
                    ),
                    Row(
                      children: [
                        for (final (index, item) in items.indexed)
                          Expanded(
                            child: Semantics(
                              container: true,
                              selected: index == currentIndex,
                              button: true,
                              hint: localizations.tabSemanticsLabel(tabIndex: index + 1, tabCount: items.length),
                              child: GestureDetector(
                                behavior: HitTestBehavior.opaque,
                                onTap: () => onTap(index),
                                child: _TabLabel(
                                  item: item,
                                  color: index == currentIndex ? primary : idle,
                                  selected: index == currentIndex,
                                ),
                              ),
                            ),
                          ),
                      ],
                    ),
                  ],
                );
              },
            ),
          ),
        ),
      ),
    );
  }
}

class _TabLabel extends StatelessWidget {
  const _TabLabel({required this.item, required this.color, required this.selected});

  final _TabItem item;
  final Color color;
  final bool selected;

  @override
  Widget build(BuildContext context) => Column(
    mainAxisAlignment: MainAxisAlignment.center,
    children: [
      Icon(item.icon, key: item.key, size: 22, color: color),
      const SizedBox(height: 2),
      Text(
        item.label,
        maxLines: 1,
        overflow: TextOverflow.ellipsis,
        // 字号跟着系统的字体大小变，但不超过 1.3 倍，胶囊的高度是固定的
        textScaler: MediaQuery.textScalerOf(context).clamp(maxScaleFactor: 1.3),
        style: TextStyle(fontSize: 10.5, fontWeight: selected ? FontWeight.w600 : FontWeight.w500, color: color),
      ),
    ],
  );
}
