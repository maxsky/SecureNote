// 应用锁的门（docs/15-mobile-client.md 第 6 节）：包在整个 App 外面（路由的导航器、提示条、弹出的面板都在它下面）。
// 把生命周期转给 AppLock；锁着时盖上锁屏，回来时自动弹一次指纹框，取消了就点「解锁」再弹；离开时盖一层只有锁的图标的底。
// 盖着、锁着时下面的界面不接收触摸、读屏读不到，按返回键回到桌面（不是退回上一页）。
import 'dart:async';

import 'package:cupertino_ui/cupertino_ui.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';

import '../../core/platform/device_auth.dart';
import '../../core/ui/ui_kit.dart';
import '../../domain/lock/app_lock.dart';
import '../../l10n/app_localizations.dart';

/// 指纹框上的文字
AuthTexts unlockTexts(AppLocalizations l10n) => (
  title: l10n.appLockPromptUnlock,
  hint: l10n.appLockPromptHint,
  reason: l10n.appLockReasonUnlock,
  cancel: l10n.cancel,
);

class AppLockGate extends ConsumerStatefulWidget {
  const AppLockGate({super.key, required this.child});

  final Widget child;

  @override
  ConsumerState<AppLockGate> createState() => _AppLockGateState();
}

class _AppLockGateState extends ConsumerState<AppLockGate> with WidgetsBindingObserver {
  AppLock get _lock => ref.read(appLockProvider.notifier);

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    _lock.initLifecycle(WidgetsBinding.instance.lifecycleState);
    WidgetsBinding.instance.addPostFrameCallback((_) => _prompt());
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    super.dispose();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    _lock.lifecycleChanged(state);
    if (state == AppLifecycleState.resumed) _prompt();
  }

  /// 锁着时按返回键：回到桌面，不退回下面的页面
  @override
  Future<bool> didPopRoute() async {
    if (!ref.read(appLockProvider).hidden) return false;
    await SystemNavigator.pop();
    return true;
  }

  /// 回到前台、刚启动时自动弹一次指纹框（App 在前台时才弹得出来）
  void _prompt() {
    if (!mounted || WidgetsBinding.instance.lifecycleState != AppLifecycleState.resumed) return;
    if (_lock.takePrompt()) unawaited(_unlock());
  }

  Future<void> _unlock() async {
    final l10n = AppLocalizations.of(context);
    final outcome = await _lock.unlock(unlockTexts(l10n));
    if (outcome == AuthOutcome.noCredentials) Toast.post(l10n.appLockTurnedOff);
  }

  @override
  Widget build(BuildContext context) {
    final lock = ref.watch(appLockProvider);
    ref.listen(appLockProvider.select((s) => s.locked), (_, locked) {
      if (!locked) return;
      // 输入框（包括编辑器）失去焦点、收起键盘：锁着时打的字不能进到下面的笔记里
      FocusManager.instance.primaryFocus?.unfocus();
      WidgetsBinding.instance.addPostFrameCallback((_) => _prompt());
    });
    return Stack(
      fit: StackFit.expand,
      children: [
        // 结构不随锁变：下面的页面一直挂着，解锁后还在原来的地方
        ExcludeSemantics(
          excluding: lock.hidden,
          child: IgnorePointer(ignoring: lock.hidden, child: widget.child),
        ),
        if (lock.locked)
          _LockScreen(lock: lock, onUnlock: _unlock)
        else if (lock.covered)
          const LockCover(key: Key('app-lock-cover')),
      ],
    );
  }
}

/// 离开时盖的一层：底色加一把锁（应用锁、私密页面共用）
class LockCover extends StatelessWidget {
  const LockCover({super.key});

  @override
  Widget build(BuildContext context) => ColoredBox(
    color: CupertinoColors.systemGroupedBackground.resolveFrom(context),
    child: Center(child: Icon(LucideIcons.lock, size: 48, color: CupertinoColors.tertiaryLabel.resolveFrom(context))),
  );
}

class _LockScreen extends StatelessWidget {
  const _LockScreen({required this.lock, required this.onUnlock});

  final AppLockState lock;
  final VoidCallback onUnlock;

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context);
    final primary = CupertinoTheme.of(context).primaryColor;
    final label = CupertinoColors.label.resolveFrom(context);
    final secondary = CupertinoColors.secondaryLabel.resolveFrom(context);
    final problem = switch (lock.problem) {
      AuthOutcome.lockedOut => l10n.appLockLockedOut,
      AuthOutcome.failed => l10n.appLockFailed,
      _ => null,
    };
    return ColoredBox(
      key: const Key('app-lock-screen'),
      color: CupertinoColors.systemGroupedBackground.resolveFrom(context),
      child: SafeArea(
        child: Center(
          child: Padding(
            padding: const EdgeInsets.symmetric(horizontal: 32),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                Container(
                  width: 88,
                  height: 88,
                  decoration: BoxDecoration(color: primary.withValues(alpha: 0.12), shape: BoxShape.circle),
                  child: Icon(LucideIcons.lock, size: 40, color: primary),
                ),
                const SizedBox(height: 20),
                Semantics(
                  header: true,
                  child: Text(
                    l10n.appTitle,
                    style: TextStyle(fontSize: 24, fontWeight: FontWeight.w600, color: label),
                  ),
                ),
                const SizedBox(height: 6),
                Text(l10n.appLockLocked, style: TextStyle(fontSize: 15, color: secondary)),
                const SizedBox(height: 36),
                SizedBox(
                  width: 220,
                  child: CupertinoButton.filled(
                    key: const Key('app-lock-unlock'),
                    onPressed: lock.unlocking ? null : onUnlock,
                    child: Row(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        const Icon(LucideIcons.fingerprint, size: 20),
                        const SizedBox(width: 8),
                        Text(l10n.appLockUnlock),
                      ],
                    ),
                  ),
                ),
                if (problem != null) ...[
                  const SizedBox(height: 16),
                  Text(
                    problem,
                    key: const Key('app-lock-problem'),
                    textAlign: TextAlign.center,
                    style: TextStyle(fontSize: 14, color: CupertinoColors.systemRed.resolveFrom(context)),
                  ),
                ],
              ],
            ),
          ),
        ),
      ),
    );
  }
}
