// 换手机：用已经能解锁的旧手机扫码授权新手机（M13 阶段 8，docs/06-crypto-spec.md 第 9.9 节，docs/20-otp-authenticator-plan.md
// 第 4.2 节）。
//
// 新手机：在服务端发起一次中转（5 分钟过期）→ OTPWard 生成临时密钥和随机数，画成二维码（只给黑白方块，内容不经过 Dart）
// → 每 2 秒问一次服务端旧手机放进来没有（App 在后台时不问，回来接着问：根密钥不在后台载入）→ 取走（服务端随即删除）
// → OTPWard 解开、核对根签名公钥和服务端登记的一样 → 用这台手机的 Keystore 包好（OtpSession.adopt）。
// 旧手机：扫到换手机的码 → OTPWard 读出实例和中转的 id → 核对是这个实例 → 向服务端问发起的设备名、登录时间，给主人确认
// → OTPWard 给那台包好根密钥 → 放进中转。服务端只经手密文，算不出密钥。
import 'dart:async';
import 'dart:typed_data';

import 'package:clock/clock.dart';
import 'package:flutter/widgets.dart' show AppLifecycleListener;
import 'package:riverpod_annotation/riverpod_annotation.dart';
import 'package:sn_api/sn_api.dart';
import 'package:sn_crypto/sn_crypto.dart' show fromBase64Url, toBase64Url;

import '../../core/platform/otp_platform.dart';
import '../instances/instance_api.dart';
import '../instances/instances_controller.dart';
import 'otp_session.dart';
import 'otp_ward.dart';

part 'otp_transfer.g.dart';

enum OtpReceivePhase {
  /// 正在向服务端发起
  starting,

  /// 显示着二维码，等旧手机
  waiting,

  /// 收到了、解开了，等这台手机的验证框把根密钥存好
  received,

  /// 正在存（验证框开着）
  saving,

  /// 存好了，解锁着
  done,

  /// 过期了、被取消了：可以重新生成
  expired,

  /// 出错了（[OtpReceiveState.error]）
  failed,
}

/// 新手机收不下的原因
enum OtpReceiveError {
  /// 连接服务器失败（发起时）
  offline,

  /// 收到的内容解不开、或者解出的根密钥和服务端登记的不一致
  mismatch,

  /// 别的错误
  failed,
}

class OtpReceiveState {
  const OtpReceiveState({this.phase = OtpReceivePhase.starting, this.qr, this.expiresAt, this.error});

  final OtpReceivePhase phase;

  /// 换手机的码（原生内存里，离开就清零）；不在等的时候为 null
  final QrModules? qr;

  /// 什么时候过期（毫秒）
  final int? expiresAt;
  final OtpReceiveError? error;
}

/// 新手机：发起中转、显示码、等旧手机、收下。离开这一页（销毁）时取消中转、清掉临时密钥
@riverpod
class OtpTransferReceive extends _$OtpTransferReceive {
  /// 多久问一次服务端
  static const pollEvery = Duration(seconds: 2);

  Timer? _poll;
  String? _transferId;
  QrModules? _qr;
  bool _taking = false;
  bool _alive = true;

  /// App 在后台：不问服务端。在后台时正好取到的内容（还是密文）等回到前台再解开
  bool _paused = false;
  Uint8List? _held;
  AppLifecycleListener? _lifecycle;

  // 销毁时还要用，先拿到手（那时 ref 已经不能用了）
  late OtpWardPort _ward;
  late InstanceApiCall _api;
  late OtpSession _session;

  @override
  OtpReceiveState build() {
    _ward = ref.read(otpWardProvider);
    _api = ref.read(instanceApiProvider);
    _session = ref.read(otpSessionProvider.notifier);
    _lifecycle = AppLifecycleListener(onHide: _pause, onShow: _resume);
    ref.onDispose(() {
      _alive = false;
      _lifecycle?.dispose();
      _held?.fillRange(0, _held!.length, 0);
      _held = null;
      // 销毁的回调里不能碰别的 provider：取消中转、清掉临时密钥放到下一个微任务
      Future.microtask(() {
        _stop(cancelOnServer: true);
        _session.dropPending(flows: true);
      });
    });
    Future.microtask(start);
    return const OtpReceiveState();
  }

  void _pause() {
    _paused = true;
    _poll?.cancel();
    _poll = null;
  }

  void _resume() {
    _paused = false;
    if (!_alive) return;
    final held = _held;
    _held = null;
    if (held != null) {
      _receive(held);
      held.fillRange(0, held.length, 0);
      return;
    }
    if (state.phase != OtpReceivePhase.waiting || _transferId == null) return;
    _poll ??= Timer.periodic(pollEvery, (_) => unawaited(_check()));
    unawaited(_check());
  }

  /// 停止等待：清掉二维码；[cancelOnServer] 时还在等的中转告诉服务端取消
  void _stop({required bool cancelOnServer}) {
    _poll?.cancel();
    _poll = null;
    _qr?.dispose();
    _qr = null;
    final id = _transferId;
    _transferId = null;
    if (cancelOnServer && id != null) {
      unawaited(_api((api) => api.otp.cancelOtpTransfer(id: id)).then((_) {}, onError: (Object _) {}));
    }
  }

  /// 发起（或者过期之后重新发起）
  Future<void> start() async {
    if (!_alive) return;
    _stop(cancelOnServer: true);
    state = const OtpReceiveState();
    final instanceId = ref.read(instancesProvider).current?.id;
    if (instanceId == null) {
      state = const OtpReceiveState(phase: OtpReceivePhase.failed, error: OtpReceiveError.failed);
      return;
    }
    try {
      final transfer = await _api((api) => api.otp.createOtpTransfer());
      _transferId = transfer.id;
      if (!_alive) {
        _stop(cancelOnServer: true);
        return;
      }
      _ward.transferStart(instanceId, transfer.id);
      final qr = _qr = _ward.transferQr();
      state = OtpReceiveState(phase: OtpReceivePhase.waiting, qr: qr, expiresAt: transfer.expiresAt);
      if (!_paused) _poll = Timer.periodic(pollEvery, (_) => unawaited(_check()));
    } on ApiException catch (error) {
      if (!_alive) return;
      state = OtpReceiveState(
        phase: OtpReceivePhase.failed,
        error: error.kind == ApiFailureKind.network ? OtpReceiveError.offline : OtpReceiveError.failed,
      );
    } on OtpWardException {
      _stop(cancelOnServer: true);
      if (_alive) state = const OtpReceiveState(phase: OtpReceivePhase.failed, error: OtpReceiveError.failed);
    }
  }

  /// 问一次旧手机放进来没有。过期了就停下
  Future<void> _check() async {
    final id = _transferId;
    if (id == null || _taking || _paused || state.phase != OtpReceivePhase.waiting) return;
    if (clock.now().millisecondsSinceEpoch >= (state.expiresAt ?? 0)) {
      _expire();
      return;
    }
    _taking = true;
    try {
      final take = await _api((api) => api.otp.takeOtpTransfer(id: id));
      if (!_alive || _transferId != id) return;
      final content = take.content;
      if (!take.ready || content == null) return;
      // 问的途中到了后台：服务端已经删了，先拿着密文，回来再解开
      if (_paused) {
        _transferId = null;
        _poll?.cancel();
        _poll = null;
        _held = fromBase64Url(content);
        return;
      }
      _receive(fromBase64Url(content));
    } on ApiException catch (error) {
      // 过期了、被取消了；连不上时接着问
      if (_alive && _transferId == id && error.status == 404) _expire();
    } finally {
      _taking = false;
    }
  }

  void _expire() {
    _stop(cancelOnServer: false);
    state = const OtpReceiveState(phase: OtpReceivePhase.expired);
  }

  void _receive(Uint8List content) {
    // 服务端取走即删，不用取消
    _transferId = null;
    _stop(cancelOnServer: false);
    final info = ref.read(otpSessionProvider).info;
    try {
      if (info == null) throw const OtpWardException('transfer_receive', 25);
      _ward.transferReceive(info.otpId, content, fromBase64Url(info.rootPublicKey));
      state = const OtpReceiveState(phase: OtpReceivePhase.received);
    } on OtpWardException {
      _session.dropPending(flows: true);
      state = const OtpReceiveState(phase: OtpReceivePhase.failed, error: OtpReceiveError.mismatch);
    }
  }

  /// 收到之后：用这台手机的验证框把根密钥存好、解锁。取消了验证框回到 received，可以再来
  Future<void> save(OtpPromptText prompt) async {
    if (state.phase != OtpReceivePhase.received) return;
    state = const OtpReceiveState(phase: OtpReceivePhase.saving);
    try {
      await _session.savePending(prompt);
      if (_alive) state = const OtpReceiveState(phase: OtpReceivePhase.done);
    } catch (_) {
      if (!_alive) return;
      // 根密钥还在就能再存；离开 App 时被清掉了就只能重来
      state = _ward.rootLoaded
          ? const OtpReceiveState(phase: OtpReceivePhase.received)
          : const OtpReceiveState(phase: OtpReceivePhase.expired);
      rethrow;
    }
  }

  /// 测试用：马上问一次
  Future<void> checkNow() => _check();
}

/// 旧手机扫到的请求：是谁发起的
class OtpTransferRequest {
  const OtpTransferRequest({required this.transferId, this.deviceName, this.signedInAt, required this.expiresAt});

  final String transferId;

  /// 发起的会话登记的设备名、登录时间（服务端记录的）
  final String? deviceName;
  final int? signedInAt;
  final int expiresAt;
}

/// 旧手机这边的问题
enum OtpSendError {
  /// 码不对（不是换手机的码、坏了）
  badCode,

  /// 是登录在别的实例上的手机发起的
  otherInstance,

  /// 中转过期了、已经用过了
  expired,

  /// 中转是这台手机自己的会话发起的（服务端说 `own`，或者放入时 403 transfer_own_session）：正常换手机不会这样，
  /// 多半是拿到了这台手机登录令牌的人远程发起的（安全审查 A-3）
  ownSession,

  /// 连接服务器失败
  offline,

  /// 别的错误
  failed,
}

class OtpSendException implements Exception {
  const OtpSendException(this.error);

  final OtpSendError error;

  @override
  String toString() => 'OtpSendException(${error.name})';
}

@Riverpod(keepAlive: true)
OtpTransferSender otpTransferSender(Ref ref) => OtpTransferSender(ref);

/// 旧手机：读扫到的码、问是谁发起的、放进包好的根密钥
class OtpTransferSender {
  OtpTransferSender(this._ref);

  final Ref _ref;

  OtpWardPort get _ward => _ref.read(otpWardProvider);
  InstanceApiCall get _api => _ref.read(instanceApiProvider);

  static OtpSendException _failure(ApiException error) => OtpSendException(switch (error) {
    ApiException(kind: ApiFailureKind.network) => OtpSendError.offline,
    ApiException(status: 403, code: 'transfer_own_session') => OtpSendError.ownSession,
    ApiException(status: 404) || ApiException(status: 409) => OtpSendError.expired,
    _ => OtpSendError.failed,
  });

  /// 扫到的是换手机的码（OTPWard 里留着）：读出 id，核对实例，问服务端是谁发起的
  Future<OtpTransferRequest> inspect() async {
    final OtpWardTransferIds ids;
    try {
      ids = _ward.transferScan();
    } on OtpWardException {
      throw const OtpSendException(OtpSendError.badCode);
    }
    if (ids.instanceId != _ref.read(instancesProvider).current?.id) {
      throw const OtpSendException(OtpSendError.otherInstance);
    }
    try {
      final info = await _api((api) => api.otp.getOtpTransfer(id: ids.transferId));
      // 这台手机自己的会话发起的：不让授权
      if (info.own == true) throw const OtpSendException(OtpSendError.ownSession);
      if (info.ready) throw const OtpSendException(OtpSendError.expired);
      return OtpTransferRequest(
        transferId: ids.transferId,
        deviceName: info.deviceName,
        signedInAt: info.signedInAt,
        expiresAt: info.expiresAt,
      );
    } on ApiException catch (error) {
      throw _failure(error);
    }
  }

  /// 主人确认了：给扫到的那台包好根密钥，放进中转
  Future<void> send(OtpTransferRequest request) async {
    final session = _ref.read(otpSessionProvider);
    final otpId = session.otpId;
    if (session.phase != OtpPhase.unlocked || otpId == null) throw const OtpWardException('transfer_send', 6);
    final content = _ward.transferSend(otpId);
    try {
      await _api(
        (api) => api.otp.fillOtpTransfer(
          id: request.transferId,
          body: OtpTransferFill(content: toBase64Url(content)),
        ),
      );
    } on ApiException catch (error) {
      throw _failure(error);
    } finally {
      content.fillRange(0, content.length, 0);
    }
  }
}
