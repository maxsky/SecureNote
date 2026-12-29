// 进入私密笔记本前检查无障碍服务（M11 阶段 7，docs/15-mobile-client.md 第 6.3 节，2026-11-30 定的规则）：
//
// - 进入私密页面（[VaultScreen]）时，开着任何一个没同意过的无障碍服务就先盖住内容，问：继续、去关闭、取消。读屏也问。
// - 有冒充辅助工具的服务（a11y_trust.dart）时不给「继续」，只有「查看这个 App」、去关闭、取消。
// - 选「继续」之后，开着的服务里只要有一个不是可信的辅助工具，就再验证一次：指纹只认生物识别，按钮是「改用二级密码」。
//   私密笔记本、验证码器都锁着（或者还没创建）时不另外验证：解锁（创建）就是这一步，解锁页、创建向导上同样写出开着
//   哪些服务。只有验证码器解锁着时没有二级密码可以改用：指纹没过就把验证码器锁上，再解锁就是这一步（安全审查 A-2）。
// - 同意只管这一次进入：到私密笔记本或验证码器上锁为止（D43，阶段 7 实施中定的）。这期间在标签之间切换不再问；又开了新的
//   服务，先盖住再问一次（Android 13 起服务有增减时有通知，更早的系统在回到前台时再查）。
// - 「去关闭」打开系统的无障碍设置，「查看这个 App」打开它的应用信息页；回来时重新检查，没有服务了就直接进入。
// - 「取消」回到进入之前的地方。
// - Android 14 起私密页面同时标为无障碍敏感：选了「继续」之后，没有声明为辅助工具的服务仍然读不到内容、收不到打的字。
import 'dart:async';

import 'package:flutter/foundation.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:riverpod_annotation/riverpod_annotation.dart';

import '../../core/platform/accessibility.dart';
import '../../core/platform/device_auth.dart';
import '../../core/router/route_matches.dart';
import '../../core/router/router.dart';
import '../lock/app_lock.dart';
import '../otp/otp_session.dart';
import 'a11y_trust.dart';
import 'vault_screen.dart';
import 'vault_session.dart';

part 'a11y_gate.g.dart';

enum A11yGateStep {
  /// 不用问：不在私密页面，或者开着的服务都同意过了
  open,

  /// 正在读开着的服务（盖着内容）
  checking,

  /// 问着：继续、去关闭、取消
  asking,

  /// 选了「继续」，正在验证（指纹框，或者二级密码框）
  verifying,

  /// 去了系统设置（关掉服务、查看 App），等回来再查
  away,

  /// 点了「取消」，正在离开私密页面
  leaving,
}

@immutable
class A11yGateState {
  const A11yGateState({this.services = const [], this.step = A11yGateStep.open, this.password = false});

  /// 开着的无障碍服务（最近一次读到的）。解锁页、创建向导上的提示也看它
  final List<A11yService> services;

  final A11yGateStep step;

  /// 验证改用二级密码：密码框开着
  final bool password;

  /// 盖着私密页面的内容
  bool get covering => step != A11yGateStep.open;

  /// 冒充辅助工具的服务
  List<A11yService> get impostors => services.where(impostor).toList();

  A11yGateState copyWith({List<A11yService>? services, A11yGateStep? step, bool? password}) =>
      A11yGateState(services: services ?? this.services, step: step ?? this.step, password: password ?? this.password);
}

@Riverpod(keepAlive: true)
class A11yGate extends _$A11yGate {
  /// 这一次进入同意过的服务（私密笔记本上锁时清掉）
  final _accepted = <String>{};

  /// 进入的轮次：离开私密页面、点了「取消」时加一，进行中的验证作废
  int _epoch = 0;

  /// 读服务的次数：只用最后一次读到的
  int _reads = 0;

  /// 上一次标为无障碍敏感的结果（Android 14 起；更早的系统是 null）。集成测试看它
  bool? sensitive;

  @override
  A11yGateState build() {
    final platform = ref.watch(accessibilityPlatformProvider);
    final changes = platform.changes.listen((_) => unawaited(_check()));
    ref.onDispose(() => unawaited(changes.cancel()));
    ref.listen(vaultScreenProvider.select((s) => s.visible), (_, visible) {
      if (visible) {
        unawaited(_check());
      } else {
        _epoch++;
        state = state.copyWith(step: A11yGateStep.open, password: false);
      }
    });
    ref.listen(vaultScreenProvider.select((s) => s.guarded), (_, guarded) => unawaited(_mark(guarded)));
    // 私密笔记本、验证码器上锁：这一次进入结束了，下次进入再问
    ref.listen(vaultUnlockedProvider, (was, unlocked) {
      if (was == true && !unlocked) _accepted.clear();
    });
    ref.listen(otpSessionProvider.select((s) => s.phase == OtpPhase.unlocked), (was, unlocked) {
      if (was == true && !unlocked) _accepted.clear();
    });
    // 先读一次：解锁页上的提示要用
    Future.microtask(_check);
    return const A11yGateState();
  }

  bool get _visible => ref.read(vaultScreenProvider).visible;

  Future<void> _mark(bool guarded) async {
    try {
      sensitive = await ref.read(accessibilityPlatformProvider).setSensitive(guarded);
    } catch (_) {}
  }

  Future<List<A11yService>?> _read() async {
    try {
      return await ref.read(accessibilityPlatformProvider).services();
    } catch (_) {
      return null;
    }
  }

  /// 读一遍开着的服务。在私密页面上、有没同意过的就盖住内容问
  Future<void> _check() async {
    if (!ref.mounted) return;
    final read = ++_reads;
    final epoch = _epoch;
    final visible = _visible;
    // 按上次读到的先盖上，读完再定（读的这一下内容不露出来）
    if (visible &&
        state.step == A11yGateStep.open &&
        state.services.any((service) => !_accepted.contains(service.id))) {
      state = state.copyWith(step: A11yGateStep.checking);
    }
    final services = await _read();
    if (!ref.mounted || read != _reads || epoch != _epoch) return;
    if (services == null) {
      // 读不到（部件测试之外不该发生）：不拦着
      if (state.step == A11yGateStep.checking) state = state.copyWith(step: A11yGateStep.open);
      return;
    }
    if (!_visible) {
      state = A11yGateState(services: services);
      return;
    }
    // 正在验证、正在离开时只更新名单
    if (state.step == A11yGateStep.verifying || state.step == A11yGateStep.leaving) {
      state = state.copyWith(services: services);
      return;
    }
    final pending = services.any((service) => !_accepted.contains(service.id));
    state = A11yGateState(services: services, step: pending ? A11yGateStep.asking : A11yGateStep.open);
  }

  /// 回到前台：服务可能在系统设置里开关过（Android 12 及更早的系统不一定有通知），再查一遍
  void resumed() => unawaited(_check());

  /// 选了「继续」。私密笔记本或验证码器解锁着、开着的服务里有不是可信的辅助工具时，先验证指纹；没有指纹、点了
  /// 「改用二级密码」时换成二级密码框（[submitPassword]）。只有验证码器解锁着时没有二级密码：把它锁上（再解锁要验证）
  Future<void> proceed(AuthTexts texts) async {
    if (state.step != A11yGateStep.asking || state.impostors.isNotEmpty) return;
    final services = state.services;
    final vaultUnlocked = ref.read(vaultUnlockedProvider);
    final otpUnlocked = ref.read(otpSessionProvider).phase == OtpPhase.unlocked;
    if (!(vaultUnlocked || otpUnlocked) || !needsVerification(services)) {
      _pass(services);
      return;
    }
    final epoch = _epoch;
    state = state.copyWith(step: A11yGateStep.verifying);
    final auth = ref.read(deviceAuthProvider);
    var outcome = AuthOutcome.noCredentials;
    if (await auth.hasBiometrics()) {
      outcome = await ref.read(appLockProvider.notifier).whileAway(() => auth.verifyBiometric(texts));
    }
    if (!ref.mounted || epoch != _epoch || state.step != A11yGateStep.verifying) return;
    if (outcome == AuthOutcome.ok) {
      _pass(services);
    } else if (ref.read(vaultUnlockedProvider)) {
      state = state.copyWith(password: true);
    } else {
      // 只有验证码器解锁着：上锁，解锁页上用系统的验证框（解锁就是验证）
      await ref.read(otpSessionProvider.notifier).lock(OtpLockReason.manual);
      if (!ref.mounted || epoch != _epoch || state.step != A11yGateStep.verifying) return;
      _pass(services);
    }
  }

  /// 二级密码框里点了「确定」：核对二级密码（要联网，计入解锁的失败次数，和修改二级密码时的核对一样）。
  /// 不对、连不上时抛出，密码框留着
  Future<void> submitPassword(String password) async {
    if (state.step != A11yGateStep.verifying) return;
    final epoch = _epoch;
    final services = state.services;
    await ref.read(vaultSessionProvider.notifier).verifyPassword(password);
    if (!ref.mounted || epoch != _epoch || state.step != A11yGateStep.verifying) return;
    _pass(services);
  }

  /// 同意 [accepted] 里的服务。验证的期间又开了新的服务（名单在这期间更新过）：接着问
  void _pass(List<A11yService> accepted) {
    _accepted.addAll(accepted.map((service) => service.id));
    final services = state.services;
    final pending = services.any((service) => !_accepted.contains(service.id));
    state = A11yGateState(services: services, step: pending ? A11yGateStep.asking : A11yGateStep.open);
  }

  /// 「去关闭」：打开系统的无障碍设置，回来时再查
  Future<void> openSettings() async {
    state = state.copyWith(step: A11yGateStep.away);
    if (!await ref.read(accessibilityPlatformProvider).openSettings()) unawaited(_check());
  }

  /// 「查看这个 App」：打开冒充的服务所属 App 的应用信息页（方便卸载），回来时再查
  Future<void> openAppDetails() async {
    final package = state.impostors.map((service) => service.package).nonNulls.firstOrNull;
    if (package == null) return;
    state = state.copyWith(step: A11yGateStep.away);
    if (!await ref.read(accessibilityPlatformProvider).openAppDetails(package)) unawaited(_check());
  }

  /// 「取消」（或者按了返回键）：不进去了，回到进入之前的地方。内容一直盖着，直到离开私密页面。
  /// 私密笔记本在「笔记」标签里、首页的下一层（D53）：回到笔记首页。回到别的标签的话「笔记」标签里还开着它，
  /// 切回「笔记」又进了私密笔记本、又问，回不到首页
  void cancel() {
    if (!state.covering) return;
    _epoch++;
    state = state.copyWith(step: A11yGateStep.leaving, password: false);
    final router = ref.read(routerProvider);
    final notebook = anyRouteMatch(router.routerDelegate.currentConfiguration, isVaultNotebookPath);
    router.go(notebook ? '/' : (ref.read(vaultScreenProvider).outside ?? '/'));
  }
}
