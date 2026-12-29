// 现在显示的是不是私密页面（M11 阶段 7，docs/15-mobile-client.md 第 6.5 节）：私密笔记本（笔记首页进去的创建向导、
// 解锁页、里面的内容和搜索）、私密笔记页、设置里的修改二级密码和重新生成恢复密钥，以及「验证码」标签和启用向导（M13）。
// 截屏保护、无障碍敏感、离开前台时的遮罩、进入前的无障碍检查都看它。
//
// 按路由的地址判断：/vault 和它下面的、/settings/vault/ 下面的。用 push 打开的也算（core/router/route_matches.dart）。
// 离开私密页面时，截屏保护和无障碍敏感晚一点去掉（[VaultScreenState.guarded]）：退回上一页的动画里私密页面还看得见。
import 'dart:async';

import 'package:flutter/foundation.dart';
import 'package:go_router/go_router.dart';
import 'package:riverpod_annotation/riverpod_annotation.dart';

import '../../core/router/route_matches.dart';
import '../../core/router/router.dart';

part 'vault_screen.g.dart';

/// 这个地址是不是私密页面
/// 验证码器（M13）的页面一样保护：/otp 和它下面的、/settings/otp/ 下面的（docs/15-mobile-client.md 第 6.9 节）
bool isVaultPath(String path) =>
    isVaultNotebookPath(path) ||
    path.startsWith('/settings/vault/') ||
    path == '/otp' ||
    path.startsWith('/otp/') ||
    path.startsWith('/settings/otp/');

/// 这个地址是不是验证码器的页面（私密页面的一种；无障碍检查、放开截屏的说明换成验证码器的说法）
bool isOtpPath(String path) => path == '/otp' || path.startsWith('/otp/') || path.startsWith('/settings/otp/');

/// 路由现在的样子里有没有私密页面（含用 push 打开的）
bool isVaultLocation(RouteMatchList config) => anyRouteMatch(config, isVaultPath);

/// 路由现在的样子里有没有验证码器的页面
bool isOtpLocation(RouteMatchList config) => anyRouteMatch(config, isOtpPath);

/// 路由以外显示着私密内容：接收分享时选了存进私密笔记本（M12 阶段 6，receive_page.dart），页面上有私密笔记本的文件夹名。
/// 和私密页面一样保护（截屏保护、无障碍敏感、遮罩、进入前的无障碍检查）
@Riverpod(keepAlive: true)
class PrivateContentShown extends _$PrivateContentShown {
  @override
  bool build() => false;

  void set(bool shown) {
    if (ref.mounted) state = shown;
  }
}

@immutable
class VaultScreenState {
  const VaultScreenState({this.visible = false, this.guarded = false, this.outside, this.otp = false});

  /// 正显示着私密页面
  final bool visible;

  /// 显示着的私密页面是验证码器的
  final bool otp;

  /// 要保护：显示着私密页面，或者刚离开、退场的动画还没完
  final bool guarded;

  /// 最近一次不在私密页面时的地址（进入前的无障碍检查点了「取消」时回到那里）
  final String? outside;

  @override
  bool operator ==(Object other) =>
      other is VaultScreenState &&
      other.visible == visible &&
      other.guarded == guarded &&
      other.outside == outside &&
      other.otp == otp;

  @override
  int get hashCode => Object.hash(visible, guarded, outside, otp);
}

@Riverpod(keepAlive: true)
class VaultScreen extends _$VaultScreen {
  /// 离开私密页面之后还保护这么久（退回上一页的动画）
  static const tail = Duration(milliseconds: 600);

  Timer? _tail;

  @override
  VaultScreenState build() {
    final delegate = ref.watch(routerProvider).routerDelegate;
    // 路由在构建界面的途中也会通知，这时不能改别的状态：放到这一轮做完之后
    void changed() => scheduleMicrotask(() {
      if (ref.mounted) _update(delegate.currentConfiguration);
    });
    delegate.addListener(changed);
    ref.listen(privateContentShownProvider, (_, _) => changed());
    ref.onDispose(() {
      delegate.removeListener(changed);
      _tail?.cancel();
    });
    final config = delegate.currentConfiguration;
    final visible = config.isNotEmpty && (isVaultLocation(config) || ref.read(privateContentShownProvider));
    return VaultScreenState(
      visible: visible,
      guarded: visible,
      outside: visible || config.isEmpty ? null : '${config.uri}',
      otp: visible && isOtpLocation(config),
    );
  }

  void _update(RouteMatchList config) {
    if (config.isEmpty) return;
    if (isVaultLocation(config) || ref.read(privateContentShownProvider)) {
      _tail?.cancel();
      _tail = null;
      state = VaultScreenState(visible: true, guarded: true, outside: state.outside, otp: isOtpLocation(config));
      return;
    }
    final outside = '${config.uri}';
    if (!state.visible) {
      state = VaultScreenState(guarded: state.guarded, outside: outside);
      return;
    }
    state = VaultScreenState(guarded: true, outside: outside);
    _tail?.cancel();
    _tail = Timer(tail, () {
      _tail = null;
      if (!state.visible) state = VaultScreenState(outside: state.outside);
    });
  }
}
