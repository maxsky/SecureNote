// 连接和登录页共用的：失败原因的文案、表单下面的错误、按钮里的「正在…」。
import 'package:cupertino_ui/cupertino_ui.dart';

import '../../domain/instances/connect_service.dart';
import '../../l10n/app_localizations.dart';

String describeProbeFailure(AppLocalizations l10n, ProbeFailure failure) => switch (failure) {
  ProbeFailure.invalidAddress => l10n.probeInvalidAddress,
  ProbeFailure.insecure => l10n.probeInsecure,
  ProbeFailure.unreachable => l10n.probeUnreachable,
  ProbeFailure.notSecureNote => l10n.probeNotSecureNote,
  ProbeFailure.accessRequired => l10n.probeAccessRequired,
  ProbeFailure.accessRejected => l10n.probeAccessRejected,
  ProbeFailure.unclaimed => l10n.probeUnclaimed,
  ProbeFailure.unavailable => l10n.probeUnavailable,
  ProbeFailure.appTooOld => l10n.probeAppTooOld,
  ProbeFailure.serverTooOld => l10n.probeServerTooOld,
  ProbeFailure.alreadyAdded => l10n.probeAlreadyAdded,
  ProbeFailure.instanceChanged => l10n.probeInstanceChanged,
};

String describeLoginFailure(AppLocalizations l10n, LoginFailure failure, Duration? retryAfter) => switch (failure) {
  LoginFailure.wrongPassword => l10n.loginWrongPassword,
  LoginFailure.turnstileRequired => l10n.loginTurnstileRequired,
  LoginFailure.turnstileFailed => l10n.loginTurnstileFailed,
  LoginFailure.turnstileUnavailable => l10n.loginTurnstileUnavailable,
  LoginFailure.lockedOut => l10n.loginLockedOut(formatWait(l10n, retryAfter)),
  LoginFailure.loginDisabled => l10n.loginDisabled(formatWait(l10n, retryAfter)),
  LoginFailure.rateLimited => l10n.loginRateLimited,
  LoginFailure.badKdf => l10n.loginBadKdf,
  LoginFailure.instanceChanged => l10n.probeInstanceChanged,
  LoginFailure.serverTooOld => l10n.probeServerTooOld,
  LoginFailure.unclaimed => l10n.probeUnclaimed,
  LoginFailure.unreachable => l10n.probeUnreachable,
  LoginFailure.unavailable => l10n.probeUnavailable,
  LoginFailure.unexpected => l10n.loginFailed,
};

/// 「5 分钟」「2 小时」。不到一分钟按一分钟算，不知道多久时按一分钟
String formatWait(AppLocalizations l10n, Duration? wait) {
  final minutes = ((wait?.inSeconds ?? 60) / 60).ceil().clamp(1, 1 << 20);
  if (minutes < 120) return l10n.waitMinutes(minutes);
  return l10n.waitHours((minutes / 60).ceil());
}

/// 表单下面的一行错误。读屏会念出来
class FormError extends StatelessWidget {
  const FormError(this.text, {super.key});

  final String? text;

  @override
  Widget build(BuildContext context) {
    final text = this.text;
    if (text == null) return const SizedBox.shrink();
    return Padding(
      padding: const EdgeInsets.fromLTRB(20, 4, 20, 8),
      child: Semantics(
        liveRegion: true,
        child: Text(
          text,
          key: const Key('form-error'),
          style: TextStyle(fontSize: 15, height: 1.45, color: CupertinoColors.systemRed.resolveFrom(context)),
        ),
      ),
    );
  }
}
