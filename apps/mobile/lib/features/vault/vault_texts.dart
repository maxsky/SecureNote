// 私密笔记本几个页面共用的：出错时给用户看的话（照 Web 的 describeVaultError）、上锁的原因、指纹解锁的问题、
// 表单里的几样小部件。
import 'package:cupertino_ui/cupertino_ui.dart';
import 'package:sn_api/sn_api.dart';
import 'package:sn_crypto/sn_crypto.dart' show InvalidRecoveryKeyError;

import '../../core/platform/accessibility.dart';
import '../../core/ui/dialogs.dart';
import '../../domain/auth/reauth.dart';
import '../../domain/instances/instance_api.dart';
import '../../domain/vault/vault_device.dart';
import '../../domain/vault/vault_session.dart';
import '../../domain/vault/vault_setup.dart';
import '../../l10n/app_localizations.dart';

/// 开着的无障碍服务的名字连成一句提示（解锁页、创建向导、指纹框、二级密码框上都写）。[otp]：在验证码器的页面上
String a11yWarningText(AppLocalizations l10n, List<A11yService> services, {bool otp = false}) {
  final names = services.map((service) => service.name).join(l10n.a11yNamesSeparator);
  return otp ? l10n.a11yWarningOtp(names) : l10n.a11yWarning(names);
}

/// 「15 分钟」「2 小时」：被锁定时还要等多久
String waitText(AppLocalizations l10n, Duration? wait) {
  final minutes = ((wait ?? const Duration(minutes: 15)).inSeconds / 60).ceil().clamp(1, 1 << 20);
  if (minutes < 60) return l10n.waitMinutes(minutes);
  return l10n.waitHours((minutes / 60).ceil());
}

/// 解锁、创建失败时的说明。[recovery]：用的是恢复密钥
/// 新的二级密码和主密码相同（VaultSession 提交前查出来的）
bool isSameAsMaster(Object error) => error is VaultException && error.failure == VaultFailure.sameAsMaster;

/// 输密码失败之后要不要清空输入框（2026-12-05 定的，D44）：密码不对、输错太多次被锁定时清空，方便重新输；
/// 断网、超时、服务器出错时留着，联网后直接再点一次。Web 的 isWrongSecret（features/shell/core/api.ts）一样
bool isWrongSecret(Object error) =>
    error is ApiException && (error.code == 'invalid_credentials' || error.code == 'locked_out');

String describeVaultError(AppLocalizations l10n, Object error, {bool recovery = false}) {
  if (error is VaultException) {
    return switch (error.failure) {
      VaultFailure.absent => l10n.vaultErrorAbsent,
      VaultFailure.keyslotUnreadable => l10n.vaultErrorKeyslotUnreadable,
      VaultFailure.weakKdf => l10n.vaultErrorWeakKdf,
      VaultFailure.unsupportedKdf => l10n.vaultErrorUnsupportedKdf,
      VaultFailure.locked => l10n.vaultErrorLocked,
      VaultFailure.rebuilt => l10n.vaultErrorRebuilt,
      VaultFailure.sameAsMaster => l10n.vaultPasswordSameAsMaster,
    };
  }
  if (error is VaultDeviceException) return describeDeviceProblem(l10n, error.problem) ?? l10n.vaultErrorOther;
  if (error is InvalidRecoveryKeyError) {
    return switch (error.reason) {
      'character' => l10n.vaultErrorRecoveryCharacter,
      'length' => l10n.vaultErrorRecoveryLength,
      _ => l10n.vaultErrorRecoveryChecksum,
    };
  }
  if (error is NoSessionException) return l10n.vaultErrorNeedsLogin;
  if (error is ReauthBadKdf) return l10n.vaultErrorWeakKdf;
  if (error is ApiException) {
    if (error.kind == ApiFailureKind.network) return l10n.vaultErrorOffline;
    if (error.kind == ApiFailureKind.unauthenticated) return l10n.vaultErrorNeedsLogin;
    switch (error.code) {
      case 'invalid_credentials':
        return recovery ? l10n.vaultErrorWrongRecoveryKey : l10n.vaultErrorWrongPassword;
      case 'locked_out':
        final wait = waitText(l10n, error.retryAfter);
        return error.details['scope'] == 'global'
            ? l10n.vaultErrorLockedOutGlobal(wait)
            : l10n.vaultErrorLockedOut(wait);
      case 'not_found':
        return l10n.vaultErrorAbsent;
      case 'conflict':
        return l10n.vaultErrorChangedElsewhere;
      case 'vault_locked':
        return l10n.vaultErrorServerLocked;
    }
  }
  return l10n.vaultErrorOther;
}

/// 指纹解锁没成的说明。取消了（关掉指纹框、点了「改用二级密码」）不说
String? describeDeviceProblem(AppLocalizations l10n, VaultDeviceProblem problem) => switch (problem) {
  VaultDeviceProblem.canceled || VaultDeviceProblem.usePassword => null,
  VaultDeviceProblem.invalidated => l10n.vaultDeviceInvalidated,
  VaultDeviceProblem.revoked => l10n.vaultDeviceRevoked,
  VaultDeviceProblem.lockout => l10n.vaultDeviceLockout,
  VaultDeviceProblem.lockoutPermanent => l10n.vaultDeviceLockoutPermanent,
  VaultDeviceProblem.noBiometrics => l10n.vaultDeviceNoBiometrics,
  VaultDeviceProblem.unavailable => l10n.vaultDeviceUnavailable,
  VaultDeviceProblem.unsupported => l10n.vaultDeviceUnsupported,
  VaultDeviceProblem.notSetUp || VaultDeviceProblem.failed => l10n.vaultDeviceFailed,
};

/// 解锁页上「为什么上了锁」。会话结束、刚打开时不说
String? lockReasonText(AppLocalizations l10n, VaultLockReason? reason) => switch (reason) {
  VaultLockReason.manual => l10n.vaultReasonManual,
  VaultLockReason.background => l10n.vaultReasonBackground,
  VaultLockReason.screenOff => l10n.vaultReasonScreenOff,
  VaultLockReason.expired => l10n.vaultReasonExpired,
  VaultLockReason.server => l10n.vaultReasonServer,
  VaultLockReason.session || null => null,
};

/// 表单页的上下间距（2026-12-03 要求统一）：页面顶上 16；标题和它下面的说明、卡片和它下面的说明 6；
/// 块和块之间 16；主按钮上面 20。左右：卡片、提示、按钮离屏幕边 20（和分组列表一样），文字再缩进 12
abstract final class FormGap {
  static const top = SizedBox(height: 16);
  static const tight = SizedBox(height: 6);
  static const block = SizedBox(height: 16);
  static const button = SizedBox(height: 20);
}

/// 等宽输入框（恢复密钥）的占位文字：Cupertino 会把它叠在输入框的样式上，要把字体、字距改回来
TextStyle plainPlaceholder(BuildContext context) => TextStyle(
  color: CupertinoColors.placeholderText.resolveFrom(context),
  fontFamily: CupertinoTheme.of(context).textTheme.textStyle.fontFamily,
  letterSpacing: 0,
);

/// 卡片、提示离屏幕边的距离
const formInset = 20.0;

/// 文字离屏幕边的距离（和卡片里的文字对齐）
const formTextInset = 32.0;

/// 表单的标题（向导的第几步、「解锁私密笔记本」）
class FormTitle extends StatelessWidget {
  const FormTitle(this.text, {super.key});

  final String text;

  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.symmetric(horizontal: formTextInset),
    child: Text(text, style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w600, height: 1.3)),
  );
}

/// 一段说明（灰字）
class FormNote extends StatelessWidget {
  const FormNote(this.text, {super.key});

  final String text;

  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.symmetric(horizontal: formTextInset),
    child: Text(
      text,
      style: TextStyle(fontSize: 13, height: 1.45, color: CupertinoColors.secondaryLabel.resolveFrom(context)),
    ),
  );
}

/// 一组输入框（圆角卡片），上下不带空，间距由页面统一放
class FormCard extends StatelessWidget {
  const FormCard({super.key, required this.children});

  final List<Widget> children;

  @override
  Widget build(BuildContext context) => CupertinoListSection.insetGrouped(
    margin: const EdgeInsets.symmetric(horizontal: formInset),
    hasLeading: false,
    children: children,
  );
}

/// 一行提示（错误红色，提醒橙色，说明蓝色），上下不带空
class FormAlert extends StatelessWidget {
  const FormAlert(this.text, {super.key, this.color = CupertinoColors.systemRed});

  final String text;
  final Color color;

  @override
  Widget build(BuildContext context) {
    final c = CupertinoDynamicColor.resolve(color, context);
    return Semantics(
      liveRegion: true,
      child: Container(
        margin: const EdgeInsets.symmetric(horizontal: formInset),
        padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
        decoration: BoxDecoration(color: c.withValues(alpha: 0.12), borderRadius: BorderRadius.circular(10)),
        child: Text(text, style: TextStyle(fontSize: 14, height: 1.4, color: c)),
      ),
    );
  }
}

/// 文字按钮（上一步、换一种办法）：在主按钮下面时居中、紧挨着；跟着某个输入框时 [start]，和框里的文字对齐
class FormLink extends StatelessWidget {
  const FormLink({
    super.key,
    required this.label,
    this.onPressed,
    this.secondary = false,
    this.destructive = false,
    this.start = false,
    this.icon,
  });

  final String label;
  final VoidCallback? onPressed;

  /// 灰字（「都找不到了？」这一类）
  final bool secondary;

  /// 红字（删除）
  final bool destructive;

  /// 靠左，放在输入框的卡片下面
  final bool start;

  /// 文字前面的图标（「用指纹解锁」）
  final IconData? icon;

  @override
  Widget build(BuildContext context) {
    final text = Text(
      label,
      textAlign: TextAlign.center,
      style: TextStyle(
        fontSize: 15,
        color: destructive
            ? CupertinoColors.systemRed.resolveFrom(context)
            : secondary
            ? CupertinoColors.secondaryLabel.resolveFrom(context)
            : null,
      ),
    );
    return Align(
      alignment: start ? AlignmentDirectional.centerStart : Alignment.center,
      child: CupertinoButton(
        padding: EdgeInsets.symmetric(horizontal: start ? formTextInset : formInset, vertical: 8),
        minimumSize: const Size(44, 40),
        onPressed: onPressed,
        child: icon == null
            ? text
            : Row(
                mainAxisSize: MainAxisSize.min,
                children: [
                  Icon(icon, size: 18),
                  const SizedBox(width: 6),
                  Flexible(child: text),
                ],
              ),
      ),
    );
  }
}

/// 私密笔记本里的输入框：不让输入法记下来学习、不联想、不自动改，不参与自动填充（密码管理器不会把存着的登录密码
/// 填进二级密码框，也不会记下二级密码、恢复密钥）
class SecretField extends StatelessWidget {
  const SecretField({
    super.key,
    required this.controller,
    required this.placeholder,
    this.obscure = true,
    this.lines = 1,
    this.enabled = true,
    this.error,
    this.onSubmitted,
    this.onChanged,
    this.textInputAction,
    this.autofocus = false,
    this.uppercase = false,
    this.focusNode,
  });

  final TextEditingController controller;
  final String placeholder;
  final bool obscure;
  final int lines;
  final bool enabled;
  final String? error;
  final ValueChanged<String>? onSubmitted;
  final ValueChanged<String>? onChanged;
  final TextInputAction? textInputAction;
  final bool autofocus;
  final bool uppercase;
  final FocusNode? focusNode;

  @override
  Widget build(BuildContext context) => Column(
    crossAxisAlignment: CrossAxisAlignment.stretch,
    children: [
      CupertinoTextField.borderless(
        controller: controller,
        focusNode: focusNode,
        placeholder: placeholder,
        obscureText: obscure,
        enabled: enabled,
        autofocus: autofocus,
        minLines: lines,
        maxLines: obscure ? 1 : lines,
        autocorrect: false,
        enableSuggestions: false,
        enableIMEPersonalizedLearning: false,
        // 不给时 cupertino_ui 默认是空列表，仍然参与自动填充；null 才关掉
        autofillHints: null,
        textCapitalization: uppercase ? TextCapitalization.characters : TextCapitalization.none,
        keyboardType: obscure ? TextInputType.visiblePassword : TextInputType.text,
        textInputAction: textInputAction,
        onSubmitted: onSubmitted,
        onChanged: onChanged,
        padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
        style: uppercase ? const TextStyle(fontFamily: 'monospace', letterSpacing: 1) : null,
        placeholderStyle: plainPlaceholder(context),
      ),
      if (error case final error?)
        Padding(
          padding: const EdgeInsets.fromLTRB(16, 0, 16, 10),
          child: Text(error, style: TextStyle(fontSize: 13, color: CupertinoColors.systemRed.resolveFrom(context))),
        ),
    ],
  );
}

/// 新的二级密码那一栏的错
String? passwordErrorText(AppLocalizations l10n, VaultPasswordError? error) => switch (error) {
  VaultPasswordError.required => l10n.vaultPasswordRequired,
  VaultPasswordError.tooShort => l10n.vaultPasswordTooShort,
  VaultPasswordError.mismatch => l10n.vaultPasswordMismatch,
  VaultPasswordError.sameAsMaster => l10n.vaultPasswordSameAsMaster,
  null => null,
};

/// 新的二级密码偏弱时问一句：仍然使用，还是换一个
Future<bool> confirmWeakPassword(BuildContext context) {
  final l10n = AppLocalizations.of(context);
  return showConfirm(
    context,
    title: l10n.vaultWeakTitle,
    message: l10n.vaultWeakMessage,
    confirmText: l10n.vaultWeakConfirm,
    cancelText: l10n.vaultWeakCancel,
    confirmKey: const Key('vault-weak-confirm'),
  );
}

/// 新的二级密码下面的强度条（估算照 Web）
class PasswordStrengthBar extends StatelessWidget {
  const PasswordStrengthBar(this.password, {super.key});

  final String password;

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context);
    final strength = estimatePasswordStrength(password);
    final (label, color) = switch (strength.level) {
      PasswordStrengthLevel.weak => (l10n.vaultStrengthWeak, CupertinoColors.systemRed),
      PasswordStrengthLevel.fair => (l10n.vaultStrengthFair, CupertinoColors.systemOrange),
      PasswordStrengthLevel.strong => (l10n.vaultStrengthStrong, CupertinoColors.systemGreen),
    };
    final c = CupertinoDynamicColor.resolve(color, context);
    return Padding(
      padding: const EdgeInsets.fromLTRB(16, 4, 16, 12),
      child: Row(
        children: [
          Text(l10n.vaultStrength(label), style: TextStyle(fontSize: 13, color: c)),
          const SizedBox(width: 12),
          Expanded(
            child: ClipRRect(
              borderRadius: BorderRadius.circular(3),
              child: Stack(
                children: [
                  Container(height: 6, color: CupertinoColors.systemFill.resolveFrom(context)),
                  FractionallySizedBox(
                    widthFactor: strength.percent.clamp(0.05, 1),
                    child: Container(height: 6, color: c),
                  ),
                ],
              ),
            ),
          ),
        ],
      ),
    );
  }
}
