// 「验证码」标签的第一层（M13 阶段 6，docs/15-mobile-client.md 第 6.9 节）：按状态显示介绍和「启用」（服务端没启用）、
// 解锁页（上着锁）、「这台手机还没有设置」（别处启用的、这台的钥匙失效了：用旧手机扫码、输入恢复密钥，阶段 8）、
// 里面的内容（解锁了；列表在阶段 7）。「更多」里有导出、授权新手机、换恢复密钥（阶段 8）。
// 解锁之前每次进来都问一次服务端；连不上时有设备槽就显示解锁页（能离线看本地的验证码）。
//
// 解锁页一显示就自动弹一次系统验证框（刚启动、切到这个标签、自动上锁之后回来）；手动上锁、取消过的不再自动弹。
import 'dart:async';

import 'package:cupertino_ui/cupertino_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:sn_api/sn_api.dart' show ApiException, ApiFailureKind;

import '../../core/platform/otp_platform.dart';
import '../../core/ui/app_dialog.dart';
import '../../core/ui/grouped_list.dart';
import '../../core/ui/ui_kit.dart';
import '../../domain/auth/reauth.dart';
import '../../domain/instances/instances_controller.dart';
import '../../domain/lock/app_lock.dart';
import '../../domain/otp/icons/otp_icons.dart';
import '../../domain/otp/otp_items.dart';
import '../../domain/otp/otp_session.dart';
import '../../domain/vault/a11y_gate.dart';
import '../../domain/vault/private_window.dart';
import '../../l10n/app_localizations.dart';
import '../vault/reauth_dialog.dart';
import '../vault/vault_texts.dart';
import 'otp_add.dart';
import 'otp_groups.dart';
import 'otp_list.dart';
import 'otp_reorder.dart';

/// 出错时的说明。取消了验证框、取消了再次验证时为 null（不说）
String? describeOtpError(AppLocalizations l10n, Object error) => switch (error) {
  OtpKeyException(error: OtpKeyError.canceled) || ReauthCancelled() => null,
  OtpKeyException(error: OtpKeyError.lockout) => l10n.otpErrorLockout,
  OtpKeyException(error: OtpKeyError.lockoutPermanent) => l10n.otpErrorLockoutPermanent,
  OtpKeyException(error: OtpKeyError.noCredential) => l10n.otpProblemNoLockScreen,
  OtpKeyException(error: OtpKeyError.unsupported) => l10n.otpErrorUnsupported,
  OtpException(:final problem) => otpProblemText(l10n, problem),
  ApiException(kind: ApiFailureKind.network) => l10n.otpErrorOffline,
  ApiException(code: 'otp_exists') => l10n.otpErrorExists,
  ApiException(status: 409, code: 'conflict') => l10n.otpErrorChangedElsewhere,
  _ => l10n.otpErrorGeneric,
};

String otpProblemText(AppLocalizations l10n, OtpProblem problem) => switch (problem) {
  OtpProblem.noLockScreen => l10n.otpProblemNoLockScreen,
  OtpProblem.invalidated => l10n.otpProblemInvalidated,
  OtpProblem.replaced => l10n.otpProblemReplaced,
  OtpProblem.rekeyed => l10n.otpProblemRekeyed,
  OtpProblem.ward => l10n.otpProblemWard,
  OtpProblem.offline => l10n.otpProblemOffline,
};

String? otpLockReasonText(AppLocalizations l10n, OtpLockReason? reason) => switch (reason) {
  OtpLockReason.manual => l10n.otpLockedManual,
  OtpLockReason.background => l10n.otpLockedBackground,
  OtpLockReason.screenOff => l10n.otpLockedScreenOff,
  OtpLockReason.expired => l10n.otpLockedExpired,
  OtpLockReason.server => l10n.otpLockedServer,
  OtpLockReason.session || null => null,
};

/// 系统验证框上的文字。登记了几个实例时，副标题写是哪一个
OtpPromptText otpPrompt(WidgetRef ref, String title) {
  final instances = ref.read(instancesProvider);
  return OtpPromptText(title: title, subtitle: instances.records.length > 1 ? instances.current?.title : null);
}

/// 再次验证主密码（停用、重置）
Future<bool> askOtpReauth(BuildContext context) async => context.mounted && await showReauthDialog(context);

class OtpPage extends ConsumerStatefulWidget {
  const OtpPage({super.key});

  @override
  ConsumerState<OtpPage> createState() => _OtpPageState();
}

class _OtpPageState extends ConsumerState<OtpPage> {
  bool _loading = false;
  bool? _visible;

  @override
  void initState() {
    super.initState();
    if (ref.read(otpSessionProvider).phase != OtpPhase.unlocked) {
      _load();
    } else {
      _refreshIcons();
    }
  }

  /// 解锁后和实例对一次图标包的版本，Wi-Fi 下自动下载（otp_icons.dart，6 小时之内不重复问）
  void _refreshIcons() {
    unawaited(ref.read(otpIconSyncProvider.notifier).refresh());
  }

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    final visible = TickerMode.valuesOf(context).enabled;
    if (_visible == false && visible && ref.read(otpSessionProvider).phase != OtpPhase.unlocked) _load();
    _visible = visible;
  }

  Future<void> _load() async {
    if (_loading) return;
    setState(() => _loading = true);
    try {
      await ref.read(otpSessionProvider.notifier).refresh();
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _lock() => ref.read(otpSessionProvider.notifier).lock(OtpLockReason.manual);

  Future<void> _more() async {
    final l10n = AppLocalizations.of(context);
    final listing = ref.read(otpListingProvider);
    await showCupertinoModalPopup<void>(
      context: context,
      builder: (sheet) => CupertinoActionSheet(
        actions: [
          if (listing.accountCount > 1)
            CupertinoActionSheetAction(
              key: const Key('otp-reorder-start'),
              onPressed: () {
                Navigator.pop(sheet);
                ref.read(otpReorderingProvider.notifier).set(true);
              },
              child: Text(l10n.otpReorder),
            ),
          CupertinoActionSheetAction(
            key: const Key('otp-manage-groups'),
            onPressed: () {
              Navigator.pop(sheet);
              context.push('/otp/groups');
            },
            child: Text(l10n.otpManageGroups),
          ),
          CupertinoActionSheetAction(
            key: const Key('otp-recently-deleted'),
            onPressed: () {
              Navigator.pop(sheet);
              context.push('/otp/deleted');
            },
            child: Text(
              listing.deleted.isEmpty ? l10n.otpRecentlyDeleted : l10n.otpRecentlyDeletedCount(listing.deleted.length),
            ),
          ),
          CupertinoActionSheetAction(
            key: const Key('otp-new-group'),
            onPressed: () {
              Navigator.pop(sheet);
              unawaited(createOtpGroup(context, ref));
            },
            child: Text(l10n.otpNewGroup),
          ),
          CupertinoActionSheetAction(
            key: const Key('otp-export'),
            onPressed: () {
              Navigator.pop(sheet);
              context.push('/otp/export');
            },
            child: Text(l10n.otpExport),
          ),
          CupertinoActionSheetAction(
            key: const Key('otp-authorize'),
            onPressed: () {
              Navigator.pop(sheet);
              context.push('/otp/add/scan?purpose=transfer');
            },
            child: Text(l10n.otpAuthorizeDevice),
          ),
          CupertinoActionSheetAction(
            key: const Key('otp-rekey'),
            onPressed: () {
              Navigator.pop(sheet);
              context.push('/otp/rekey');
            },
            child: Text(l10n.otpRekey),
          ),
          CupertinoActionSheetAction(
            key: const Key('otp-disable'),
            isDestructiveAction: true,
            onPressed: () {
              Navigator.pop(sheet);
              unawaited(_disable());
            },
            child: Text(l10n.otpDisable),
          ),
        ],
        cancelButton: CupertinoActionSheetAction(onPressed: () => Navigator.pop(sheet), child: Text(l10n.cancel)),
      ),
    );
  }

  Future<void> _disable() async {
    final l10n = AppLocalizations.of(context);
    final ok = await showCupertinoDialog<bool>(
      context: context,
      builder: (dialog) => AppDialog(
        title: Text(l10n.otpDisableTitle),
        content: Text(l10n.otpDisableMessage),
        actions: [
          AppDialogAction(onPressed: () => Navigator.pop(dialog, false), child: Text(l10n.cancel)),
          AppDialogAction(
            key: const Key('otp-disable-confirm'),
            isDestructiveAction: true,
            onPressed: () => Navigator.pop(dialog, true),
            child: Text(l10n.otpDisableConfirm),
          ),
        ],
      ),
    );
    if (ok != true || !mounted) return;
    try {
      await ref.read(otpSessionProvider.notifier).disable(reauth: () => askOtpReauth(context));
      Toast.post(l10n.otpDisabled);
    } catch (error) {
      if (describeOtpError(l10n, error) case final text?) Toast.post(text);
    }
  }

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context);
    final phase = ref.watch(otpSessionProvider.select((s) => s.phase));
    ref.listen(otpSessionProvider.select((s) => s.phase), (previous, next) {
      if (next == OtpPhase.unknown && previous != OtpPhase.unknown) _load();
      if (next == OtpPhase.unlocked && previous != OtpPhase.unlocked) _refreshIcons();
    });
    final unlocked = phase == OtpPhase.unlocked;
    // 解锁期间看着「最近删除」，满了保留天数的彻底删除
    if (unlocked) ref.watch(otpExpiryProvider);
    final reordering = unlocked && ref.watch(otpReorderingProvider);
    final Widget body = switch (phase) {
      OtpPhase.unlocked => const OtpListView(),
      OtpPhase.locked => const OtpUnlockView(),
      OtpPhase.absent => const _OtpIntro(),
      OtpPhase.noDevice => const _OtpNoDevice(),
      OtpPhase.unsupported => EmptyState(icon: LucideIcons.circleAlert, text: l10n.otpUnsupported),
      OtpPhase.unknown when _loading => Padding(
        padding: const EdgeInsets.only(top: 96),
        child: Column(
          key: const Key('otp-loading'),
          children: [
            const CupertinoActivityIndicator(),
            const SizedBox(height: 12),
            Text(l10n.otpLoading, style: TextStyle(color: CupertinoColors.secondaryLabel.resolveFrom(context))),
          ],
        ),
      ),
      OtpPhase.unknown => Column(
        key: const Key('otp-load-error'),
        children: [
          EmptyState(icon: LucideIcons.circleAlert, text: l10n.otpLoadFailed),
          CupertinoButton(key: const Key('otp-retry'), onPressed: _load, child: Text(l10n.otpRetry)),
        ],
      ),
    };
    return CupertinoPageScaffold(
      key: const Key('otp-gate'),
      backgroundColor: CupertinoColors.systemGroupedBackground,
      navigationBar: CupertinoNavigationBar(
        middle: Text(l10n.otpName),
        leading: unlocked && !reordering
            ? CupertinoButton(
                key: const Key('otp-more'),
                padding: EdgeInsets.zero,
                onPressed: _more,
                child: Icon(LucideIcons.ellipsis, semanticLabel: l10n.otpMore),
              )
            : null,
        trailing: reordering
            ? CupertinoButton(
                key: const Key('otp-reorder-done'),
                padding: EdgeInsets.zero,
                onPressed: () => ref.read(otpReorderingProvider.notifier).set(false),
                child: Text(l10n.otpReorderDone, style: const TextStyle(fontWeight: FontWeight.w600)),
              )
            : unlocked
            ? Row(
                mainAxisSize: MainAxisSize.min,
                children: [
                  CupertinoButton(
                    key: const Key('otp-add'),
                    padding: EdgeInsets.zero,
                    onPressed: () => showOtpAddMenu(context, ref),
                    child: Icon(LucideIcons.plus, semanticLabel: l10n.otpAdd),
                  ),
                  CupertinoButton(
                    key: const Key('otp-lock'),
                    padding: const EdgeInsets.only(left: 12),
                    onPressed: _lock,
                    child: Icon(LucideIcons.lock, semanticLabel: l10n.otpLock),
                  ),
                ],
              )
            : null,
      ),
      child: SafeArea(child: reordering ? const OtpReorderView() : ListView(children: [body])),
    );
  }
}

/// 服务端没启用：说明和「启用」
class _OtpIntro extends ConsumerWidget {
  const _OtpIntro();

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l10n = AppLocalizations.of(context);
    final problem = ref.watch(otpSessionProvider.select((s) => s.problem));
    return Column(
      key: const Key('otp-intro'),
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        FormGap.top,
        if (problem != null) ...[FormAlert(otpProblemText(l10n, problem)), FormGap.block],
        FormTitle(l10n.otpIntroTitle),
        FormGap.tight,
        FormNote(l10n.otpIntroBody),
        FormGap.block,
        FormCard(
          children: [
            for (final (icon, text) in [
              (LucideIcons.fingerprintPattern, l10n.otpIntroPoint1),
              (LucideIcons.keyRound, l10n.otpIntroPoint2),
              (LucideIcons.triangleAlert, l10n.otpIntroPoint3),
            ])
              Padding(
                padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
                child: Row(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Icon(icon, size: 20, color: CupertinoColors.secondaryLabel.resolveFrom(context)),
                    const SizedBox(width: 12),
                    Expanded(child: Text(text, style: const TextStyle(fontSize: 15, height: 1.4))),
                  ],
                ),
              ),
          ],
        ),
        FormGap.button,
        PrimaryButton(
          key: const Key('otp-enable'),
          label: l10n.otpEnable,
          padding: EdgeInsets.zero,
          onPressed: () => context.push('/otp/enable'),
        ),
      ],
    );
  }
}

/// 别处启用的、这台手机的钥匙失效了：用旧手机扫码、输入恢复密钥（阶段 8）。全部丢失时可以重置
class _OtpNoDevice extends ConsumerWidget {
  const _OtpNoDevice();

  Future<void> _reset(BuildContext context, WidgetRef ref) async {
    final l10n = AppLocalizations.of(context);
    final ok = await showCupertinoDialog<bool>(
      context: context,
      builder: (dialog) => AppDialog(
        title: Text(l10n.otpResetTitle),
        content: Text(l10n.otpResetMessage),
        actions: [
          AppDialogAction(onPressed: () => Navigator.pop(dialog, false), child: Text(l10n.cancel)),
          AppDialogAction(
            key: const Key('otp-reset-confirm'),
            isDestructiveAction: true,
            onPressed: () => Navigator.pop(dialog, true),
            child: Text(l10n.otpResetConfirm),
          ),
        ],
      ),
    );
    if (ok != true || !context.mounted) return;
    try {
      await ref.read(otpSessionProvider.notifier).reset(reauth: () => askOtpReauth(context));
      Toast.post(l10n.otpResetDone);
    } catch (error) {
      if (describeOtpError(l10n, error) case final text?) Toast.post(text);
    }
  }

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l10n = AppLocalizations.of(context);
    final problem = ref.watch(otpSessionProvider.select((s) => s.problem));
    return Column(
      key: const Key('otp-no-device'),
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        FormGap.top,
        if (problem != null) ...[
          FormAlert(otpProblemText(l10n, problem), color: CupertinoColors.systemOrange),
          FormGap.block,
        ],
        FormTitle(l10n.otpNoDeviceTitle),
        FormGap.tight,
        FormNote(l10n.otpNoDeviceIntro),
        FormGap.button,
        PrimaryButton(
          key: const Key('otp-no-device-transfer'),
          label: l10n.otpNoDeviceTransfer,
          padding: EdgeInsets.zero,
          onPressed: () => context.push('/otp/transfer/receive'),
        ),
        FormLink(
          key: const Key('otp-no-device-recover'),
          label: l10n.otpNoDeviceRecover,
          onPressed: () => context.push('/otp/recover'),
        ),
        FormGap.block,
        FormLink(
          key: const Key('otp-reset'),
          label: l10n.otpReset,
          secondary: true,
          onPressed: () => _reset(context, ref),
        ),
      ],
    );
  }
}

/// 解锁页：一个按钮弹系统验证框（指纹、人脸或锁屏密码）
class OtpUnlockView extends ConsumerStatefulWidget {
  const OtpUnlockView({super.key});

  @override
  ConsumerState<OtpUnlockView> createState() => _OtpUnlockViewState();
}

class _OtpUnlockViewState extends ConsumerState<OtpUnlockView> {
  bool _prompting = false;
  bool _visible = false;
  String? _error;
  late final AppLifecycleListener _lifecycle;

  @override
  void initState() {
    super.initState();
    _lifecycle = AppLifecycleListener(onResume: _scheduleAutoPrompt);
  }

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    _visible = TickerMode.valuesOf(context).enabled;
    _scheduleAutoPrompt();
  }

  @override
  void dispose() {
    _lifecycle.dispose();
    super.dispose();
  }

  void _scheduleAutoPrompt() => WidgetsBinding.instance.addPostFrameCallback((_) => _maybeAutoPrompt());

  void _maybeAutoPrompt() {
    if (!mounted || !_visible || _prompting) return;
    if (WidgetsBinding.instance.lifecycleState != AppLifecycleState.resumed) return;
    if (ref.read(appLockProvider).hidden) return;
    if (ref.read(privateWindowProvider).covered || ref.read(a11yGateProvider).covering) return;
    if (!ref.read(otpSessionProvider.notifier).takePrompt()) return;
    _unlock();
  }

  Future<void> _unlock() async {
    if (_prompting) return;
    final l10n = AppLocalizations.of(context);
    setState(() {
      _prompting = true;
      _error = null;
    });
    try {
      await ref.read(otpSessionProvider.notifier).unlock(otpPrompt(ref, l10n.otpPromptUnlockTitle));
    } catch (error) {
      if (mounted) setState(() => _error = describeOtpError(l10n, error));
    } finally {
      if (mounted) setState(() => _prompting = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context);
    final reason = otpLockReasonText(l10n, ref.watch(otpSessionProvider.select((s) => s.lockReason)));
    ref.listen(appLockProvider.select((s) => s.hidden), (_, hidden) {
      if (!hidden) _scheduleAutoPrompt();
    });
    ref.listen(privateWindowProvider.select((s) => s.covered), (_, covered) {
      if (!covered) _scheduleAutoPrompt();
    });
    return Column(
      key: const Key('otp-unlock'),
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        FormGap.top,
        if (reason != null) ...[
          FormAlert(reason, key: const Key('otp-lock-reason'), color: CupertinoColors.systemBlue),
          FormGap.block,
        ],
        FormTitle(l10n.otpUnlockTitle),
        FormGap.tight,
        FormNote(l10n.otpUnlockIntro),
        if (_error case final error?) ...[FormGap.block, FormAlert(error, key: const Key('otp-unlock-error'))],
        FormGap.button,
        PrimaryButton(
          key: const Key('otp-unlock-submit'),
          label: l10n.otpUnlock,
          busyLabel: _prompting ? l10n.otpUnlocking : null,
          padding: EdgeInsets.zero,
          onPressed: _unlock,
        ),
      ],
    );
  }
}
