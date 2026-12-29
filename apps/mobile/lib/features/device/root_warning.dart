// root 提示（M13 阶段 1，docs/05-threat-model.md 第 8.6 节，D45）：每次启动 App 检查一次，有强信号或中等信号、又没选
// 「不再提醒」时弹一次提醒框，列出命中了哪几项；开着应用锁时等解锁之后再弹。只是提醒，不阻止使用。
// 有强信号时说「可能已被 root」，只有中等信号时说「发现了 root 工具的痕迹」。判断在 domain/device/root_check.dart。
import 'package:cupertino_ui/cupertino_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/router/router.dart';
import '../../core/ui/app_dialog.dart';
import '../../core/ui/text_join.dart';
import '../../core/ui/ui_kit.dart';
import '../../domain/device/root_check.dart';
import '../../domain/lock/app_lock.dart';
import '../../l10n/app_localizations.dart';

/// 注入痕迹的类别（RootSignals.kt 的 INJECTION_MARKERS）给人看的名字
String injectionName(AppLocalizations l10n, String kind) => switch (kind) {
  'frida' => 'Frida',
  'lsposed' => 'LSPosed / Vector',
  'xposed' => 'Xposed',
  'zygisk' => 'Zygisk',
  'riru' => 'Riru',
  'kernelsu' => 'KernelSU',
  'apatch' => 'APatch',
  'magisk' => 'Magisk',
  'substrate' => 'Substrate',
  'adb' => l10n.rootInjectionAdb,
  _ => kind,
};

/// 命中的一项怎么说
String rootHitText(AppLocalizations l10n, RootHit hit) => switch (hit.kind) {
  RootHitKind.suExecutable => l10n.rootHitSuExecutable(hit.detail ?? 'su'),
  RootHitKind.rootManager => l10n.rootHitRootManager(hit.detail ?? ''),
  RootHitKind.bootloaderUnlocked => l10n.rootHitBootloaderUnlocked,
  RootHitKind.bootNotVerified => l10n.rootHitBootNotVerified,
  RootHitKind.injection => l10n.rootHitInjection(
    l10n.items([
      for (final kind in (hit.detail ?? '').split(','))
        if (kind.isNotEmpty) injectionName(l10n, kind),
    ]),
  ),
  RootHitKind.framework => l10n.rootHitFramework(hit.detail ?? ''),
  RootHitKind.hider => l10n.rootHitHider(hit.detail ?? ''),
  RootHitKind.revokedAttestation => l10n.rootHitRevoked,
  RootHitKind.suNotExecutable => l10n.rootHitSuNotExecutable(hit.detail ?? 'su'),
  RootHitKind.debuggable => l10n.rootHitDebuggable,
  RootHitKind.testKeys => l10n.rootHitTestKeys,
};

String _hitList(AppLocalizations l10n, Iterable<RootHit> hits) =>
    l10n.items([for (final hit in hits) rootHitText(l10n, hit)]);

/// 设置里「root 检测」下面的说明：这次的检查结果、密钥证明的结论
String rootStatusText(AppLocalizations l10n, AsyncValue<RootAssessment?> value) {
  if (value.isLoading) return l10n.settingsRootChecking;
  final assessment = value.value;
  if (assessment == null) return l10n.settingsRootUnavailable;
  final weak = assessment.weakHits;
  return l10n.sentences([
    if (assessment.warn) l10n.settingsRootFound(_hitList(l10n, assessment.warnHits)) else l10n.settingsRootClean,
    if (weak.isNotEmpty) l10n.settingsRootWeak(_hitList(l10n, weak)),
    switch (assessment.issue) {
      null => l10n.settingsRootAttested(
        assessment.deviceLocked == true ? l10n.settingsRootLocked : l10n.settingsRootUnlocked,
        switch (assessment.verifiedBootState) {
          0 => l10n.settingsRootBootVerified,
          1 => l10n.settingsRootBootSelfSigned,
          2 => l10n.settingsRootBootUnverified,
          _ => l10n.settingsRootBootFailed,
        },
      ),
      final issue => l10n.settingsRootUnattested(switch (issue) {
        AttestationIssue.error => l10n.settingsRootIssueError,
        AttestationIssue.badChain => l10n.settingsRootIssueBadChain,
        AttestationIssue.notGoogle => l10n.settingsRootIssueNotGoogle,
        AttestationIssue.revoked => l10n.settingsRootIssueRevoked,
        AttestationIssue.unreadable => l10n.settingsRootIssueUnreadable,
        AttestationIssue.challenge => l10n.settingsRootIssueChallenge,
        AttestationIssue.software => l10n.settingsRootIssueSoftware,
        AttestationIssue.noRootOfTrust => l10n.settingsRootIssueNoRootOfTrust,
      }),
    },
  ]);
}

/// 包在路由的导航器外面：检查有了结果、应用锁解开了，就弹一次提醒框（这次启动只弹一次）
class RootWarningListener extends ConsumerStatefulWidget {
  const RootWarningListener({super.key, required this.child});

  final Widget child;

  @override
  ConsumerState<RootWarningListener> createState() => _RootWarningListenerState();
}

class _RootWarningListenerState extends ConsumerState<RootWarningListener> {
  /// 这次启动已经处理过（弹过，或者不用弹）
  bool _done = false;

  @override
  void initState() {
    super.initState();
    // 检查从启动时就开始（不等打开设置页）
    ref.listenManual(rootAssessmentProvider, (_, _) => _schedule(), fireImmediately: true);
    ref.listenManual(appLockProvider.select((lock) => lock.locked), (_, _) => _schedule());
  }

  void _schedule() {
    if (_done) return;
    WidgetsBinding.instance.addPostFrameCallback((_) => _maybeShow());
  }

  void _maybeShow() {
    if (_done || !mounted) return;
    final value = ref.read(rootAssessmentProvider);
    if (value.isLoading) return;
    final assessment = value.value;
    if (assessment == null || !assessment.warn || !ref.read(rootWarningProvider)) {
      _done = true;
      return;
    }
    // 开着应用锁：解锁之后再弹
    if (ref.read(appLockProvider).locked) return;
    final navigatorContext = rootNavigatorKey.currentContext;
    if (navigatorContext == null) return;
    _done = true;
    showRootWarning(navigatorContext, ref, assessment);
  }

  @override
  Widget build(BuildContext context) => widget.child;
}

/// 提醒框：列出命中的各项（强的在前），「不再提醒」关掉这一项
Future<void> showRootWarning(BuildContext context, WidgetRef ref, RootAssessment assessment) async {
  final l10n = AppLocalizations.of(context);
  final mute = await showCupertinoDialog<bool>(
    context: context,
    builder: (context) => AppDialog(
      key: const Key('root-warning'),
      title: Text(assessment.rooted ? l10n.rootWarningTitle : l10n.rootWarningToolsTitle),
      content: Text(
        assessment.rooted
            ? l10n.rootWarningBody(_hitList(l10n, assessment.hits))
            : l10n.rootWarningToolsBody(_hitList(l10n, assessment.hits)),
      ),
      actions: [
        AppDialogAction(
          key: const Key('root-warning-mute'),
          onPressed: () => Navigator.of(context).pop(true),
          child: Text(l10n.rootWarningMute),
        ),
        AppDialogAction(
          key: const Key('root-warning-ok'),
          isDefaultAction: true,
          onPressed: () => Navigator.of(context).pop(false),
          child: Text(l10n.rootWarningOk),
        ),
      ],
    ),
  );
  if (mute != true) return;
  await ref.read(rootWarningProvider.notifier).set(false);
  Toast.post(l10n.rootWarningMuted);
}
