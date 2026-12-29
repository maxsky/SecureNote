// 私密页面的窗口保护（M11 阶段 7，docs/15-mobile-client.md 第 6.3 节）：
//
// - 截屏保护（FLAG_SECURE）：显示着私密页面（[VaultScreen]）时打开，截屏、录屏是黑的，回桌面后最近任务里的缩略图是空白的。
// - 离开前台时盖一层（底色加一把锁）：从 App 直接进最近任务时，卡片是 App 的实时画面，截屏保护挡不住（M9 实测）。
//   生命周期离开 resumed 时盖上，回到前台时先做完上锁的判断（排着的息屏通知、正在上锁的等它做完）再揭开。
//   App 自己打开的系统界面（指纹框、选择器）开着时，到 inactive 不盖，免得它们弹出来时页面闪一下；到了 hidden 照样盖。
//   截屏之后系统弹出的截屏预览也让 App 失去焦点（inactive，模拟器上实测会开五六秒），照样盖：截屏的询问画在遮罩上面
//   （VaultGuardView）。这时进最近任务不会再有生命周期的变化，揭开了就挡不住实时画面。
//   放开截屏期间到 inactive 不盖（用户同意了截屏；连着截时，第二张不能截到遮罩），只在到了 hidden 时盖；放开结束时
//   还在 inactive 就立刻盖上。
// - 截屏前先询问（Android 14 起，D35）：开着保护时用户截屏，系统存下一张黑的并通知 App；问允许一次、5 分钟还是取消，
//   允许要先验证指纹或锁屏密码。放开期间去掉截屏保护、关掉最近任务里的缩略图，屏幕上一直显示「截屏已允许」和「结束」；
//   「允许一次」截完一张就结束（最长 1 分钟），「5 分钟」到时间结束，私密笔记本上锁时立刻结束。Android 10 到 13 没有截屏的
//   通知，始终禁止截屏。
// - 最近任务里的缩略图（Android 13 起）：开着应用锁、放开截屏期间关掉。
import 'dart:async';

import 'package:clock/clock.dart';
import 'package:flutter/widgets.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:riverpod_annotation/riverpod_annotation.dart';

import '../../core/platform/device_auth.dart';
import '../../core/platform/window_guard.dart';
import '../lock/app_lock.dart';
import 'a11y_gate.dart';
import 'vault_screen.dart';
import 'vault_session.dart';

part 'private_window.g.dart';

/// 放开截屏
@immutable
class ScreenshotAllowance {
  const ScreenshotAllowance({required this.once, required this.until});

  /// 只放开一张（截完一张就结束）
  final bool once;

  /// 到这时结束
  final DateTime until;
}

enum ScreenshotChoice { once, fiveMinutes }

/// 询问的结果
enum AllowOutcome {
  allowed,
  canceled,

  /// 手机没有设锁屏密码，也没有录指纹：验证不了，不放开
  noCredentials,

  /// 错的次数太多、别的错误
  failed,
}

@immutable
class PrivateWindowState {
  const PrivateWindowState({this.covered = false, this.allowance, this.asking = false});

  /// 离开了前台（或者刚回来、还没判断完）：私密页面盖着
  final bool covered;

  /// 放开着截屏
  final ScreenshotAllowance? allowance;

  /// 用户在私密页面上截了屏，该问要不要放开（界面看到就弹询问）
  final bool asking;

  PrivateWindowState copyWith({
    bool? covered,
    ScreenshotAllowance? allowance,
    bool clearAllowance = false,
    bool? asking,
  }) => PrivateWindowState(
    covered: covered ?? this.covered,
    allowance: clearAllowance ? null : allowance ?? this.allowance,
    asking: asking ?? this.asking,
  );
}

@Riverpod(keepAlive: true)
class PrivateWindow extends _$PrivateWindow {
  /// 「允许一次」最长放开这么久
  static const onceLimit = Duration(minutes: 1);

  /// 「5 分钟」
  static const longLimit = Duration(minutes: 5);

  Timer? _end;

  /// 盖上、回来的次数：回来判断的期间又离开了，判断完不揭开
  int _round = 0;

  /// 上一次设下的（没变不再设）
  bool? _secure;
  bool? _recents;

  AppLifecycleState? _lifecycle;

  @override
  PrivateWindowState build() {
    final platform = ref.watch(windowPlatformProvider);
    final captures = platform.screenCaptured.listen((_) => _captured());
    ref.listen(vaultScreenProvider.select((s) => s.guarded), (_, _) => _apply());
    ref.listen(appLockProvider.select((s) => s.enabled), (_, _) => _apply());
    // 私密笔记本上锁：放开的截屏立刻结束
    ref.listen(vaultUnlockedProvider, (was, unlocked) {
      if (was == true && !unlocked) end();
    });
    ref.onDispose(() {
      unawaited(captures.cancel());
      _end?.cancel();
    });
    // 刚启动：最近任务里的缩略图按应用锁设一次（截屏保护在平台那边默认是关的）
    Future.microtask(() {
      if (ref.mounted) _apply();
    });
    return const PrivateWindowState();
  }

  bool get _onVault => ref.read(vaultScreenProvider).guarded;

  /// 照现在的状态设窗口：显示着私密页面、没放开截屏时开着截屏保护；开着应用锁、放开截屏期间关掉最近任务里的缩略图
  void _apply() {
    final platform = ref.read(windowPlatformProvider);
    final secure = _onVault && state.allowance == null;
    final recents = !(ref.read(appLockProvider).enabled || state.allowance != null);
    if (secure != _secure) {
      _secure = secure;
      unawaited(_quietly(() => platform.setSecure(secure)));
    }
    if (recents != _recents) {
      _recents = recents;
      unawaited(_quietly(() => platform.setRecentsScreenshotEnabled(recents)));
    }
  }

  static Future<void> _quietly(Future<void> Function() action) async {
    try {
      await action();
    } catch (_) {}
  }

  // ---------------------------------------------------------------- 离开前台时盖一层

  /// 生命周期变了（VaultGuardView 转过来）
  void lifecycleChanged(AppLifecycleState next) {
    _lifecycle = next;
    switch (next) {
      case AppLifecycleState.resumed:
        // 后台的定时器不一定走：放开截屏的时间到了就结束
        if (state.allowance case final allowance? when !clock.now().isBefore(allowance.until)) end();
        if (!state.covered) return;
        unawaited(_uncoverWhenJudged(++_round));
      case AppLifecycleState.inactive:
        _coverIfInactive();
      case AppLifecycleState.hidden || AppLifecycleState.paused || AppLifecycleState.detached:
        if (_onVault) _cover();
    }
  }

  /// 失去焦点（inactive）时盖上：在私密页面上、没放开截屏、不是 App 自己打开的系统界面
  void _coverIfInactive() {
    if (_lifecycle != AppLifecycleState.inactive || !_onVault || state.allowance != null) return;
    if (ref.read(appLockProvider.notifier).inSystemFlow) return;
    _cover();
  }

  void _cover() {
    _round++;
    if (!state.covered) state = state.copyWith(covered: true);
  }

  /// 回到前台：排着的息屏通知先送到，正在上锁的等它做完（页面回到解锁页），再揭开
  Future<void> _uncoverWhenJudged(int round) async {
    await ref.read(windowPlatformProvider).flush();
    if (!ref.mounted || round != _round) return;
    await ref.read(vaultSessionProvider.notifier).settled;
    if (!ref.mounted || round != _round) return;
    state = state.copyWith(covered: false);
  }

  // ---------------------------------------------------------------- 截屏前先询问

  void _captured() {
    if (state.allowance case final allowance?) {
      // 「允许一次」：放开之后截的这一张截完了
      if (allowance.once) end();
      return;
    }
    // 盖着时（截屏的预览让 App 失去了焦点）照样问：询问画在遮罩上面。进入前的无障碍检查问着时不问（截的是那个提示）
    if (!ref.read(vaultScreenProvider).visible || state.asking || ref.read(a11yGateProvider).covering) return;
    state = state.copyWith(asking: true);
  }

  /// 回答截屏的询问（[choice] 为 null 是取消）。允许要先验证指纹或锁屏密码
  Future<AllowOutcome> answer(ScreenshotChoice? choice, AuthTexts texts) async {
    state = state.copyWith(asking: false);
    if (choice == null) return AllowOutcome.canceled;
    final auth = ref.read(deviceAuthProvider);
    final outcome = await ref.read(appLockProvider.notifier).whileAway(() => auth.authenticate(texts));
    if (!ref.mounted) return AllowOutcome.canceled;
    switch (outcome) {
      case AuthOutcome.ok:
        _start(choice);
        return AllowOutcome.allowed;
      case AuthOutcome.canceled:
        return AllowOutcome.canceled;
      case AuthOutcome.noCredentials:
        return AllowOutcome.noCredentials;
      case AuthOutcome.lockedOut || AuthOutcome.failed:
        return AllowOutcome.failed;
    }
  }

  void _start(ScreenshotChoice choice) {
    final once = choice == ScreenshotChoice.once;
    final limit = once ? onceLimit : longLimit;
    _end?.cancel();
    _end = Timer(limit, end);
    state = state.copyWith(
      allowance: ScreenshotAllowance(once: once, until: clock.now().add(limit)),
    );
    _apply();
    // 放开期间到 inactive 不盖：还停在 inactive（截屏的预览开着）就揭开
    if (state.covered && _lifecycle == AppLifecycleState.inactive) {
      _round++;
      state = state.copyWith(covered: false);
    }
  }

  /// 结束放开截屏：提前结束、到时间、「允许一次」截完了、上锁
  void end() {
    _end?.cancel();
    _end = null;
    if (state.allowance == null) return;
    state = state.copyWith(clearAllowance: true);
    _apply();
    // 还在 inactive（「允许一次」截完那一张，截屏的预览开着）：恢复保护，马上盖上
    _coverIfInactive();
  }
}
