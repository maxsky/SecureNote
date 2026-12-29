// 私密页面的保护（M11 阶段 7，docs/15-mobile-client.md 第 6.3 节）：包在路由的导航器外面、应用锁的门里面。
// - 离开前台时盖一层（PrivateWindow）：从 App 直接进最近任务时卡片是实时画面，截屏保护挡不住。
// - 进入私密页面前的无障碍检查（A11yGate）：盖住内容，问继续、去关闭、取消；验证用的二级密码框也画在这一层里
//   （这一层在导航器上面，弹在导航器里的对话框会被它盖住）。
// - 截屏的询问也画在这一层，在遮罩上面：截屏之后系统的预览让 App 失去焦点，私密页面盖着（PrivateWindow）。
// - 「截屏已允许」的条。
// 盖着时下面的界面不接收触摸、读屏读不到，输入框和编辑器失去焦点；无障碍检查问着时按返回键等于「取消」，
// 截屏的询问开着时按返回键等于不允许。
import 'dart:async';

import 'package:clock/clock.dart';
import 'package:cupertino_ui/cupertino_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';

import '../../core/platform/accessibility.dart';
import '../../core/router/router.dart';
import '../../core/ui/ui_kit.dart';
import '../../domain/vault/a11y_gate.dart';
import '../../domain/vault/private_window.dart';
import '../../domain/vault/vault_screen.dart';
import '../../domain/vault/vault_session.dart' show vaultUnlockedProvider;
import '../../l10n/app_localizations.dart';
import '../lock/app_lock_gate.dart';
import 'vault_texts.dart';
import '../../core/ui/app_dialog.dart';

/// 开着无障碍服务时，解锁页、创建向导顶上的提示（第 6.3 节：私密笔记本锁着时解锁就是验证这一步，提示也写在这里）
class VaultA11yAlert extends ConsumerWidget {
  const VaultA11yAlert({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final services = ref.watch(a11yGateProvider.select((s) => s.services));
    if (services.isEmpty) return const SizedBox.shrink();
    return Padding(
      padding: const EdgeInsets.only(bottom: 16),
      child: FormAlert(
        a11yWarningText(AppLocalizations.of(context), services),
        key: const Key('vault-a11y-warning'),
        color: CupertinoColors.systemOrange,
      ),
    );
  }
}

class VaultGuardView extends ConsumerStatefulWidget {
  const VaultGuardView({super.key, required this.child});

  final Widget child;

  @override
  ConsumerState<VaultGuardView> createState() => _VaultGuardViewState();
}

class _VaultGuardViewState extends ConsumerState<VaultGuardView> with WidgetsBindingObserver {
  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    super.dispose();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    ref.read(privateWindowProvider.notifier).lifecycleChanged(state);
    if (state == AppLifecycleState.resumed) ref.read(a11yGateProvider.notifier).resumed();
  }

  /// 无障碍检查问着、验证着时按返回键：不进去了。截屏的询问开着时：不允许
  @override
  Future<bool> didPopRoute() async {
    if (ref.read(a11yGateProvider).covering) {
      ref.read(a11yGateProvider.notifier).cancel();
      return true;
    }
    if (ref.read(privateWindowProvider).asking) {
      unawaited(answerScreenshot(ref, null));
      return true;
    }
    return false;
  }

  @override
  Widget build(BuildContext context) {
    final covered = ref.watch(privateWindowProvider.select((s) => s.covered));
    final allowance = ref.watch(privateWindowProvider.select((s) => s.allowance));
    final gating = ref.watch(a11yGateProvider.select((s) => s.covering));
    final asking = ref.watch(privateWindowProvider.select((s) => s.asking));
    final onVault = ref.watch(vaultScreenProvider.select((s) => s.visible));
    // 盖上内容问的时候：输入框和编辑器失去焦点、收起键盘，打的字不能进到下面的笔记里
    ref.listen(a11yGateProvider.select((s) => s.covering), (was, covering) {
      if (covering && was == false) FocusManager.instance.primaryFocus?.unfocus();
    });
    final hidden = covered || gating;
    return Stack(
      fit: StackFit.expand,
      children: [
        ExcludeSemantics(
          excluding: hidden,
          child: IgnorePointer(ignoring: hidden || asking, child: widget.child),
        ),
        if (allowance != null && onVault && !hidden) _AllowanceBanner(allowance: allowance),
        if (gating) const _GateLayer() else if (covered) const LockCover(key: Key('vault-cover')),
        if (asking && !gating) const _ScreenshotAsk(),
      ],
    );
  }
}

/// 回答截屏的询问（[choice] 为 null 是不允许）。允许要先验证指纹或锁屏密码，验证不了时提示
Future<void> answerScreenshot(WidgetRef ref, ScreenshotChoice? choice) async {
  final context = rootNavigatorKey.currentContext;
  if (context == null) return;
  final l10n = AppLocalizations.of(context);
  final otp = ref.read(vaultScreenProvider).otp;
  final outcome = await ref.read(privateWindowProvider.notifier).answer(choice, (
    title: l10n.screenshotAuthTitle,
    hint: l10n.screenshotAuthHint,
    reason: otp ? l10n.screenshotAuthReasonOtp : l10n.screenshotAuthReason,
    cancel: l10n.cancel,
  ));
  switch (outcome) {
    case AllowOutcome.noCredentials:
      Toast.post(l10n.screenshotNoCredentials);
    case AllowOutcome.failed:
      Toast.post(l10n.screenshotAuthFailed);
    case AllowOutcome.allowed || AllowOutcome.canceled:
      break;
  }
}

/// 截屏的询问：和弹出的对话框一样，底下压一层半透明的底，点不到下面的页面
class _ScreenshotAsk extends ConsumerWidget {
  const _ScreenshotAsk();

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l10n = AppLocalizations.of(context);
    return BlockSemantics(
      child: Stack(
        fit: StackFit.expand,
        children: [
          const ColoredBox(color: kCupertinoModalBarrierColor),
          Center(
            child: AppDialog(
              key: const Key('screenshot-ask'),
              title: Text(l10n.screenshotAskTitle),
              content: Text(l10n.screenshotAskMessage),
              actions: [
                AppDialogAction(
                  key: const Key('screenshot-allow-once'),
                  onPressed: () => unawaited(answerScreenshot(ref, ScreenshotChoice.once)),
                  child: Text(l10n.screenshotAllowOnce),
                ),
                AppDialogAction(
                  key: const Key('screenshot-allow-five'),
                  onPressed: () => unawaited(answerScreenshot(ref, ScreenshotChoice.fiveMinutes)),
                  child: Text(l10n.screenshotAllowFive),
                ),
                AppDialogAction(
                  key: const Key('screenshot-cancel'),
                  isDefaultAction: true,
                  onPressed: () => unawaited(answerScreenshot(ref, null)),
                  child: Text(l10n.cancel),
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

/// 无障碍检查：盖住内容，按进行到哪一步显示提示、二级密码框
class _GateLayer extends ConsumerWidget {
  const _GateLayer();

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final gate = ref.watch(a11yGateProvider);
    final Widget? dialog = switch (gate.step) {
      A11yGateStep.asking when gate.impostors.isNotEmpty => _ImpostorDialog(impostors: gate.impostors),
      A11yGateStep.asking => _ServicesDialog(services: gate.services),
      A11yGateStep.verifying when gate.password => _PasswordDialog(services: gate.services),
      _ => null,
    };
    // 二级密码框的输入框要有 Overlay（选择文字的把手、菜单）：这一层在导航器外面，自己带一个
    return Overlay.wrap(
      child: Stack(
        fit: StackFit.expand,
        children: [
          const LockCover(key: Key('vault-a11y-cover')),
          if (dialog != null) Center(child: dialog),
        ],
      ),
    );
  }
}

class _ServicesDialog extends ConsumerWidget {
  const _ServicesDialog({required this.services});

  final List<A11yService> services;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l10n = AppLocalizations.of(context);
    final gate = ref.read(a11yGateProvider.notifier);
    // 只有验证码器解锁着时没有二级密码可以改用：取消就是不验证（验证码器随即上锁）
    final vaultUnlocked = ref.read(vaultUnlockedProvider);
    // 验证码器的页面上说验证码器
    final otp = ref.watch(vaultScreenProvider.select((s) => s.otp));
    return AppDialog(
      key: const Key('vault-a11y-prompt'),
      title: Text(l10n.a11yTitle),
      content: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(otp ? l10n.a11yMessageOtp : l10n.a11yMessage, textAlign: TextAlign.start),
          const SizedBox(height: 6),
          for (final service in services)
            Text('· ${service.name}${service.tool == true ? l10n.a11yToolSuffix : ''}', textAlign: TextAlign.start),
        ],
      ),
      actions: [
        AppDialogAction(
          key: const Key('vault-a11y-continue'),
          onPressed: () => unawaited(
            gate.proceed((
              title: otp ? l10n.a11yVerifyOtpTitle : l10n.a11yVerifyTitle,
              hint: l10n.a11yVerifyHint,
              reason: a11yWarningText(l10n, services, otp: otp),
              cancel: vaultUnlocked ? l10n.vaultFingerprintPromptNegative : l10n.cancel,
            )),
          ),
          child: Text(l10n.a11yContinue),
        ),
        AppDialogAction(
          key: const Key('vault-a11y-settings'),
          onPressed: () => unawaited(gate.openSettings()),
          child: Text(l10n.a11yTurnOff),
        ),
        AppDialogAction(
          key: const Key('vault-a11y-cancel'),
          isDefaultAction: true,
          onPressed: gate.cancel,
          child: Text(l10n.cancel),
        ),
      ],
    );
  }
}

/// 有冒充辅助工具的服务开着：说明原因，没有「继续」
class _ImpostorDialog extends ConsumerWidget {
  const _ImpostorDialog({required this.impostors});

  final List<A11yService> impostors;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l10n = AppLocalizations.of(context);
    final gate = ref.read(a11yGateProvider.notifier);
    return AppDialog(
      key: const Key('vault-a11y-impostor'),
      title: Text(l10n.a11yImpostorTitle),
      content: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          for (final service in impostors) Text('· ${service.name}', textAlign: TextAlign.start),
          const SizedBox(height: 6),
          Text(
            ref.watch(vaultScreenProvider.select((s) => s.otp))
                ? l10n.a11yImpostorMessageOtp
                : l10n.a11yImpostorMessage,
            textAlign: TextAlign.start,
          ),
        ],
      ),
      actions: [
        AppDialogAction(
          key: const Key('vault-a11y-details'),
          onPressed: () => unawaited(gate.openAppDetails()),
          child: Text(l10n.a11yImpostorDetails),
        ),
        AppDialogAction(
          key: const Key('vault-a11y-settings'),
          onPressed: () => unawaited(gate.openSettings()),
          child: Text(l10n.a11yTurnOff),
        ),
        AppDialogAction(
          key: const Key('vault-a11y-cancel'),
          isDefaultAction: true,
          onPressed: gate.cancel,
          child: Text(l10n.cancel),
        ),
      ],
    );
  }
}

/// 验证改用二级密码（没有指纹、点了「改用二级密码」）
class _PasswordDialog extends ConsumerStatefulWidget {
  const _PasswordDialog({required this.services});

  final List<A11yService> services;

  @override
  ConsumerState<_PasswordDialog> createState() => _PasswordDialogState();
}

class _PasswordDialogState extends ConsumerState<_PasswordDialog> {
  final _password = TextEditingController();
  bool _busy = false;
  String? _error;

  @override
  void dispose() {
    _password.dispose();
    super.dispose();
  }

  Future<void> _submit() async {
    if (_busy) return;
    final l10n = AppLocalizations.of(context);
    if (_password.text.isEmpty) {
      setState(() => _error = l10n.vaultPasswordRequired);
      return;
    }
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      await ref.read(a11yGateProvider.notifier).submitPassword(_password.text);
    } catch (error) {
      if (mounted) setState(() => _error = describeVaultError(l10n, error));
      if (isWrongSecret(error)) _password.clear();
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context);
    return AppDialog(
      key: const Key('vault-a11y-password'),
      title: Text(l10n.a11yPasswordTitle),
      content: Column(
        children: [
          Text(a11yWarningText(l10n, widget.services, otp: ref.watch(vaultScreenProvider.select((s) => s.otp)))),
          const SizedBox(height: 10),
          CupertinoTextField(
            key: const Key('vault-a11y-password-field'),
            controller: _password,
            obscureText: true,
            autofocus: true,
            enabled: !_busy,
            placeholder: l10n.vaultPasswordLabel,
            autocorrect: false,
            enableSuggestions: false,
            enableIMEPersonalizedLearning: false,
            // 二级密码不让密码管理器填（会把存着的登录密码填进来）、也不让它记下
            autofillHints: null,
            textInputAction: TextInputAction.done,
            onSubmitted: (_) => unawaited(_submit()),
          ),
          if (_busy) ...[const SizedBox(height: 10), const CupertinoActivityIndicator()],
          if (_error case final error?)
            Padding(
              padding: const EdgeInsets.only(top: 8),
              child: Text(
                error,
                key: const Key('vault-a11y-password-error'),
                style: TextStyle(fontSize: 13, color: CupertinoColors.systemRed.resolveFrom(context)),
              ),
            ),
        ],
      ),
      actions: [
        AppDialogAction(
          key: const Key('vault-a11y-password-cancel'),
          onPressed: _busy ? null : ref.read(a11yGateProvider.notifier).cancel,
          child: Text(l10n.cancel),
        ),
        AppDialogAction(
          key: const Key('vault-a11y-password-submit'),
          isDefaultAction: true,
          onPressed: _busy ? null : () => unawaited(_submit()),
          child: Text(l10n.a11yPasswordConfirm),
        ),
      ],
    );
  }
}

/// 「截屏已允许」：放开期间一直显示在顶上，可以提前结束。「5 分钟」的显示还剩多久
class _AllowanceBanner extends ConsumerStatefulWidget {
  const _AllowanceBanner({required this.allowance});

  final ScreenshotAllowance allowance;

  @override
  ConsumerState<_AllowanceBanner> createState() => _AllowanceBannerState();
}

class _AllowanceBannerState extends ConsumerState<_AllowanceBanner> {
  Timer? _tick;

  @override
  void initState() {
    super.initState();
    _tick = Timer.periodic(const Duration(seconds: 1), (_) {
      if (mounted) setState(() {});
    });
  }

  @override
  void dispose() {
    _tick?.cancel();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context);
    final left = widget.allowance.until.difference(clock.now());
    final seconds = left.isNegative ? 0 : (left.inMilliseconds / 1000).ceil();
    final time = '${seconds ~/ 60}:${(seconds % 60).toString().padLeft(2, '0')}';
    final text = widget.allowance.once ? l10n.screenshotAllowedOnce : l10n.screenshotAllowedFor(time);
    const white = CupertinoColors.white;
    return SafeArea(
      child: Align(
        alignment: Alignment.topCenter,
        child: Padding(
          padding: const EdgeInsets.only(top: 4),
          child: Semantics(
            liveRegion: true,
            child: DecoratedBox(
              key: const Key('screenshot-allowed'),
              decoration: BoxDecoration(
                color: CupertinoColors.systemOrange.resolveFrom(context),
                borderRadius: BorderRadius.circular(18),
                boxShadow: const [BoxShadow(color: Color(0x33000000), blurRadius: 8, offset: Offset(0, 2))],
              ),
              child: Padding(
                padding: const EdgeInsets.only(left: 12),
                child: Row(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    const Icon(LucideIcons.camera, size: 16, color: white),
                    const SizedBox(width: 6),
                    Text(text, style: const TextStyle(fontSize: 13, color: white)),
                    CupertinoButton(
                      key: const Key('screenshot-end'),
                      padding: const EdgeInsets.symmetric(horizontal: 12),
                      minimumSize: const Size(0, 34),
                      onPressed: ref.read(privateWindowProvider.notifier).end,
                      child: Text(
                        l10n.screenshotEnd,
                        style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w600, color: white),
                      ),
                    ),
                  ],
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}
