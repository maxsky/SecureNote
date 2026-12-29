// 更新提示（D57）：打开 App、回到前台时到了检查的时间就查一次，有新版本弹出来，更新或取消；开着应用锁时等解锁之后再弹。
// 设置 · 关于里的「立即检查更新」用同一个弹窗。
import 'dart:async';

import 'package:cupertino_ui/cupertino_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:sn_api/sn_api.dart' show AppRelease;

import '../../core/platform/update_platform.dart';
import '../../core/platform/upload_keep_alive.dart';
import '../../core/router/router.dart';
import '../../core/ui/app_dialog.dart';
import '../../core/ui/size_format.dart';
import '../../core/ui/ui_kit.dart';
import '../../domain/instances/instance_api.dart';
import '../../domain/lock/app_lock.dart';
import '../../domain/update/app_update.dart';
import '../../l10n/app_localizations.dart';

/// 包在路由的导航器外面
class UpdatePromptListener extends ConsumerStatefulWidget {
  const UpdatePromptListener({super.key, required this.child});

  final Widget child;

  @override
  ConsumerState<UpdatePromptListener> createState() => _UpdatePromptListenerState();
}

class _UpdatePromptListenerState extends ConsumerState<UpdatePromptListener> {
  late final AppLifecycleListener _lifecycle;

  /// 查到了、还没弹的（等解锁）
  AppRelease? _pending;

  @override
  void initState() {
    super.initState();
    _lifecycle = AppLifecycleListener(onResume: _check);
    ref.listenManual(appLockProvider.select((lock) => lock.locked), (_, _) => _schedule());
    ref.listenManual(updateDownloadProvider, _onProgress);
    _check();
  }

  @override
  void dispose() {
    _lifecycle.dispose();
    super.dispose();
  }

  Future<void> _check() async {
    // 放到这一帧之后：检查会改状态，不能在 build 期间改
    await Future<void>.value();
    if (!mounted) return;
    final release = await ref.read(updateCheckerProvider.notifier).checkIfDue();
    if (release == null || !mounted) return;
    _pending = release;
    _schedule();
  }

  void _schedule() {
    if (_pending == null) return;
    WidgetsBinding.instance.addPostFrameCallback((_) => _maybeShow());
    WidgetsBinding.instance.ensureVisualUpdate();
  }

  void _maybeShow() {
    final release = _pending;
    if (release == null || !mounted || ref.read(appLockProvider).locked) return;
    final navigatorContext = rootNavigatorKey.currentContext;
    if (navigatorContext == null) return;
    _pending = null;
    // 已经在下载了（在关于页里点的）
    if (ref.read(updateDownloadProvider).phase == UpdatePhase.downloading) return;
    unawaited(showUpdateDialog(navigatorContext, ref, release));
  }

  void _onProgress(UpdateProgress? previous, UpdateProgress next) {
    final failure = next.failure;
    if (failure == null || previous?.phase == UpdatePhase.failed) return;
    final l10n = AppLocalizations.of(context);
    Toast.post(switch (failure) {
      UpdateFailure.interrupted => l10n.updateFailedNetwork,
      UpdateFailure.space => l10n.updateFailedSpace,
      UpdateFailure.session => l10n.updateFailedSession,
      UpdateFailure.untrusted => l10n.updateFailedUntrusted,
      UpdateFailure.installer => l10n.updateFailedInstaller,
      UpdateFailure.other => l10n.updateFailedOther,
    });
  }

  @override
  Widget build(BuildContext context) => widget.child;
}

/// 新版本的弹窗：版本、大小、更新说明，更新或取消
Future<void> showUpdateDialog(BuildContext context, WidgetRef ref, AppRelease release) async {
  final l10n = AppLocalizations.of(context);
  final container = ProviderScope.containerOf(context, listen: false);
  final notes = l10n.localeName.startsWith('zh') ? release.notes.zh : release.notes.en;
  final accepted = await showCupertinoDialog<bool>(
    context: context,
    builder: (context) => AppDialog(
      key: const Key('update-dialog'),
      title: Text(l10n.updateTitle(release.version)),
      content: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        mainAxisSize: MainAxisSize.min,
        children: [
          Text(l10n.updateSize(formatBytes(release.size)), textAlign: TextAlign.center),
          for (final note in notes)
            Padding(
              padding: const EdgeInsets.only(top: 6),
              child: Text('· $note', textAlign: TextAlign.start),
            ),
        ],
      ),
      actions: [
        AppDialogAction(
          key: const Key('update-cancel'),
          onPressed: () => Navigator.of(context).pop(false),
          child: Text(l10n.cancel),
        ),
        AppDialogAction(
          key: const Key('update-confirm'),
          isDefaultAction: true,
          onPressed: () => Navigator.of(context).pop(true),
          child: Text(l10n.updateConfirm),
        ),
      ],
    ),
  );
  // 弹窗开着时发起它的页面可能已经不在了，之后都用 container
  if (accepted != true) {
    await container.read(updateCheckerProvider.notifier).dismiss(release.version);
    return;
  }
  // 进度在通知栏里：Android 13 起要用户同意，不同意照样下载，关于页里也看得到进度
  await container
      .read(appLockProvider.notifier)
      .whileAway(() => container.read(uploadKeepAliveProvider).askNotifications());
  try {
    await container.read(updateDownloadProvider.notifier).start(release, {
      'channel': l10n.updateNoticeChannel,
      'title': l10n.updateNoticeDownloading(release.version),
      'cancel': l10n.cancel,
      'readyTitle': l10n.updateNoticeReady(release.version),
      'readyText': l10n.updateNoticeReadyText,
      'failedTitle': l10n.updateNoticeFailed,
      'failedText': l10n.updateNoticeFailedText,
    });
    Toast.post(l10n.updateStarted);
  } on NoSessionException {
    Toast.post(l10n.updateNeedsLogin);
  }
}
