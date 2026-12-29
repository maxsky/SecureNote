// 验证码器的平台那一侧（MainActivity 的 securenote/otp，OtpChannel.kt；docs/15-mobile-client.md 第 6.9 节）：
// Keystore 里的设备槽包好、解开根密钥（根密钥只在 Kotlin 一闪而过、直接进出 OTPWard，这里只拿到 iv 和密文、「好了」），
// 把新的恢复密钥放进剪贴板，让主人选位置新建文件（拿到文件描述符交给 OTPWard 写）。iOS 以后用钥匙串实现同一个接口。
// 阶段 7：相机扫码的原生视图（OtpScanner.kt，securenote/otp-scanner/<id>）和相机权限。
// 阶段 8：选文件导入（加密的输完密码再读一次）、导出失败时删掉写了一半的文件。
import 'dart:async';

import 'package:flutter/services.dart';
import 'package:flutter/widgets.dart';
import 'package:riverpod_annotation/riverpod_annotation.dart';

import 'vault_key.dart' show SealedData;

part 'otp_platform.g.dart';

/// 平台那一侧报的错
enum OtpKeyError {
  /// 密钥永久失效（去掉了锁屏）
  invalidated,

  /// 密钥没了（手机重置、去掉了锁屏时系统删掉了）
  notFound,

  /// 验证框被关掉（按返回、切走了）
  canceled,

  /// 错的次数太多，暂时不让验证
  lockout,

  /// 错的次数太多，要先用锁屏密码解开手机
  lockoutPermanent,

  /// 手机没设锁屏
  noCredential,

  /// 暂时用不了
  hwUnavailable,

  /// 验证时的别的错误
  error,

  /// OTPWard 返回了错误（[OtpKeyException.code] 是它的状态码）
  otpward,

  /// 没有这个通道（Android 以外的平台还没做）
  unsupported,

  /// 别的错误
  failed,
}

class OtpKeyException implements Exception {
  const OtpKeyException(this.error, [this.message, this.code]);

  final OtpKeyError error;
  final String? message;

  /// [OtpKeyError.otpward] 时 OTPWard 的状态码
  final int? code;

  @override
  String toString() => 'OtpKeyException(${error.name}: $message${code == null ? '' : ', code $code'})';
}

/// 这台手机能不能用验证码器的设备槽
enum OtpDeviceAvailability {
  /// 设了锁屏，能用
  ready,

  /// 没设锁屏：不能启用验证码器
  noLockScreen,

  /// 暂时用不了
  unavailable,

  /// 没有这个通道（Android 以外的平台还没做）
  unsupported,
}

/// 系统验证框上的文字。允许锁屏凭据时系统不让放别的按钮
class OtpPromptText {
  const OtpPromptText({required this.title, this.subtitle, this.description});

  final String title;
  final String? subtitle;
  final String? description;

  Map<String, Object?> toMap() => {'title': title, 'subtitle': subtitle, 'description': description};
}

/// 包好的根密钥：iv、密文，以及密钥在不在 StrongBox 里
class OtpSealed extends SealedData {
  const OtpSealed(super.iv, super.ciphertext, {required this.strongBox});

  /// 密钥在不在 StrongBox 里。现在一律建在 TEE（D52），总是 false
  final bool strongBox;
}

abstract interface class OtpPlatform {
  Future<OtpDeviceAvailability> availability();

  /// 新建（覆盖）密钥，把已经在 OTPWard 里的根密钥包好。要验证一次
  Future<OtpSealed> seal(String alias, Uint8List aad, OtpPromptText prompt);

  /// 解开根密钥，直接交给 OTPWard。要验证一次
  Future<void> open(String alias, SealedData sealed, Uint8List aad, OtpPromptText prompt);

  Future<void> delete(String alias);

  /// 新的恢复密钥放进剪贴板（敏感，30 秒后清空）。返回系统是不是自己会提示「已复制」
  Future<bool> copyRecoveryKey();

  /// 让主人选位置新建文件，返回文件描述符（交给 OTPWard，由它写完关掉）；取消时为 null
  Future<int?> createDocument(String name, {String mime = 'text/plain'});

  /// 删掉最近用 [createDocument] 新建的文件（导出中途失败时写了一半）
  Future<void> deleteCreatedDocument();

  /// 让主人选一个文件导入，返回文件描述符（交给 OTPWard，由它读完关掉）；取消时为 null
  Future<int?> openDocument();

  /// 再打开一次最近用 [openDocument] 选的文件（加密的输完密码要重读）；没有时为 null
  Future<int?> reopenDocument();

  /// 忘掉最近新建、最近选的文件（导出、存好恢复密钥之后，导入结束时）：之后 [deleteCreatedDocument] 不会删到它，
  /// [reopenDocument] 也读不到它
  Future<void> forgetDocuments();

  /// 剪贴板里的文字直接交给 OTPWard（不经过 Dart）；OTPWard 认出来了（带着种子或密钥）就清空剪贴板。
  /// 返回 OTPWard 的状态码（0 成功，看 OtpWardPort.scanKind）；剪贴板里没有文字时为 null
  Future<int?> pasteScan();

  /// 让主人选一张图片，返回文件描述符（交给 OTPWard 找二维码，由它读完关掉）；取消时为 null
  Future<int?> pickImage();

  /// 复制验证码（敏感，30 秒后清空）。返回系统是不是自己会提示「已复制」
  Future<bool> copyCode(String code);

  /// 相机权限：有了直接返回，没有就弹系统的框
  Future<OtpCameraPermission> requestCamera();

  /// 打开系统设置里本 App 的页面（相机权限被永久拒绝时）。打开就返回；离开 1 分钟后验证码器上锁（扫码页给的宽限）
  Future<void> openAppSettings();

  /// 相机扫码的原生视图：画面在原生那一侧原地交给 OTPWard 找二维码，这里只收到 [OtpScannerEvents] 里的事件
  Widget scannerView(OtpScannerEvents events);
}

/// 相机权限
enum OtpCameraPermission {
  granted,

  /// 拒绝了，还能再问
  denied,

  /// 系统不再弹框，要到系统设置里打开
  blocked,
}

/// 扫码视图发来的事件
class OtpScannerEvents {
  const OtpScannerEvents({required this.ready, required this.found, required this.rejected, required this.failed});

  /// 相机打开了；[torch] 有没有手电筒
  final void Function(OtpScannerControl control, {required bool torch}) ready;

  /// OTPWard 拿到了一个认得的二维码，扫码停下了（问 OtpWardPort.scanKind 是哪一种）
  final VoidCallback found;

  /// 二维码不是验证码的（41）、存不了的（26），接着扫。每 2 秒最多一次
  final void Function(int status) rejected;

  /// 相机打不开（没有相机、被别的 App 占着、系统禁用）
  final VoidCallback failed;
}

/// 控制扫码视图
abstract interface class OtpScannerControl {
  Future<void> torch(bool on);

  /// 扫到的种类现在还不支持时：接着扫
  Future<void> resume();
}

class ChannelOtpPlatform implements OtpPlatform {
  static const _channel = MethodChannel('securenote/otp');

  Future<T?> _call<T>(String method, Map<String, Object?> args) async {
    try {
      return await _channel.invokeMethod<T>(method, args);
    } on PlatformException catch (error) {
      throw OtpKeyException(
        OtpKeyError.values.asNameMap()[error.code] ?? OtpKeyError.failed,
        '${error.code}: ${error.message}',
        error.details is int ? error.details as int : null,
      );
    } on MissingPluginException {
      throw const OtpKeyException(OtpKeyError.unsupported, 'no authenticator channel on this platform');
    }
  }

  @override
  Future<OtpDeviceAvailability> availability() async {
    final Map<Object?, Object?> status;
    try {
      status = (await _call<Map<Object?, Object?>>('status', const {}))!;
    } on OtpKeyException catch (error) {
      if (error.error == OtpKeyError.unsupported) return OtpDeviceAvailability.unsupported;
      rethrow;
    }
    if (status['deviceSecure'] != true) return OtpDeviceAvailability.noLockScreen;
    return status['canAuthenticate'] == 0 ? OtpDeviceAvailability.ready : OtpDeviceAvailability.unavailable;
  }

  @override
  Future<OtpSealed> seal(String alias, Uint8List aad, OtpPromptText prompt) async {
    final result = (await _call<Map<Object?, Object?>>('seal', {'alias': alias, 'aad': aad, ...prompt.toMap()}))!;
    return OtpSealed(
      result['iv']! as Uint8List,
      result['ciphertext']! as Uint8List,
      strongBox: result['strongBox'] == true,
    );
  }

  @override
  Future<void> open(String alias, SealedData sealed, Uint8List aad, OtpPromptText prompt) => _call<void>('open', {
    'alias': alias,
    'iv': sealed.iv,
    'ciphertext': sealed.ciphertext,
    'aad': aad,
    ...prompt.toMap(),
  });

  @override
  Future<void> delete(String alias) => _call<void>('delete', {'alias': alias});

  @override
  Future<bool> copyRecoveryKey() async => await _call<bool>('copyRecoveryKey', const {}) ?? false;

  @override
  Future<int?> createDocument(String name, {String mime = 'text/plain'}) =>
      _call<int>('createDocument', {'name': name, 'mime': mime});

  @override
  Future<void> deleteCreatedDocument() => _call<void>('deleteCreatedDocument', const {});

  @override
  Future<int?> openDocument() => _call<int>('openDocument', const {});

  @override
  Future<int?> reopenDocument() => _call<int>('reopenDocument', const {});

  @override
  Future<void> forgetDocuments() => _call<void>('forgetDocuments', const {});

  @override
  Future<int?> pasteScan() => _call<int>('pasteScan', const {});

  @override
  Future<int?> pickImage() => _call<int>('pickImage', const {});

  @override
  Future<bool> copyCode(String code) async => await _call<bool>('copyCode', {'code': code}) ?? false;

  @override
  Future<OtpCameraPermission> requestCamera() async =>
      OtpCameraPermission.values.asNameMap()[await _call<String>('requestCamera', const {})] ??
      OtpCameraPermission.denied;

  @override
  Future<void> openAppSettings() => _call<void>('openAppSettings', const {});

  @override
  Widget scannerView(OtpScannerEvents events) => AndroidView(
    viewType: 'securenote/otp-scanner',
    onPlatformViewCreated: (id) => unawaited(_ChannelScanner(id, events).start()),
  );
}

/// 一个扫码视图自己的通道：挂好收事件的处理函数再打开相机（OtpScanner.kt）
class _ChannelScanner implements OtpScannerControl {
  _ChannelScanner(int id, this.events) : _channel = MethodChannel('securenote/otp-scanner/$id') {
    _channel.setMethodCallHandler(_handle);
  }

  final OtpScannerEvents events;
  final MethodChannel _channel;

  Future<void> start() async {
    final Map<String, Object?>? info;
    try {
      info = await _channel.invokeMapMethod<String, Object?>('start');
    } on PlatformException {
      events.failed();
      return;
    } on MissingPluginException {
      return;
    }
    // 相机打开之前视图就没了
    if (info == null) return;
    events.ready(this, torch: info['torch'] == true);
  }

  Future<void> _handle(MethodCall call) async {
    switch (call.method) {
      case 'found':
        events.found();
      case 'rejected':
        events.rejected(call.arguments as int);
    }
  }

  // 视图销毁之后通道不在了，不用管
  Future<void> _send(String method, [Object? arguments]) async {
    try {
      await _channel.invokeMethod<void>(method, arguments);
    } on MissingPluginException {
      return;
    }
  }

  @override
  Future<void> torch(bool on) => _send('torch', on);

  @override
  Future<void> resume() => _send('resume');
}

/// 部件测试里换成假的
@Riverpod(keepAlive: true)
OtpPlatform otpPlatform(Ref ref) => ChannelOtpPlatform();
