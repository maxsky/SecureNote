// 验证码器的状态（M13 阶段 6，docs/15-mobile-client.md 第 6.9 节，docs/20-otp-authenticator-plan.md 第 4 节）。
//
//   unknown ──读状态──▶ absent ──启用──▶ unlocked
//                  ├──▶ noDevice ──恢复密钥、旧手机扫码（阶段 8）──▶ unlocked
//                  └──▶ locked ──解锁──▶ unlocked ──上锁──▶ locked
//
// 根密钥只在 OTPWard 的锁定内存里。解锁：系统验证框（指纹、人脸或锁屏密码）→ Kotlin 用 Keystore 解开设备槽、直接交给
// OTPWard → 核对根签名公钥和服务端的一样 → 签服务端的挑战换解锁态（POST /otp/unlock）。离线时只在本机解锁，能看本地的
// 验证码，联网后再签。服务端的解锁态过期（10 分钟没有请求、满 1 小时）时，根密钥还在就悄悄再签一次。
//
// 上锁：OTPWard 清零根密钥和输入缓冲区，界面回到解锁页，告诉服务端（尽力而为）。离开 App、息屏之后按这台手机上的
// 「离开多久后上锁」锁（D55：立即、15 秒、30 秒、1 分钟、5 分钟，默认立即；时长内回来不用再验证，代价是这段时间里
// 根密钥还在锁定内存里）。验证码器自己打开的系统界面开着时离开最长等 15 分钟，关掉时人不在 App 里等 5 秒，去系统设置
// 开相机权限等 1 分钟，和设置的时长取较长的；息屏不看这些宽限。解锁满 1 小时锁，会话失效、切换实例时锁。
// 别的页面打开的系统界面（笔记的分享、插图片）不算：那时离开照样按设置的时长锁。
// 和私密笔记本的计时、生命周期没有合在一起（D45）：时长、默认值各是各的，这边没有做到一半要一直用钥匙的操作。
import 'dart:async';
import 'dart:convert';
import 'dart:typed_data';

import 'package:clock/clock.dart';
import 'package:flutter/widgets.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:riverpod_annotation/riverpod_annotation.dart';
import 'package:sn_api/sn_api.dart';
import 'package:sn_crypto/sn_crypto.dart' show fromBase64Url, toBase64Url;
import 'package:sn_store/sn_store.dart';

import '../../core/platform/otp_platform.dart';
import '../../core/platform/window_guard.dart';
import '../../core/theme/theme_providers.dart';
import '../auth/reauth.dart';
import '../editor/editor_providers.dart' show syncStateRowProvider;
import '../instances/instance_api.dart';
import '../instances/instances_controller.dart';
import '../lock/app_lock.dart';
import '../sync/sync_controller.dart';
import 'otp_device.dart';
import 'otp_time.dart';
import 'otp_ward.dart';

part 'otp_session.g.dart';

enum OtpPhase {
  /// 还没读过状态（或者读不到，本机也没有设备槽）
  unknown,

  /// 实例不支持验证码器（版本旧），或者这个平台还没做：不显示入口
  unsupported,

  /// 服务端没有启用
  absent,

  /// 服务端启用了，这台手机没有能用的设备槽（在别处启用的、这台的失效了）
  noDevice,

  /// 有设备槽，根密钥不在
  locked,

  /// 根密钥在 OTPWard 里
  unlocked,
}

/// 为什么上了锁。解锁页上写出来
enum OtpLockReason { manual, background, screenOff, expired, session, server }

/// 要告诉主人的问题
enum OtpProblem {
  /// 手机没设锁屏：不能启用，解不开
  noLockScreen,

  /// 设备槽的密钥失效了（去掉过锁屏、手机重置过）：用恢复密钥或旧手机
  invalidated,

  /// 服务端的验证码器换过了（别处停用后重新启用、重置过）：本机的设备槽和数据是旧的那个的
  replaced,

  /// 别的手机换过恢复密钥（根密钥一起换了，06 第 9.10 节）：还是同一个验证码器，这台手机要用新的恢复密钥或扫码重新设置
  rekeyed,

  /// 锁定内存用不了（系统不让锁）
  ward,

  /// 连不上：只在本机解锁，同步等联网
  offline,
}

/// 写加密备份时，服务端给的恢复密钥槽没有根密钥的签名、或者签名核对不过（docs/06-crypto-spec.md 第 9.8 节）：不写
class OtpSlotUnverifiedException implements Exception {
  const OtpSlotUnverifiedException();

  @override
  String toString() => 'OtpSlotUnverifiedException';
}

class OtpException implements Exception {
  const OtpException(this.problem, [this.cause]);

  final OtpProblem problem;
  final Object? cause;

  @override
  String toString() => 'OtpException(${problem.name}, $cause)';
}

/// 用恢复密钥找回时的问题
enum OtpRecoveryError {
  /// 不是恢复密钥：长度、字符或校验和不对（输入留着，可以改）
  malformed,

  /// 校验和是私密笔记本恢复密钥的算法：多半输成了私密笔记本的恢复密钥（docs/06-crypto-spec.md 第 9.10 节）
  vaultKey,

  /// 格式对，但不是这个验证码器的恢复密钥（服务端验签没过，计入失败锁定）
  wrong,

  /// 恢复密钥槽解不开、或者解出的根密钥和服务端登记的不一致（服务端的数据被换过）
  mismatch,
}

class OtpRecoveryException implements Exception {
  const OtpRecoveryException(this.error);

  final OtpRecoveryError error;

  @override
  String toString() => 'OtpRecoveryException(${error.name})';
}

/// 正在启用：根密钥已经在 OTPWard 里，恢复密钥等着显示、核对，公钥和恢复密钥槽等着上传
class OtpEnabling {
  const OtpEnabling({required this.instanceId, required this.otpId, required this.keys});

  final String instanceId;
  final String otpId;
  final OtpWardEnabled keys;
}

class OtpSessionState {
  const OtpSessionState({
    this.phase = OtpPhase.unknown,
    this.info,
    this.slot,
    this.otpId,
    this.unlockedAt,
    this.serverUnlocked = false,
    this.lockReason,
    this.problem,
    this.enabling,
  });

  final OtpPhase phase;

  /// 服务端的验证码器（GET /otp）；没读到时为 null
  final OtpInfo? info;

  /// 这台手机的设备槽
  final OtpDeviceSlot? slot;

  /// 解锁着的那个验证码器
  final String? otpId;
  final DateTime? unlockedAt;

  /// 服务端处于解锁态（签过挑战）。离线解锁时为假
  final bool serverUnlocked;
  final OtpLockReason? lockReason;
  final OtpProblem? problem;
  final OtpEnabling? enabling;

  OtpSessionState copyWith({
    OtpPhase? phase,
    OtpInfo? info,
    bool clearInfo = false,
    OtpDeviceSlot? slot,
    bool clearSlot = false,
    String? otpId,
    DateTime? unlockedAt,
    bool clearUnlocked = false,
    bool? serverUnlocked,
    OtpLockReason? lockReason,
    bool clearLockReason = false,
    OtpProblem? problem,
    bool clearProblem = false,
    OtpEnabling? enabling,
    bool clearEnabling = false,
  }) => OtpSessionState(
    phase: phase ?? this.phase,
    info: clearInfo ? null : info ?? this.info,
    slot: clearSlot ? null : slot ?? this.slot,
    otpId: clearUnlocked ? null : otpId ?? this.otpId,
    unlockedAt: clearUnlocked ? null : unlockedAt ?? this.unlockedAt,
    serverUnlocked: clearUnlocked ? false : serverUnlocked ?? this.serverUnlocked,
    lockReason: clearLockReason ? null : lockReason ?? this.lockReason,
    problem: clearProblem ? null : problem ?? this.problem,
    enabling: clearEnabling ? null : enabling ?? this.enabling,
  );
}

@Riverpod(keepAlive: true)
class OtpSession extends _$OtpSession {
  /// 解锁满这么久就上锁，和服务端解锁态的绝对上限一样
  static const maxUnlocked = Duration(hours: 1);

  /// 验证码器自己打开的系统界面（选文件、验证框）开着时，最长等这么久
  static const flowLimit = Duration(minutes: 15);

  /// 系统界面关掉时 App 还在后台：等这么久没回来就锁。关掉和回到前台谁先到不一定：Android 10 用锁屏密码验证时，
  /// 系统另开的输锁屏密码界面关掉后验证结果先到，App 回到前台要晚一点，慢的手机上超过 1 秒（模拟器上实测过 1 秒
  /// 不够，会把刚解开的又锁上）
  static const returnWindow = Duration(seconds: 5);

  /// 去系统设置打开相机权限（扫码页）：离开这么久才锁（2026-12-11 定的）
  static const settingsGrace = Duration(minutes: 1);

  /// 宽限只给紧接着的那一次离开：打算离开之后这么久还没离开就作废
  static const _graceWindow = Duration(seconds: 10);

  Timer? _expiry;
  Timer? _away;
  DateTime? _hiddenAt;

  /// 排着的自动上锁（离开 App、息屏之后）：什么时候锁、按什么原因。在后台时计时器可能不走（进程被冻住），
  /// 回到前台时按它补上
  DateTime? _lockAt;
  OtpLockReason? _lockAtReason;

  /// 最近一次息屏的时间（解锁的途中息屏了，解开之后按它算）
  DateTime? _screenOffAt;

  /// 最近一次离开 App、回到 App 的时间（回到前台之后才送到的息屏通知，按它们判断）
  DateTime? _leftAt;
  DateTime? _backAt;

  /// 下一次离开的宽限（[allowBriefAbsence]）和给出的时间
  Duration? _grace;
  DateTime? _graceAt;
  AppLifecycleListener? _lifecycle;

  /// App 在后台（hidden 到再显示之间）
  bool _background = false;

  /// 正开着的、验证码器自己打开的系统界面（[whileAway]）
  int _flows = 0;

  /// 正在用恢复密钥找回：恢复密钥在 OTPWard 里（[recover] 从读进输入到解开恢复密钥槽之间）
  bool _recovering = false;
  Future<void>? _unlocking;
  Future<void>? _renewing;
  DateTime? _renewedAt;

  /// 息屏的次数；解锁开始时的次数。解锁的这一会儿息屏了，解开之后马上锁上
  int _screenOffs = 0;
  int? _unlockFrom;

  /// 进后台之后这么久之内收到息屏的通知，算作是息屏让 App 进的后台
  static const _screenOffAfterHide = Duration(seconds: 2);

  /// 该自动弹一次验证框了（解锁页看得见时取走）：刚启动、切到「验证码」标签、自动上锁之后回来
  bool _promptPending = true;

  @override
  OtpSessionState build() {
    final currentId = ref.watch(instancesProvider.select((s) => s.currentId));
    ref.listen(instancesProvider.select((s) => s.current?.needsLogin ?? false), (_, needsLogin) {
      if (needsLogin) unawaited(lock(OtpLockReason.session));
    });
    // 第一次核对 meta 之后才知道实例支不支持
    ref.listen(syncStateRowProvider.select((s) => s.value?.otpCapable), (previous, capable) {
      if (capable != previous && state.phase != OtpPhase.unlocked) unawaited(refresh());
    });
    _lifecycle ??= AppLifecycleListener(onHide: _hidden, onShow: _shown);
    final screenOff = ref.read(windowPlatformProvider).screenOff.listen((_) {
      _screenOffs++;
      final now = clock.now();
      _screenOffAt = now;
      if (state.phase == OtpPhase.unlocked) {
        _screenTurnedOff(now);
        return;
      }
      dropPending();
      // 息屏时系统先让 App 进后台（那一刻已经按「离开了 App」锁上），息屏的通知紧跟着才到：原因改成息屏
      final hiddenAt = _hiddenAt;
      if (state.lockReason == OtpLockReason.background &&
          hiddenAt != null &&
          clock.now().difference(hiddenAt) < _screenOffAfterHide) {
        state = state.copyWith(lockReason: OtpLockReason.screenOff);
      }
    });
    ref.onDispose(() {
      unawaited(screenOff.cancel());
      // 切换了实例：上一个实例的根密钥不留着
      _stopTimers();
      _wipe();
      _lifecycle?.dispose();
      _lifecycle = null;
    });
    _wipe();
    _promptPending = true;
    if (currentId != null) Future.microtask(refresh);
    return const OtpSessionState();
  }

  OtpWardPort get _ward => ref.read(otpWardProvider);
  OtpPlatform get _platform => ref.read(otpPlatformProvider);
  InstanceApiCall get _api => ref.read(instanceApiProvider);

  String? get _instanceId => ref.read(instancesProvider).current?.id;

  void _wipe() {
    try {
      _ward.lock();
    } catch (_) {
      // 锁定内存没打开过
    }
  }

  /// 给同步引擎的：解锁着、服务端也处于解锁态时才有
  OtpCipher? get syncCipher {
    final otpId = state.otpId;
    if (state.phase != OtpPhase.unlocked || otpId == null) return null;
    return _ward.cipher(otpId);
  }

  // ---------------------------------------------------------------- 状态

  /// 读一次状态：实例支不支持、服务端启用没有、这台手机的设备槽。连不上时只看本机
  Future<void> refresh() async {
    final current = ref.read(instancesProvider).current;
    final id = current?.id;
    if (id == null) return;
    final slot = OtpDeviceSlot.tryParse(await ref.read(instanceSecretsProvider).readOtpDevice(id));
    if (!ref.mounted || _instanceId != id) return;
    bool? capable;
    try {
      final db = await ref.read(currentStoreProvider.future);
      capable = db == null ? null : (await db.readState()).otpCapable;
    } catch (_) {
      // 本地库打不开（手机锁着）：不知道
    }
    if (!ref.mounted || _instanceId != id) return;
    if (capable == false) {
      // 读的途中解锁了：根密钥不留
      if (state.phase == OtpPhase.unlocked) _drop(OtpLockReason.server);
      state = state.copyWith(phase: OtpPhase.unsupported, slot: slot, clearSlot: slot == null);
      return;
    }
    OtpStatus status;
    try {
      // 要重新登录时不问服务端，只看本机
      if (current!.needsLogin) throw const _NoSession();
      status = await _api((api) => api.otp.getOtp());
    } catch (error) {
      if (!ref.mounted || _instanceId != id) return;
      if (error case ApiException(code: 'unknown_endpoint')) {
        if (state.phase == OtpPhase.unlocked) _drop(OtpLockReason.server);
        state = state.copyWith(phase: OtpPhase.unsupported);
        return;
      }
      // 连不上：有设备槽就当上着锁（能离线解锁看本地的验证码）
      if (state.phase != OtpPhase.unlocked) {
        state = state.copyWith(
          phase: slot != null ? OtpPhase.locked : OtpPhase.unknown,
          slot: slot,
          clearSlot: slot == null,
        );
      }
      return;
    }
    if (!ref.mounted || _instanceId != id) return;
    _apply(status, slot);
  }

  void _apply(OtpStatus status, OtpDeviceSlot? slot) {
    final info = status.enabled ? status.otp : null;
    if (info == null) {
      if (state.phase == OtpPhase.unlocked) _drop(OtpLockReason.server);
      state = state.copyWith(
        phase: OtpPhase.absent,
        clearInfo: true,
        slot: slot,
        clearSlot: slot == null,
        clearProblem: true,
      );
      return;
    }
    final registered = fromBase64Url(info.rootPublicKey);
    if (state.phase == OtpPhase.unlocked) {
      if (state.otpId != info.otpId || !_rootIs(registered)) {
        _drop(OtpLockReason.server);
        state = state.copyWith(
          phase: OtpPhase.noDevice,
          info: info,
          problem: state.otpId == info.otpId ? OtpProblem.rekeyed : OtpProblem.replaced,
        );
        return;
      }
      state = state.copyWith(info: info);
      return;
    }
    if (slot == null || slot.otpId != info.otpId) {
      state = state.copyWith(
        phase: OtpPhase.noDevice,
        info: info,
        slot: slot,
        clearSlot: slot == null,
        problem: slot == null ? null : OtpProblem.replaced,
        // 刚因为钥匙失效删掉了设备槽：说明留着
        clearProblem: slot == null && state.problem != OtpProblem.invalidated,
      );
      return;
    }
    // 设备槽记着包的是哪一把根密钥：和服务端登记的不一样，别的手机换过恢复密钥，不用弹验证框
    if (slot.rootPublicKey case final mine? when !_same(mine, registered)) {
      state = state.copyWith(phase: OtpPhase.noDevice, info: info, slot: slot, problem: OtpProblem.rekeyed);
      return;
    }
    state = state.copyWith(
      phase: OtpPhase.locked,
      info: info,
      slot: slot,
      clearProblem: state.problem != OtpProblem.invalidated,
    );
  }

  /// 载入的根密钥是不是 [publicKey] 这一把（没载入时算是）
  bool _rootIs(Uint8List publicKey) {
    try {
      return !_ward.rootLoaded || _same(_ward.rootPublicKey(), publicKey);
    } on OtpWardException {
      return true;
    }
  }

  // ---------------------------------------------------------------- 启用

  /// 开始启用：查手机有没有锁屏，生成根密钥和恢复密钥（都在 OTPWard 里）。之后显示恢复密钥、核对，再 [finishEnabling]
  Future<OtpEnabling> startEnabling() async {
    final id = _instanceId;
    if (id == null) throw StateError('no instance');
    if (state.enabling case final enabling? when enabling.instanceId == id) return enabling;
    final availability = await _platform.availability();
    if (availability == OtpDeviceAvailability.noLockScreen) throw const OtpException(OtpProblem.noLockScreen);
    final otpId = newMutationId();
    final OtpWardEnabled keys;
    try {
      _ward.prepare();
      keys = _ward.enable(otpId);
    } on OtpWardException catch (error) {
      throw OtpException(OtpProblem.ward, error);
    }
    final enabling = OtpEnabling(instanceId: id, otpId: otpId, keys: keys);
    state = state.copyWith(enabling: enabling);
    return enabling;
  }

  /// 放弃启用：根密钥和恢复密钥都清零
  void cancelEnabling() {
    if (state.enabling == null) return;
    _wipe();
    state = state.copyWith(clearEnabling: true);
  }

  /// 恢复密钥核对过了：用 Keystore 包好根密钥存在本机，上传两把公钥（各签一次挑战）和恢复密钥槽。成功后解锁着
  Future<void> finishEnabling(OtpPromptText prompt) async {
    final enabling = state.enabling;
    if (enabling == null) throw StateError('not enabling');
    final id = enabling.instanceId;
    final sealed = await whileAway(() => _platform.seal(otpKeyAlias(id), otpDeviceAad(id, enabling.otpId), prompt));
    final slot = OtpDeviceSlot(
      otpId: enabling.otpId,
      sealed: sealed,
      strongBox: sealed.strongBox,
      recoverySlot: enabling.keys.recoverySlot,
      rootPublicKey: enabling.keys.rootPublicKey,
    );
    // 先存设备槽：上传失败时它只是一份没用的（服务端没启用，下次启用覆盖掉）；反过来的话，上传成功后 App 被结束，
    // 这台手机就只能用恢复密钥了
    await ref.read(instanceSecretsProvider).writeOtpDevice(id, slot.encode());
    final sentAt = DateTime.now().millisecondsSinceEpoch;
    final challenge = await _api((api) => api.otp.getOtpChallenge(purpose: GetOtpChallengePurpose.enable));
    // 顺带对时（otp_time.dart）；要等下面解锁之后再记，解锁会让对时从头开始
    final serverTime = challenge.serverTime;
    final offset = serverTime == null
        ? null
        : otpOffsetFrom(serverTime: serverTime, sentAt: sentAt, receivedAt: DateTime.now().millisecondsSinceEpoch);
    final signatures = _ward.signEnable(challenge.challenge);
    final keys = enabling.keys;
    final status = await _api(
      (api) => api.otp.enableOtp(
        body: OtpEnableRequest(
          otpId: enabling.otpId,
          rootPublicKey: toBase64Url(keys.rootPublicKey),
          recoveryPublicKey: toBase64Url(keys.recoveryPublicKey),
          recoverySlot: toBase64Url(keys.recoverySlot),
          // 新的根密钥给恢复密钥槽的签名：别的手机、网页写加密备份时用它核对服务端给的槽
          recoverySlotSignature: toBase64Url(keys.recoverySlotSignature),
          challenge: challenge.challenge,
          rootSignature: toBase64Url(signatures.root),
          recoverySignature: toBase64Url(signatures.recovery),
        ),
      ),
    );
    _ward.forgetRecoveryKey();
    final db = await ref.read(currentStoreProvider.future);
    await db?.resetOtp(enabling.otpId);
    if (!ref.mounted) return;
    // 启用的这个会话已经处于解锁态
    _unlocked(enabling.otpId, serverUnlocked: true);
    state = state.copyWith(info: status.otp, slot: slot, clearEnabling: true, clearProblem: true);
    // 上传的这一会儿离开了 App：解锁后照离开处理
    _settleAway();
    final time = ref.read(otpClockOffsetProvider.notifier);
    if (offset != null) {
      time.measured(offset);
    } else {
      time.unavailable();
    }
    unawaited(ref.read(syncControllerProvider.notifier).syncNow());
  }

  // ---------------------------------------------------------------- 恢复、换手机（阶段 8）

  /// 用恢复密钥找回（恢复密钥已经由 App 自带的键盘输进 OTPWard 的输入缓冲区）：签挑战取回恢复密钥槽，解开得到根密钥，
  /// 核对根签名公钥和服务端登记的一样，再在这台手机上存好、解锁（[adopt]）。
  /// 恢复密钥不对时抛 [OtpRecoveryException]；取消验证框时抛 [OtpKeyException]（这时根密钥还在，可以再 [adopt]）
  Future<void> recover(OtpPromptText prompt) async {
    final info = state.info;
    if (info == null) throw StateError('not enabled');
    try {
      _ward.prepare();
    } on OtpWardException catch (error) {
      throw OtpException(OtpProblem.ward, error);
    }
    try {
      _ward.recoveryEnter();
    } on OtpWardException catch (error) {
      if (error.isOtherSchemeRecoveryKey) throw const OtpRecoveryException(OtpRecoveryError.vaultKey);
      if (error.isBadRecoveryKey) throw const OtpRecoveryException(OtpRecoveryError.malformed);
      rethrow;
    }
    // 恢复密钥从输入缓冲区读进了 OTPWard（缓冲区清空了）：到解开恢复密钥槽为止，离开 App、息屏、出错都清零
    _recovering = true;
    final Uint8List slot;
    try {
      final challenge = await _api((api) => api.otp.getOtpChallenge(purpose: GetOtpChallengePurpose.recovery));
      final signature = _ward.signRecovery(info.otpId, challenge.challenge);
      final OtpRecoverySlot result;
      try {
        result = await _api(
          (api) => api.otp.recoverOtp(
            body: OtpSigned(challenge: challenge.challenge, signature: toBase64Url(signature)),
          ),
        );
      } on ApiException catch (error) {
        if (error.code == 'invalid_signature') throw const OtpRecoveryException(OtpRecoveryError.wrong);
        rethrow;
      }
      slot = fromBase64Url(result.recoverySlot);
      try {
        if (result.otpId != info.otpId) throw const OtpWardException('recovery_open', 25);
        _ward.recoveryOpen(result.otpId, slot, fromBase64Url(info.rootPublicKey));
      } on OtpWardException catch (error) {
        if (error.isLocked) rethrow;
        throw const OtpRecoveryException(OtpRecoveryError.mismatch);
      }
    } catch (_) {
      // 连不上、恢复密钥不对、对不上、途中离开了 App：恢复密钥不留，要重新输入
      _wipe();
      rethrow;
    } finally {
      _recovering = false;
    }
    _pendingRecoverySlot = slot;
    await savePending(prompt);
  }

  /// 用恢复密钥解开的恢复密钥槽，等根密钥存好时一起记进设备槽
  Uint8List? _pendingRecoverySlot;

  /// 找回、扫码收到的根密钥（已经在 OTPWard 里、核对过）存到这台手机上。验证框取消了可以再来；离开 App 时根密钥被清掉了
  /// 就只能从头来（[OtpWardException]，isLocked）
  Future<void> savePending(OtpPromptText prompt) async {
    final otpId = state.info?.otpId;
    if (otpId == null) throw StateError('not enabled');
    if (!_ward.rootLoaded) throw const OtpWardException('save', 6);
    await adopt(otpId, prompt, recoverySlot: _pendingRecoverySlot);
    _pendingRecoverySlot = null;
  }

  /// 根密钥已经在 OTPWard 里（用恢复密钥解开的、旧手机转来的，都核对过根签名公钥）：用这台手机的 Keystore 包好存下，
  /// 再签挑战解锁。本地的数据是别的验证码器的就清掉；是同一个的（钥匙失效了）留着，没推上去的改动照样推。
  /// [recoverySlot] 是这台手机核对过的恢复密钥槽（用恢复密钥解开过的），写加密备份时用
  Future<void> adopt(String otpId, OtpPromptText prompt, {Uint8List? recoverySlot}) async {
    final id = _instanceId;
    if (id == null) throw StateError('no instance');
    _unlockFrom = _screenOffs;
    final OtpSealed sealed;
    try {
      sealed = await whileAway(() => _platform.seal(otpKeyAlias(id), otpDeviceAad(id, otpId), prompt), settle: false);
    } catch (_) {
      // 验证框没过（离开 App 时系统会取消它），人又不在 App 里：还没存好的根密钥不留
      if (ref.mounted) _settleAway();
      rethrow;
    }
    final slot = OtpDeviceSlot(
      otpId: otpId,
      sealed: sealed,
      strongBox: sealed.strongBox,
      recoverySlot: recoverySlot,
      rootPublicKey: _ward.rootPublicKey(),
    );
    await ref.read(instanceSecretsProvider).writeOtpDevice(id, slot.encode());
    final db = await ref.read(currentStoreProvider.future);
    if (db != null && (await db.readState()).otpId != otpId) await db.resetOtp(otpId);
    if (!ref.mounted || _instanceId != id) {
      _wipe();
      return;
    }
    state = state.copyWith(slot: slot, clearProblem: true);
    _unlocked(otpId, serverUnlocked: false);
    if (!_settleScreenOff()) return;
    // 验证框通过的同时离开了 App
    _settleAway();
    await _serverUnlockOnce();
    _afterServerUnlock();
  }

  /// 恢复、扫码换过来的根密钥还没在这台手机上存好就不要了（离开 App、息屏、离开了那一页）：清零。输好的恢复密钥还在
  /// 等服务端时也清。[flows] 时没有根密钥也清（离开换手机、找回的那一页：等着的临时密钥、输了一半的恢复密钥都不留）
  void dropPending({bool flows = false}) {
    if (state.phase == OtpPhase.unlocked || state.enabling != null) return;
    if (flows || _recovering || _ward.rootLoaded) {
      _wipe();
      _pendingRecoverySlot = null;
    }
  }

  /// 写加密备份要用的恢复密钥槽：优先用这台手机核对过的那份；没有时（扫码换过来的手机）向服务端要槽和根密钥给它的签名
  /// （解锁时才给），用 OTPWard 核对。没有签名、核对不过时抛 [OtpSlotUnverifiedException]：服务端换了槽的话，
  /// 写出来的备份用恢复密钥打不开，或者能被换槽的人打开
  Future<Uint8List> backupRecoverySlot() async {
    if (state.slot?.recoverySlot case final slot?) return slot;
    final otpId = state.otpId;
    if (otpId == null || state.phase != OtpPhase.unlocked) throw StateError('locked');
    final status = await _api((api) => api.otp.getOtp());
    final text = status.recoverySlot;
    if (text == null) throw const OtpException(OtpProblem.offline);
    final signature = status.recoverySlotSignature;
    if (signature == null) throw const OtpSlotUnverifiedException();
    try {
      final slot = fromBase64Url(text);
      if (_ward.verifyRecoverySlot(otpId, slot, fromBase64Url(signature))) return slot;
    } on FormatException {
      // 不是 base64url：当作核对不过
    }
    throw const OtpSlotUnverifiedException();
  }

  /// 解锁后：服务端还没有恢复密钥槽的签名（启用得早），而这台手机的设备槽里有核对过的槽、并且和服务端的逐字节相同，
  /// 就签好补上（`POST /otp/recovery-slot-signature`）。只签自己核对过的槽，从不签服务端给的。失败不提示，下次解锁再试
  Future<void> _backfillSlotSignature() async {
    final otpId = state.otpId;
    final verified = state.slot?.recoverySlot;
    if (otpId == null || verified == null || state.phase != OtpPhase.unlocked) return;
    try {
      final status = await _api((api) => api.otp.getOtp());
      final text = status.recoverySlot;
      if (status.recoverySlotSignature != null || text == null) return;
      if (state.phase != OtpPhase.unlocked || state.otpId != otpId) return;
      if (!_same(fromBase64Url(text), verified)) return;
      final signature = _ward.signRecoverySlot(otpId, verified);
      await _api(
        (api) => api.otp.signOtpRecoverySlot(
          body: OtpRecoverySlotSignatureRequest(recoverySlotSignature: toBase64Url(signature)),
        ),
      );
    } catch (_) {
      // 连不上、上了锁、别处正好换了密钥（409 key_changed）：下次解锁再试
    }
  }

  /// 换密钥在服务端生效、OTPWard 换成了新的根密钥之后（otp_rekey.dart）：用 Keystore 重新包好新的根密钥，
  /// 设备槽里换上新的恢复密钥槽，状态里换上新的公钥。取消验证框时抛 [OtpKeyException]，可以再来
  Future<void> rekeyed(Uint8List recoverySlot, OtpPromptText prompt) async {
    final id = _instanceId;
    final otpId = state.otpId;
    if (id == null || otpId == null || state.phase != OtpPhase.unlocked) throw StateError('locked');
    final sealed = await whileAway(() => _platform.seal(otpKeyAlias(id), otpDeviceAad(id, otpId), prompt));
    final slot = OtpDeviceSlot(
      otpId: otpId,
      sealed: sealed,
      strongBox: sealed.strongBox,
      recoverySlot: recoverySlot,
      rootPublicKey: _ward.rootPublicKey(),
    );
    await ref.read(instanceSecretsProvider).writeOtpDevice(id, slot.encode());
    if (!ref.mounted) return;
    state = state.copyWith(slot: slot);
    try {
      final status = await _api((api) => api.otp.getOtp());
      if (status.otp case final info? when ref.mounted) state = state.copyWith(info: info);
    } catch (_) {
      // 下次读状态时再换
    }
  }

  // ---------------------------------------------------------------- 解锁

  /// 解锁页看得见时问一次：要不要自动弹验证框
  bool takePrompt() {
    final pending = _promptPending;
    _promptPending = false;
    return pending && state.phase == OtpPhase.locked && state.problem == null;
  }

  /// 切到「验证码」标签、点了「去解锁」：解锁页一显示就弹验证框
  void requestPrompt() => _promptPending = true;

  /// 用这台手机的设备槽解锁。取消验证框时抛出 [OtpKeyException]（canceled）
  Future<void> unlock(OtpPromptText prompt) => _unlocking ??= _unlock(prompt).whenComplete(() => _unlocking = null);

  Future<void> _unlock(OtpPromptText prompt) async {
    final id = _instanceId;
    final slot = state.slot;
    if (id == null || slot == null) throw StateError('no device slot');
    _unlockFrom = _screenOffs;
    try {
      _ward.prepare();
    } on OtpWardException catch (error) {
      throw OtpException(OtpProblem.ward, error);
    }
    try {
      await whileAway(
        () => _platform.open(otpKeyAlias(id), slot.sealed, otpDeviceAad(id, slot.otpId), prompt),
        settle: false,
      );
    } on OtpKeyException catch (error) {
      if (error.error == OtpKeyError.invalidated || error.error == OtpKeyError.notFound) {
        // 这把钥匙再也解不开这个设备槽（去掉过锁屏、手机重置过，或者验证通过了却解不开：D52 那台手机上 StrongBox 里的）：
        // 设备槽和钥匙都删掉，之后进来直接是「没有设备槽」，不再弹验证框白验证一次
        await dropOtpDevice(ref.read(instanceSecretsProvider), _platform, id);
        if (ref.mounted && _instanceId == id) {
          state = state.copyWith(phase: OtpPhase.noDevice, problem: OtpProblem.invalidated, clearSlot: true);
        }
        throw const OtpException(OtpProblem.invalidated);
      }
      if (error.error == OtpKeyError.noCredential) throw const OtpException(OtpProblem.noLockScreen);
      rethrow;
    }
    if (!ref.mounted || _instanceId != id) {
      _wipe();
      return;
    }
    // 解开的根密钥要和服务端登记的是同一把
    final info = state.info;
    if (info != null && !_same(_ward.rootPublicKey(), fromBase64Url(info.rootPublicKey))) {
      _wipe();
      // 同一个验证码器、根密钥不一样：别的手机换过恢复密钥
      final problem = info.otpId == slot.otpId ? OtpProblem.rekeyed : OtpProblem.replaced;
      state = state.copyWith(phase: OtpPhase.noDevice, problem: problem);
      throw OtpException(problem);
    }
    _unlocked(slot.otpId, serverUnlocked: false);
    if (!_settleScreenOff()) return;
    // 验证框通过的同时离开了 App（按了 Home）：照离开处理，不在后台解锁着
    _settleAway();
    await _serverUnlockOnce();
    _afterServerUnlock();
  }

  /// 解锁（服务端也解锁了）之后：同步一次，服务端没有恢复密钥槽的签名时补上
  void _afterServerUnlock() {
    if (state.phase != OtpPhase.unlocked) return;
    unawaited(ref.read(syncControllerProvider.notifier).syncNow());
    if (state.serverUnlocked) unawaited(_backfillSlotSignature());
  }

  void _unlocked(String otpId, {required bool serverUnlocked}) {
    final now = clock.now();
    // 每次解锁都重新和服务器对时（otp_time.dart），对上之前不算码
    ref.read(otpClockOffsetProvider.notifier).restart();
    state = state.copyWith(
      phase: OtpPhase.unlocked,
      otpId: otpId,
      unlockedAt: now,
      serverUnlocked: serverUnlocked,
      clearLockReason: true,
      clearProblem: true,
    );
    _renewedAt = serverUnlocked ? now : null;
    _expiry?.cancel();
    _expiry = Timer(maxUnlocked, () => unawaited(lock(OtpLockReason.expired)));
  }

  /// 签服务端的挑战，换这个会话的解锁态。连不上时只在本机解锁着
  Future<void> _serverUnlock() async {
    final otpId = state.otpId;
    if (otpId == null) return;
    final time = ref.read(otpClockOffsetProvider.notifier);
    try {
      final sentAt = DateTime.now().millisecondsSinceEpoch;
      final challenge = await _api((api) => api.otp.getOtpChallenge(purpose: GetOtpChallengePurpose.unlock));
      if (state.phase != OtpPhase.unlocked || state.otpId != otpId) return;
      // 顺带对时：验证码一开始就按服务器时间算（otp_time.dart）。和算码一样用 DateTime.now()，不用可以替换的 clock
      if (challenge.serverTime case final serverTime?) {
        time.measured(
          otpOffsetFrom(serverTime: serverTime, sentAt: sentAt, receivedAt: DateTime.now().millisecondsSinceEpoch),
        );
      } else {
        time.unavailable();
      }
      final signature = _ward.sign(OtpWardPurpose.unlock, otpId, challenge.challenge);
      await _api(
        (api) => api.otp.unlockOtp(
          body: OtpSigned(challenge: challenge.challenge, signature: toBase64Url(signature)),
        ),
      );
      _renewedAt = clock.now();
      if (state.phase == OtpPhase.unlocked && state.otpId == otpId) {
        state = state.copyWith(serverUnlocked: true, clearProblem: true);
      }
    } on ApiException catch (error) {
      if (!ref.mounted) return;
      time.unavailable();
      switch (error) {
        case ApiException(kind: ApiFailureKind.network):
          state = state.copyWith(serverUnlocked: false, problem: OtpProblem.offline);
        case ApiException(code: 'invalid_signature'):
          // 服务端登记的不是这把根密钥了：还是同一个验证码器就是别的手机换过恢复密钥，否则是换了一个
          _drop(OtpLockReason.server);
          state = state.copyWith(phase: OtpPhase.noDevice, problem: OtpProblem.replaced);
          try {
            final status = await _api((api) => api.otp.getOtp());
            if (ref.mounted && status.otp?.otpId == otpId) {
              state = state.copyWith(info: status.otp, problem: OtpProblem.rekeyed);
            }
          } catch (_) {
            // 读不到状态：照旧说换过了
          }
        case ApiException(status: 404, code: 'not_found'):
          _drop(OtpLockReason.server);
          state = state.copyWith(phase: OtpPhase.absent, clearInfo: true);
        default:
          state = state.copyWith(serverUnlocked: false);
      }
    } on OtpWardException {
      // 签名时根密钥已经被清零（正好上了锁）
    }
  }

  /// 签名解锁服务端，同时只有一次在路上（解锁之后的那一次、同步发现服务端锁着时补的那一次）
  Future<void> _serverUnlockOnce() => _renewing ??= _serverUnlock().whenComplete(() => _renewing = null);

  /// 同步发现服务端没有处于解锁态（过期了、在别处锁了）：根密钥还在就再签一次，刚签过又说没有就上锁。
  /// [since] 是这次同步发出的时间：本机刚解开时同步就开始了，签名解锁还在路上，服务端那时确实还锁着；这样的
  /// 回答等签名解锁做完、再同步一次就好，不算「刚签过又说没有」（慢的手机上这两个请求的先后不一定）
  void serverLocked({DateTime? since}) {
    if (state.phase != OtpPhase.unlocked) return;
    final renewedAt = _renewedAt;
    if (since != null && renewedAt != null && !since.isAfter(renewedAt)) {
      unawaited(ref.read(syncControllerProvider.notifier).syncNow());
      return;
    }
    if (renewedAt != null && clock.now().difference(renewedAt) < const Duration(seconds: 30)) {
      unawaited(lock(OtpLockReason.server));
      return;
    }
    // 过期了，或者签名解锁正在路上：再签一次（在路上的就等它），签好了再同步
    unawaited(
      _serverUnlockOnce().then((_) {
        if (ref.mounted && state.phase == OtpPhase.unlocked && state.serverUnlocked) {
          unawaited(ref.read(syncControllerProvider.notifier).syncNow());
        }
      }),
    );
  }

  /// 同步发现服务端没有启用（别处停用了）或者换了一个（本地的数据属于旧的那个）：上锁，重读状态
  void serverChanged() {
    if (state.phase == OtpPhase.unlocked) _drop(OtpLockReason.server);
    unawaited(refresh());
  }

  static bool _same(Uint8List a, Uint8List b) {
    if (a.length != b.length) return false;
    var diff = 0;
    for (var i = 0; i < a.length; i++) {
      diff |= a[i] ^ b[i];
    }
    return diff == 0;
  }

  // ---------------------------------------------------------------- 上锁

  /// 上锁：根密钥清零，回到解锁页，告诉服务端（尽力而为；服务端已经上锁、会话结束时不用）
  Future<void> lock(OtpLockReason reason) async {
    if (state.phase != OtpPhase.unlocked) {
      // 正在启用：离开、息屏不打断（这时还没有数据），切换实例、会话失效才放弃
      if (reason == OtpLockReason.session) cancelEnabling();
      return;
    }
    final serverUnlocked = state.serverUnlocked;
    _drop(reason);
    if (serverUnlocked && reason != OtpLockReason.server && reason != OtpLockReason.session) {
      try {
        await _api((api) => api.otp.lockOtp());
      } catch (_) {}
    }
  }

  /// 不告诉服务端，直接丢掉根密钥
  void _drop(OtpLockReason reason) {
    _stopTimers();
    _wipe();
    _promptPending = reason != OtpLockReason.manual && reason != OtpLockReason.server;
    state = state.copyWith(
      phase: state.slot == null ? OtpPhase.noDevice : OtpPhase.locked,
      lockReason: reason,
      clearUnlocked: true,
    );
  }

  void _stopTimers() {
    _expiry?.cancel();
    _expiry = null;
    _cancelLockLater();
  }

  // ---------------------------------------------------------------- 停用、重置

  /// 停用（解锁着才能做）：再次验证主密码、加根签名。服务端和本机的验证码器数据都删掉
  Future<void> disable({required Future<bool> Function() reauth}) async {
    final otpId = state.otpId;
    if (state.phase != OtpPhase.unlocked || otpId == null) throw StateError('locked');
    try {
      await withReauth(() async {
        final challenge = await _api((api) => api.otp.getOtpChallenge(purpose: GetOtpChallengePurpose.disable));
        final signature = _ward.sign(OtpWardPurpose.disable, otpId, challenge.challenge);
        await _api(
          (api) => api.otp.disableOtp(
            body: OtpSigned(challenge: challenge.challenge, signature: toBase64Url(signature)),
          ),
        );
      }, reauth);
    } on ApiException catch (error) {
      // 别处正好换了密钥、重置后又启用了（409）：什么都没删，重读状态
      if (error case ApiException(status: 409, code: 'conflict')) serverChanged();
      rethrow;
    }
    await _forgetLocal();
  }

  /// 全部丢失时的重置（不要签名）：再次验证主密码，服务端删掉全部数据，之后可以重新启用
  Future<void> reset({required Future<bool> Function() reauth}) async {
    try {
      await withReauth(() => _api((api) => api.otp.resetOtp()), reauth);
    } on ApiException catch (error) {
      // 别处正好换了密钥、重置后又启用了（409）：什么都没删，重读状态
      if (error case ApiException(status: 409, code: 'conflict')) unawaited(refresh());
      rethrow;
    }
    await _forgetLocal();
  }

  Future<void> _forgetLocal() async {
    final id = _instanceId;
    _stopTimers();
    _wipe();
    if (id != null) {
      await dropOtpDevice(ref.read(instanceSecretsProvider), _platform, id);
      final db = await ref.read(currentStoreProvider.future);
      await db?.resetOtp(null);
    }
    if (!ref.mounted) return;
    state = const OtpSessionState(phase: OtpPhase.absent);
  }

  // ---------------------------------------------------------------- 离开 App

  /// 验证码器自己打开的系统界面（选文件、选图片、验证框、相机权限框）：开着时离开 App 不按设置的时长锁（最长等
  /// [flowLimit]），应用锁也不算离开。关掉时人不在 App 里（比如选完文件按了 Home）就当离开了。别的页面打开的系统界面
  /// 不经过这里。[settle] 为假时由调用方之后自己调 [_settleAway]（解锁、存好根密钥的验证框：要等解锁做完再判断）
  Future<T> whileAway<T>(Future<T> Function() action, {bool settle = true}) async {
    _flows++;
    try {
      return await ref.read(appLockProvider.notifier).whileAway(action);
    } finally {
      _flows--;
      if (settle && ref.mounted) _settleAway();
    }
  }

  bool get _inSystemFlow => _flows > 0;

  /// 离开 App、息屏之后多久上锁（[OtpLockAfter]，这台手机上的设置）；为零时立即
  Duration get _lockAfter => Duration(seconds: ref.read(otpLockAfterProvider));

  static Duration _longest(Iterable<Duration> limits) => limits.reduce((a, b) => a > b ? a : b);

  /// 到 [at] 上锁。已经排着更早的就留着那个：离开、息屏只会让上锁提前，不会推后
  void _lockLater(DateTime at, OtpLockReason reason) {
    final current = _lockAt;
    if (current != null && !at.isBefore(current)) return;
    _away?.cancel();
    _lockAt = at;
    _lockAtReason = reason;
    final wait = at.difference(clock.now());
    _away = Timer(wait.isNegative ? Duration.zero : wait, () => unawaited(lock(_lockAtReason ?? reason)));
  }

  void _cancelLockLater() {
    _away?.cancel();
    _away = null;
    _lockAt = null;
    _lockAtReason = null;
  }

  /// 系统界面都关了，App 却还在后台：解锁着的 [returnWindow] 和设置的时长里较长的那个内没回来就锁；
  /// 没解锁的清掉还没存好的根密钥
  void _settleAway() {
    if (_inSystemFlow || !_background) return;
    if (state.phase != OtpPhase.unlocked) {
      dropPending();
      return;
    }
    _lockLater(clock.now().add(_longest([returnWindow, _lockAfter])), OtpLockReason.background);
  }

  /// 解锁着的时候息屏了：按设置的时长锁，为零时立即锁（验证码器自己打开的系统界面、去系统设置的宽限都不算）。
  /// 离开 App 的计时已经在走、到得更早的照旧；刚进后台就息屏的，是息屏让 App 进的后台，原因算息屏
  void _screenTurnedOff(DateTime at) {
    final after = _lockAfter;
    if (after == Duration.zero) {
      unawaited(lock(OtpLockReason.screenOff));
      return;
    }
    if (!_background) {
      // 在前台收到息屏的通知：息屏时系统先让 App 进后台，App 在后台被冻住时通知排着、回到前台才送到，息屏是在刚才
      // 离开的那段时间里。离开不到设置的时长就回来了，息屏也不到，不锁；离开得久（在宽限里）或者看不出来，马上锁
      final left = _leftAt;
      final back = _backAt;
      if (left != null && back != null && !back.isBefore(left) && back.difference(left) < after) return;
      unawaited(lock(OtpLockReason.screenOff));
      return;
    }
    final hiddenAt = _hiddenAt;
    if (_lockAt != null && hiddenAt != null && at.difference(hiddenAt) < _screenOffAfterHide) {
      _lockAtReason = OtpLockReason.screenOff;
    }
    _lockLater(at.add(after), OtpLockReason.screenOff);
  }

  /// 刚解开：解锁的这一会儿息屏了的，按息屏处理（时长为零时马上锁上）。还解锁着时返回真
  bool _settleScreenOff() {
    final from = _unlockFrom;
    _unlockFrom = null;
    if (from != null && from != _screenOffs) _screenTurnedOff(_screenOffAt ?? clock.now());
    return state.phase == OtpPhase.unlocked;
  }

  /// 紧接着要离开 App 一会儿（去系统设置打开相机权限）：这次离开 [grace] 和设置的时长里较长的那个之后才锁。
  /// 只管 10 秒内的那一次离开；回来时作废
  void allowBriefAbsence(Duration grace) {
    _grace = grace;
    _graceAt = clock.now();
  }

  void _hidden() {
    _background = true;
    _leftAt = clock.now();
    if (state.phase != OtpPhase.unlocked) {
      // 恢复、扫码换过来的根密钥还没存好就离开了 App（验证框除外）：清零
      if (!_inSystemFlow) dropPending();
      return;
    }
    final now = clock.now();
    _hiddenAt = now;
    final graceAt = _graceAt;
    final grace = graceAt != null && now.difference(graceAt) < _graceWindow ? _grace : null;
    _grace = null;
    _graceAt = null;
    // 设置的时长；验证码器自己打开的系统界面（选位置存文件、验证框）最长等 15 分钟；去系统设置等 1 分钟。取最长的
    final limit = _longest([_lockAfter, if (_inSystemFlow) flowLimit, ?grace]);
    if (limit == Duration.zero) {
      _cancelLockLater();
      unawaited(lock(OtpLockReason.background));
      return;
    }
    _lockLater(now.add(limit), OtpLockReason.background);
  }

  void _shown() {
    _background = false;
    _backAt = clock.now();
    final lockAt = _lockAt;
    final reason = _lockAtReason;
    _cancelLockLater();
    _hiddenAt = null;
    _grace = null;
    _graceAt = null;
    if (state.phase != OtpPhase.unlocked) {
      if (!_inSystemFlow) _promptPending = true;
      return;
    }
    final now = clock.now();
    final unlockedAt = state.unlockedAt;
    if (unlockedAt != null && now.difference(unlockedAt) >= maxUnlocked) {
      unawaited(lock(OtpLockReason.expired));
    } else if (lockAt != null && !now.isBefore(lockAt)) {
      // 在后台时计时器可能没走（进程被冻住），回来时按到点的时间补上
      unawaited(lock(reason ?? OtpLockReason.background));
    }
  }
}

/// 离开 App、息屏之后多久验证码器上锁（D55）：立即（默认）、15 秒、30 秒、1 分钟、5 分钟。设置 · 验证码器里改，
/// 存在这台手机上。不是立即时，这段时间里根密钥还在锁定内存里
@Riverpod(keepAlive: true)
class OtpLockAfter extends _$OtpLockAfter {
  @override
  int build() => ref.watch(initialAppSettingsProvider).otpLockAfter;

  Future<void> set(int seconds) async {
    state = seconds;
    final store = ref.read(appSettingsStoreProvider);
    if (store == null) return;
    await store.save((await store.load()).copyWith(otpLockAfter: seconds));
  }
}

class _NoSession implements Exception {
  const _NoSession();
}

/// 恢复密钥文件开头的说明（OTPWard 在后面接上恢复密钥）
List<int> otpRecoveryFileHeader({required String title, required String origin, required String warning}) =>
    utf8.encode('$title\n$origin\n\n$warning\n\n');
