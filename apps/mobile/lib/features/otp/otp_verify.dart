// 验证码器里改不回来的操作之前再验证一次身份（2026-12-14 定的）：调短「最近删除」的保留天数、在「最近删除」里
// 彻底删除、全部彻底删除。能带走种子的操作也一样（安全审查 A-4）：导出（明文、加密备份）、显示二维码、授权新手机，
// 拿到开着验证码器的手机的人不能几秒钟就带走全部种子。先由调用方说明后果（要确认的先确认），再用系统的验证框（指纹，
// 可以改用锁屏密码）验证；和应用锁、放开截屏一样只是界面上的门。验证框开着时验证码器不上锁（OtpSession.whileAway）。
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/platform/device_auth.dart';
import '../../core/ui/ui_kit.dart';
import '../../domain/otp/otp_session.dart';
import '../../l10n/app_localizations.dart';

/// 弹系统的验证框：标题是要做的事，下面说后果（和应用锁的验证框一样的写法）。通过返回 true；
/// 没通过时提示原因，返回 false。[changes] 为假时是导出、显示这类不改数据的操作，提示里不说「什么都没改」
Future<bool> verifyOtpOwner(
  WidgetRef ref,
  AppLocalizations l10n, {
  required String title,
  required String reason,
  bool changes = true,
}) async {
  final texts = (title: title, hint: l10n.appLockPromptHint, reason: reason, cancel: l10n.cancel);
  final outcome = await ref
      .read(otpSessionProvider.notifier)
      .whileAway(() => ref.read(deviceAuthProvider).authenticate(texts));
  switch (outcome) {
    case AuthOutcome.ok:
      return true;
    case AuthOutcome.noCredentials:
      Toast.post(changes ? l10n.otpVerifyNoCredential : l10n.otpVerifyNoCredentialView);
    case AuthOutcome.lockedOut:
      Toast.post(l10n.otpVerifyLockedOut);
    case AuthOutcome.canceled || AuthOutcome.failed:
      Toast.post(changes ? l10n.otpVerifyFailed : l10n.otpVerifyFailedView);
  }
  return false;
}
