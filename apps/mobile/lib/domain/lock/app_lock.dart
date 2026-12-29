// 应用锁（docs/15-mobile-client.md 第 6 节）：整个 App 一个，默认关。打开后，离开 App 超过设定的时长（立即、1、5、15 分钟，
// 默认 1 分钟）再回来，要先验证指纹或手机的锁屏密码；App 刚启动时也要。只是界面上的门，本地库另有加密。
//
// - 离开按生命周期算：到了 hidden / paused（回桌面、切到别的 App、息屏）才算，拉下通知栏、系统弹窗这类 inactive 不算。
//   后台的定时器不一定走，所以回到前台时按离开了多久判断（第 6.2 节）。
// - 失去焦点（inactive）时先盖一层（只有锁的图标），回来没超时马上揭开，超时就换成锁屏。要在 inactive 时盖：到了 hidden，
//   Flutter 就不再画新的帧，盖不上了；这一层也让最近任务里的卡片、回来时的第一帧看不到笔记。App 自己打开的系统界面开着时不盖。
// - App 自己打开的系统界面（选图片、拍照、选文件、系统的分享面板、指纹框本身）开着时不算离开：从它关掉、人却还在别处时起算
//   （比如分享给了别的 App）。但实际离开超过 15 分钟（最长的那一档）一律要验证。
// - 开着应用锁时最近任务里不留 App 的缩略图（Android 13 起）：由 PrivateWindow 统一设（放开截屏期间也要关掉）。
import 'dart:async';

import 'package:clock/clock.dart';
import 'package:cupertino_ui/cupertino_ui.dart';
import 'package:riverpod_annotation/riverpod_annotation.dart';

import '../../core/platform/device_auth.dart';
import '../../core/theme/theme_providers.dart';

part 'app_lock.g.dart';

@immutable
class AppLockState {
  const AppLockState({
    required this.enabled,
    required this.after,
    this.locked = false,
    this.covered = false,
    this.unlocking = false,
    this.problem,
  });

  final bool enabled;

  /// 离开多久（秒）之后回来要验证
  final int after;

  /// 锁着：显示锁屏，验证之后才能用
  final bool locked;

  /// 离开了 App，还没回来判断：盖一层
  final bool covered;

  /// 指纹框开着
  final bool unlocking;

  /// 上一次解锁没成的原因（错的次数太多、别的错误），锁屏上写出来；取消了不算
  final AuthOutcome? problem;

  /// 界面被挡住了：锁着或者盖着
  bool get hidden => locked || covered;

  AppLockState copyWith({
    bool? locked,
    bool? covered,
    bool? unlocking,
    AuthOutcome? problem,
    bool clearProblem = false,
  }) => AppLockState(
    enabled: enabled,
    after: after,
    locked: locked ?? this.locked,
    covered: covered ?? this.covered,
    unlocking: unlocking ?? this.unlocking,
    problem: clearProblem ? null : problem ?? this.problem,
  );
}

@Riverpod(keepAlive: true)
class AppLock extends _$AppLock {
  /// 实际离开超过这么久，自己打开的系统界面开着也要验证（最长的那一档）
  static const flowLimit = Duration(minutes: 15);

  /// 从这时起算离开了多久（自己打开的系统界面开着的时间不算）
  DateTime? _leftAt;

  /// 实际离开的时间
  DateTime? _awayAt;

  /// 正开着的、App 自己打开的系统界面
  int _flows = 0;

  AppLifecycleState? _lifecycle;

  /// 回到前台（或者启动）时要自动弹一次指纹框。取消之后不再自动弹，点「解锁」再弹
  bool _promptPending = false;

  @override
  AppLockState build() {
    final settings = ref.watch(initialAppSettingsProvider);
    // 刚启动：开着应用锁就先锁上
    _promptPending = settings.appLock;
    return AppLockState(enabled: settings.appLock, after: settings.appLockAfter, locked: settings.appLock);
  }

  /// App 自己打开的系统界面（选文件、拍照、系统的分享面板、指纹框）正开着：这时到了后台不算离开（私密笔记本的自动上锁也看它）
  bool get inSystemFlow => _flows > 0;

  /// 刚挂上界面时的生命周期（不算一次变化）
  void initLifecycle(AppLifecycleState? lifecycle) => _lifecycle = lifecycle;

  /// 生命周期变了（AppLockGate 转过来）
  void lifecycleChanged(AppLifecycleState next) {
    _lifecycle = next;
    if (!state.enabled) return;
    final now = clock.now();
    switch (next) {
      case AppLifecycleState.hidden || AppLifecycleState.paused || AppLifecycleState.detached:
        if (state.locked) {
          // 锁着离开、再回来：再自动弹一次（指纹框本身打开的系统界面不算）
          if (_flows == 0) _promptPending = true;
          return;
        }
        _awayAt ??= now;
        if (_flows == 0) {
          _leftAt ??= now;
          if (!state.covered) state = state.copyWith(covered: true);
        }
      case AppLifecycleState.resumed:
        final awayAt = _awayAt;
        if (state.locked) return;
        if (awayAt == null) {
          // 只是失去了焦点（拉下通知栏、系统弹窗）
          if (state.covered) state = state.copyWith(covered: false);
          return;
        }
        final leftAt = _leftAt;
        final lock =
            (leftAt != null && now.difference(leftAt) >= Duration(seconds: state.after)) ||
            now.difference(awayAt) >= flowLimit;
        _leftAt = _awayAt = null;
        if (lock) {
          _promptPending = true;
          state = state.copyWith(locked: true, covered: false, clearProblem: true);
        } else if (state.covered) {
          state = state.copyWith(covered: false);
        }
      case AppLifecycleState.inactive:
        if (!state.locked && !state.covered && _flows == 0) state = state.copyWith(covered: true);
    }
  }

  /// App 自己打开的系统界面（选择器、分享面板、指纹框）：开着时离开 App 不算
  Future<T> whileAway<T>(Future<T> Function() action) async {
    _flows++;
    try {
      return await action();
    } finally {
      _flows--;
      if (_flows == 0 &&
          state.enabled &&
          !state.locked &&
          _awayAt != null &&
          _leftAt == null &&
          _lifecycle != AppLifecycleState.resumed) {
        // 关掉了，人却还在别的 App 里（比如分享给了别的 App）：从现在起算离开
        _leftAt = clock.now();
        state = state.copyWith(covered: true);
      }
    }
  }

  /// 该不该自动弹指纹框（取走这个标记）
  bool takePrompt() {
    if (!_promptPending || !state.locked || state.unlocking) return false;
    _promptPending = false;
    return true;
  }

  /// 解锁：弹指纹框。手机已经没有锁屏密码时（去掉锁屏密码本身要先验证）关掉应用锁、直接进去
  Future<AuthOutcome?> unlock(AuthTexts texts) async {
    if (!state.locked || state.unlocking) return null;
    _promptPending = false;
    state = state.copyWith(unlocking: true, clearProblem: true);
    final outcome = await whileAway(() => ref.read(deviceAuthProvider).authenticate(texts));
    switch (outcome) {
      case AuthOutcome.ok:
        _leftAt = _awayAt = null;
        state = state.copyWith(locked: false, covered: false, unlocking: false);
      case AuthOutcome.noCredentials:
        await _turnOff();
      case AuthOutcome.canceled:
        state = state.copyWith(unlocking: false);
      case AuthOutcome.lockedOut || AuthOutcome.failed:
        state = state.copyWith(unlocking: false, problem: outcome);
    }
    return outcome;
  }

  /// 打开应用锁：先验证一次，也确认这台手机能验证
  Future<AuthOutcome> enable(AuthTexts texts) async {
    final auth = ref.read(deviceAuthProvider);
    if (!await auth.available()) return AuthOutcome.noCredentials;
    final outcome = await whileAway(() => auth.authenticate(texts));
    if (outcome != AuthOutcome.ok) return outcome;
    await _save(enabled: true, after: state.after);
    state = AppLockState(enabled: true, after: state.after);
    return outcome;
  }

  /// 关掉应用锁：要先验证。手机已经没有锁屏密码时直接关
  Future<AuthOutcome> disable(AuthTexts texts) async {
    final outcome = await whileAway(() => ref.read(deviceAuthProvider).authenticate(texts));
    if (outcome == AuthOutcome.ok || outcome == AuthOutcome.noCredentials) {
      await _turnOff();
      return AuthOutcome.ok;
    }
    return outcome;
  }

  /// 改离开多久要验证：放宽（改长）要先验证，收紧不用
  Future<AuthOutcome> setAfter(int seconds, AuthTexts texts) async {
    if (seconds == state.after) return AuthOutcome.ok;
    if (seconds > state.after) {
      final outcome = await whileAway(() => ref.read(deviceAuthProvider).authenticate(texts));
      if (outcome != AuthOutcome.ok) return outcome;
    }
    await _save(enabled: state.enabled, after: seconds);
    state = AppLockState(enabled: state.enabled, after: seconds, locked: state.locked, covered: state.covered);
    return AuthOutcome.ok;
  }

  Future<void> _turnOff() async {
    _leftAt = _awayAt = null;
    _promptPending = false;
    await _save(enabled: false, after: state.after);
    state = AppLockState(enabled: false, after: state.after);
  }

  Future<void> _save({required bool enabled, required int after}) async {
    final store = ref.read(appSettingsStoreProvider);
    if (store == null) return;
    await store.save((await store.load()).copyWith(appLock: enabled, appLockAfter: after));
  }
}
