// 验证身份（docs/15-mobile-client.md 第 6 节）：系统的指纹框（local_auth）。
// - 应用锁、放开截屏（M11 阶段 7）：可以改用手机的锁屏密码。
// - 进入私密笔记本前的无障碍检查选了「继续」之后再验证（M11 阶段 7）：只认生物识别，不给「改用锁屏密码」（锁屏密码可能被
//   无障碍服务记下），按钮是「改用二级密码」。
// 这些都只是界面上的门，布尔结果就够；私密笔记本的解锁另走和 Keystore 绑定的平台通道（M11，D35）。
import 'package:local_auth/local_auth.dart';
import 'package:local_auth_android/local_auth_android.dart';
import 'package:riverpod_annotation/riverpod_annotation.dart';

part 'device_auth.g.dart';

/// 验证的结果
enum AuthOutcome {
  ok,

  /// 用户取消了，或者被系统打断（切走了、超时）
  canceled,

  /// 手机没有设置锁屏密码，也没有录入指纹
  noCredentials,

  /// 错的次数太多，系统暂时不让验证
  lockedOut,

  /// 别的错误
  failed,
}

/// 指纹框上的文字：标题、副标题、说明、按钮（只允许生物识别时才有按钮；允许锁屏密码时系统给的是「使用 PIN 码」）
typedef AuthTexts = ({String title, String hint, String reason, String cancel});

abstract class DeviceAuth {
  /// 这台手机能不能验证：设了锁屏密码，或者录了指纹
  Future<bool> available();

  Future<AuthOutcome> authenticate(AuthTexts texts);

  /// 录了指纹（能只用生物识别验证）
  Future<bool> hasBiometrics();

  /// 只认生物识别：不给「改用锁屏密码」，按钮上是 [AuthTexts.cancel]。点了按钮算取消
  Future<AuthOutcome> verifyBiometric(AuthTexts texts);
}

class LocalDeviceAuth implements DeviceAuth {
  final _auth = LocalAuthentication();

  @override
  Future<bool> available() async {
    try {
      return await _auth.isDeviceSupported();
    } catch (_) {
      return false;
    }
  }

  @override
  Future<AuthOutcome> authenticate(AuthTexts texts) => _authenticate(texts, biometricOnly: false);

  @override
  Future<bool> hasBiometrics() async {
    try {
      return (await _auth.getAvailableBiometrics()).isNotEmpty;
    } catch (_) {
      return false;
    }
  }

  @override
  Future<AuthOutcome> verifyBiometric(AuthTexts texts) => _authenticate(texts, biometricOnly: true);

  Future<AuthOutcome> _authenticate(AuthTexts texts, {required bool biometricOnly}) async {
    try {
      final ok = await _auth.authenticate(
        localizedReason: texts.reason,
        // 副标题不给时是 local_auth 默认的英文，一律给
        authMessages: [
          AndroidAuthMessages(signInTitle: texts.title, signInHint: texts.hint, cancelButton: texts.cancel),
        ],
        biometricOnly: biometricOnly,
        // 人脸识别时不用再点一下「确认」
        sensitiveTransaction: false,
      );
      return ok ? AuthOutcome.ok : AuthOutcome.canceled;
    } on LocalAuthException catch (error) {
      return switch (error.code) {
        LocalAuthExceptionCode.userCanceled ||
        LocalAuthExceptionCode.systemCanceled ||
        LocalAuthExceptionCode.timeout ||
        LocalAuthExceptionCode.authInProgress ||
        LocalAuthExceptionCode.uiUnavailable => AuthOutcome.canceled,
        LocalAuthExceptionCode.noCredentialsSet ||
        LocalAuthExceptionCode.noBiometricsEnrolled ||
        LocalAuthExceptionCode.noBiometricHardware => AuthOutcome.noCredentials,
        LocalAuthExceptionCode.temporaryLockout || LocalAuthExceptionCode.biometricLockout => AuthOutcome.lockedOut,
        _ => AuthOutcome.failed,
      };
    } catch (_) {
      return AuthOutcome.failed;
    }
  }
}

/// 部件测试里换成假的
@Riverpod(keepAlive: true)
DeviceAuth deviceAuth(Ref ref) => LocalDeviceAuth();
