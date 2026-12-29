// 「移入私密笔记本」「移出到普通区」（M11 阶段 8，照 Web 的 useZoneMove.ts 和移动端的 ZoneMoveDialog.vue）。
// 一个对话框走完三步：确认（写明明文还会留在哪里）→ 进行中（进度，关不掉：中途停下只会留下两边各一份）→ 结果。
// 全都顺利时不用再点一次，直接提示一句；不顺利的如实说：没带过去的附件、没移过去的笔记、服务器上原来的那份还没删掉。
// 移入时可以勾「同时删除现有的全部备份」（实例启用了附件、现在有备份时才有），移完之后删，要再次验证主密码。
// 上次没做完的移动（M12，D44，照 Web）：私密笔记本一解锁就问一句（[zoneResumeFlow]，私密页调用），写明上次移的是什么、
// 还剩几篇；「继续」接着做（之后同样是进度 → 结果），「放弃」删掉记录、不再问。从菜单开始新的移动时有没做完的，先问那一次。
import 'dart:async';

import 'package:cupertino_ui/cupertino_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:sn_api/sn_api.dart';
import 'package:sn_store/sn_store.dart' show AttachmentRejected, SyncBusyException, SyncStatus;

import '../../core/ui/dialogs.dart';
import '../../core/ui/ui_kit.dart';
import '../../domain/attachments/attachments.dart' show UploadRefused;
import '../../domain/auth/reauth.dart';
import '../../domain/instances/instance_api.dart';
import '../../domain/library/space.dart';
import '../../domain/vault/zone_move.dart';
import '../../domain/vault/zone_sides.dart';
import '../../l10n/app_localizations.dart';
import 'reauth_dialog.dart';
import 'vault_entry.dart';
import '../../core/ui/app_dialog.dart';

enum ZoneLineType { success, warning, error }

class ZoneLine {
  const ZoneLine(this.type, this.text);

  final ZoneLineType type;
  final String text;

  @override
  String toString() => '${type.name}: $text';
}

/// 顺带删除全部备份的结果：没要求删（null）、删了（[purged]）、没删成（[kept] 是原因）
class BackupsOutcome {
  const BackupsOutcome.purged() : kept = null;
  const BackupsOutcome.kept(String this.kept);

  final String? kept;
}

/// 把移动的结果写成几行给人看的话（和 Web 的 summarizeMove 一样）。全是 success 的话不用单独确认
List<ZoneLine> summarizeMove(
  AppLocalizations l10n, {
  required bool inward,
  MoveResult? note,
  FolderMoveResult? folder,
  BackupsOutcome? backups,
}) {
  final lines = <ZoneLine>[];
  var lost = 0;
  var pending = false;
  if (note != null) {
    lines.add(ZoneLine(ZoneLineType.success, inward ? l10n.zoneInMovedNote : l10n.zoneOutMovedNote));
    lost = note.lostAttachments;
    pending = note.sourcePending;
    // 中断期间在别处改过：原来的那份故意没删，删了会丢掉那些修改
    if (note.changedElsewhere) {
      lines.add(
        ZoneLine(ZoneLineType.warning, inward ? l10n.zoneInChangedElsewhere(1) : l10n.zoneOutChangedElsewhere(1)),
      );
    }
  } else if (folder != null) {
    lines.add(
      ZoneLine(
        ZoneLineType.success,
        inward ? l10n.zoneInMovedFolder(folder.moved) : l10n.zoneOutMovedFolder(folder.moved),
      ),
    );
    lost = folder.lostAttachments;
    pending = folder.sourcePending;
    if (folder.changedElsewhere > 0) {
      lines.add(
        ZoneLine(
          ZoneLineType.warning,
          inward
              ? l10n.zoneInChangedElsewhere(folder.changedElsewhere)
              : l10n.zoneOutChangedElsewhere(folder.changedElsewhere),
        ),
      );
    }
    if (folder.failed.isNotEmpty) lines.add(ZoneLine(ZoneLineType.error, l10n.zoneFailedNotes(folder.failed.length)));
    if (folder.folderKept) lines.add(ZoneLine(ZoneLineType.warning, l10n.zoneFolderKept));
  }
  // 移入时这意味着明文还在服务器上（下次同步时删）：一定要让人看到
  if (pending) {
    lines.add(ZoneLine(ZoneLineType.warning, inward ? l10n.zoneInSourcePending : l10n.zoneOutSourcePending));
  }
  if (lost > 0) lines.add(ZoneLine(ZoneLineType.warning, l10n.zoneLostAttachments(lost)));
  if (backups case final backups?) {
    if (backups.kept case final reason?) {
      lines.add(ZoneLine(ZoneLineType.warning, l10n.zoneInBackupsKept(reason)));
    } else {
      lines.add(ZoneLine(ZoneLineType.success, l10n.zoneInBackupsPurged));
    }
  }
  return lines;
}

/// 移动没做成的原因
String describeZoneError(AppLocalizations l10n, Object error, {bool inward = false}) {
  if (error is MoveSourceGone) return l10n.zoneGone;
  if (error is MoveUnsynced) return l10n.zoneUnsynced;
  // 移入时中断：原来的明文和分享链接还在普通区，要写明（2026-12-08 安全自查）
  if (error is MoveInterrupted) return inward ? l10n.zoneInInterrupted : l10n.zoneInterrupted;
  return l10n.zoneFailed(zoneReason(l10n, error));
}

String zoneReason(AppLocalizations l10n, Object error) {
  switch (error) {
    case ZoneNotReady() || StateError():
      // 钥匙没了（上锁了）的 StateError 也在这里
      return l10n.zoneReasonLocked;
    case ZoneOffline(:final status):
      return status == SyncStatus.needsLogin ? l10n.zoneReasonNeedsLogin : l10n.zoneReasonOffline;
    case NoSessionException():
      return l10n.zoneReasonNeedsLogin;
    case SyncBusyException():
      return l10n.zoneReasonBusy;
    case UploadRefused(:final reason):
      return switch (reason) {
        'too_large' => l10n.zoneReasonTooLarge,
        'video_disabled' => l10n.zoneReasonVideoDisabled,
        _ => l10n.zoneReasonRefused(reason),
      };
    case AttachmentRejected(:final code):
      return switch (code) {
        'too_large' => l10n.zoneReasonTooLarge,
        'storage_full' => l10n.zoneReasonStorageFull,
        'attachment_type_disabled' => l10n.zoneReasonVideoDisabled,
        _ => l10n.zoneReasonRefused(code),
      };
    case MoveRefused(:final code):
      return l10n.zoneReasonRefused(code ?? '?');
    case ApiException(:final kind, :final code):
      if (kind == ApiFailureKind.network || kind == ApiFailureKind.cancelled) return l10n.zoneReasonOffline;
      if (kind == ApiFailureKind.unauthenticated) return l10n.zoneReasonNeedsLogin;
      if (code == 'vault_locked') return l10n.zoneReasonLocked;
      return l10n.zoneReasonRefused(code ?? kind.name);
  }
  return l10n.zoneReasonOther;
}

/// 从菜单进来：移入时私密笔记本没解锁就先问要不要过去，否则打开确认框。[folder]：移的是文件夹。
/// 返回有没有移过去（笔记页据此关掉自己）
Future<bool> zoneMoveFlow(
  BuildContext context,
  WidgetRef ref, {
  required bool folder,
  required String id,
  required String name,
}) async {
  final l10n = AppLocalizations.of(context);
  final from = SpaceScope.of(context);
  if (!ref.read(zoneMoverProvider).ready) {
    final go = await showConfirm(
      context,
      title: l10n.zoneNeedUnlockTitle,
      message: l10n.zoneNeedUnlock,
      confirmText: l10n.zoneGoUnlock,
      confirmKey: const Key('zone-go-unlock'),
    );
    if (go && context.mounted) openVault(context, ref);
    return false;
  }
  if (!context.mounted) return false;
  // 上次的还没做完：先问那一次，不同时开始新的
  if (await zoneResumeFlow(context, ref)) return false;
  if (!context.mounted) return false;
  final moved = await showCupertinoDialog<bool>(
    context: context,
    builder: (context) => _ZoneMoveDialog(from: from, folder: folder, id: id, name: name),
  );
  return moved ?? false;
}

/// 正在问「接着做吗」：私密页和菜单可能同时想问
var _asking = false;

/// 上次没做完的移动：私密笔记本解锁着、有记录时问一句。返回问了没有
Future<bool> zoneResumeFlow(BuildContext context, WidgetRef ref) async {
  if (_asking) return true;
  _asking = true;
  try {
    final pending = await ref.read(zoneMoverProvider).pending();
    if (pending == null || !context.mounted) return false;
    await showCupertinoDialog<bool>(
      context: context,
      builder: (context) => _ZoneMoveDialog(
        from: pending.direction == 'in' ? Space.normal : Space.vault,
        folder: pending.kind == 'folder',
        id: '',
        name: pending.name,
        pending: pending,
      ),
    );
    return true;
  } finally {
    _asking = false;
  }
}

enum _Phase { confirm, resume, running, done }

class _ZoneMoveDialog extends ConsumerStatefulWidget {
  const _ZoneMoveDialog({required this.from, required this.folder, required this.id, required this.name, this.pending});

  final Space from;
  final bool folder;
  final String id;
  final String name;

  /// 问「接着做吗」时是上次没做完的那一次
  final PendingMove? pending;

  @override
  ConsumerState<_ZoneMoveDialog> createState() => _ZoneMoveDialogState();
}

class _ZoneMoveDialogState extends ConsumerState<_ZoneMoveDialog> {
  late var _phase = widget.pending == null ? _Phase.confirm : _Phase.resume;
  bool _canPurgeBackups = false;
  bool _purgeBackups = false;
  String _progress = '';

  /// 0–1；还不知道总数时为 null
  double? _fraction;
  List<ZoneLine> _lines = const [];
  bool _moved = false;

  bool get _inward => widget.from == Space.normal;

  @override
  void initState() {
    super.initState();
    // 「同时删除现有的全部备份」只在移入、实例启用了附件、并且真的有备份时才提供
    if (_inward && widget.pending == null) {
      unawaited(
        ref.read(zoneMoverProvider).hasBackups().then((has) {
          if (mounted && _phase == _Phase.confirm) setState(() => _canPurgeBackups = has);
        }),
      );
    }
  }

  Future<void> _run() async {
    if (_phase != _Phase.confirm) return;
    final l10n = AppLocalizations.of(context);
    final mover = ref.read(zoneMoverProvider);
    final purgeBackups = _canPurgeBackups && _purgeBackups;
    setState(() {
      _phase = _Phase.running;
      _progress = l10n.zonePreparing;
      _fraction = null;
    });
    List<ZoneLine> lines;
    try {
      if (widget.folder) {
        final result = await mover.moveFolder(
          widget.from,
          widget.id,
          purgeBackups: purgeBackups,
          onProgress: (done, total) {
            if (!mounted) return;
            setState(() {
              _progress = l10n.zoneFolderProgress(done, total);
              _fraction = total > 0 ? done / total : 1;
            });
          },
        );
        _moved = result.moved > 0 || result.failed.isEmpty;
        lines = summarizeMove(l10n, inward: _inward, folder: result, backups: purgeBackups ? await _purge(l10n) : null);
      } else {
        final result = await mover.moveNote(
          widget.from,
          widget.id,
          purgeBackups: purgeBackups,
          onProgress: (progress) {
            if (!mounted) return;
            setState(() {
              _progress = _stageText(l10n, progress);
              _fraction = null;
            });
          },
        );
        _moved = true;
        lines = summarizeMove(l10n, inward: _inward, note: result, backups: purgeBackups ? await _purge(l10n) : null);
      }
    } catch (error) {
      lines = [ZoneLine(ZoneLineType.error, describeZoneError(l10n, error, inward: _inward))];
      // 中断了：记录里记着要删备份，接着做完时再删
      if (error is MoveInterrupted && purgeBackups) lines.add(ZoneLine(ZoneLineType.warning, l10n.zoneBackupsPending));
    }
    await _finish(lines);
  }

  String _stageText(AppLocalizations l10n, MoveProgress progress) => switch (progress.stage) {
    MoveStage.reading => l10n.zoneStageReading,
    MoveStage.attachments => l10n.zoneStageAttachments(progress.done, progress.total),
    MoveStage.creating => l10n.zoneStageCreating,
    MoveStage.purging => l10n.zoneStagePurging,
  };

  /// 接着做上次没做完的那次移动
  Future<void> _resume() async {
    if (_phase != _Phase.resume) return;
    final l10n = AppLocalizations.of(context);
    setState(() {
      _phase = _Phase.running;
      _progress = l10n.zonePreparing;
      _fraction = null;
    });
    List<ZoneLine> lines;
    try {
      final result = await ref
          .read(zoneMoverProvider)
          .resume(
            onNote: (progress) {
              if (mounted) setState(() => _progress = _stageText(l10n, progress));
            },
            onFolder: (done, total) {
              if (!mounted) return;
              setState(() {
                _progress = l10n.zoneFolderProgress(done, total);
                _fraction = total > 0 ? done / total : 1;
              });
            },
          );
      _moved = true;
      if (result == null || (result.note == null && result.folder == null)) {
        lines = [ZoneLine(ZoneLineType.success, l10n.zoneResumed)];
      } else {
        // 那次移入时选了删除全部备份：做完了才删（照样要再次验证）
        final backups = result.purgeBackups ? await _purge(l10n) : null;
        lines = summarizeMove(
          l10n,
          inward: result.direction == 'in',
          note: result.note,
          folder: result.folder,
          backups: backups,
        );
      }
    } catch (error) {
      final pending = widget.pending;
      lines = [ZoneLine(ZoneLineType.error, describeZoneError(l10n, error, inward: pending?.direction == 'in'))];
      if (error is MoveInterrupted && pending != null && pending.purgeBackups) {
        lines.add(ZoneLine(ZoneLineType.warning, l10n.zoneBackupsPending));
      }
    }
    await _finish(lines);
  }

  /// 放弃上次没做完的移动：删掉记录，不再问
  Future<void> _discard() async {
    if (_phase != _Phase.resume) return;
    final purgeBackups = widget.pending?.purgeBackups ?? false;
    if (!purgeBackups) Navigator.of(context).pop(false);
    await ref.read(zoneMoverProvider).discard().catchError((Object _) {});
    // 那次移入时选了删除全部备份：放弃了就不会再删，在对话框里说一声
    if (purgeBackups && mounted) {
      final l10n = AppLocalizations.of(context);
      setState(() {
        _phase = _Phase.done;
        _lines = [ZoneLine(ZoneLineType.warning, l10n.zoneDiscardBackups)];
      });
    }
  }

  /// 全都顺利时只提示一句，否则显示结果
  Future<void> _finish(List<ZoneLine> lines) async {
    if (!mounted) return;
    if (lines.every((line) => line.type == ZoneLineType.success)) {
      final separator = Localizations.localeOf(context).languageCode == 'zh' ? '；' : '; ';
      Navigator.of(context).pop(_moved);
      Toast.post(lines.map((line) => line.text).join(separator));
      return;
    }
    setState(() {
      _phase = _Phase.done;
      _lines = lines;
    });
  }

  /// 删除全部备份：要最近再次验证过主密码
  Future<BackupsOutcome> _purge(AppLocalizations l10n) async {
    try {
      await ref.read(zoneMoverProvider).purgeBackups(() async => mounted && await showReauthDialog(context));
      return const BackupsOutcome.purged();
    } on ReauthCancelled {
      return BackupsOutcome.kept(l10n.zoneBackupsKeptCancelled);
    } catch (error) {
      return BackupsOutcome.kept(zoneReason(l10n, error));
    }
  }

  /// 关掉对话框。问「接着做吗」时关掉的话下次解锁还会问
  void _close() {
    if (_phase != _Phase.running) Navigator.of(context).pop(_moved);
  }

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context);
    final title = switch (_phase) {
      _Phase.done => l10n.zoneResultTitle,
      _Phase.resume => l10n.zoneResumeTitle,
      _ when widget.folder => _inward ? l10n.zoneInFolderTitle : l10n.zoneOutFolderTitle,
      _ => _inward ? l10n.zoneInNoteTitle : l10n.zoneOutNoteTitle,
    };
    return PopScope(
      canPop: false,
      onPopInvokedWithResult: (didPop, _) {
        if (!didPop) _close();
      },
      child: AppDialog(
        key: Key('zone-move-dialog-${_phase.name}'),
        title: Text(title),
        content: switch (_phase) {
          _Phase.confirm => _confirmContent(context, l10n),
          _Phase.resume => _resumeContent(context, l10n),
          _Phase.running => _runningContent(context, l10n),
          _Phase.done => _doneContent(context),
        },
        actions: switch (_phase) {
          _Phase.confirm => [
            AppDialogAction(key: const Key('zone-move-cancel'), onPressed: _close, child: Text(l10n.cancel)),
            AppDialogAction(
              key: const Key('zone-move-confirm'),
              isDefaultAction: _inward,
              isDestructiveAction: !_inward,
              onPressed: _run,
              child: Text(_inward ? l10n.zoneMoveIn : l10n.zoneMoveOut),
            ),
          ],
          _Phase.resume => [
            AppDialogAction(
              key: const Key('zone-resume-discard'),
              onPressed: _discard,
              child: Text(l10n.zoneResumeDiscard),
            ),
            AppDialogAction(
              key: const Key('zone-resume-continue'),
              isDefaultAction: true,
              onPressed: _resume,
              child: Text(l10n.zoneResumeContinue),
            ),
          ],
          _Phase.running => const [],
          _Phase.done => [
            AppDialogAction(
              key: const Key('zone-move-close'),
              isDefaultAction: true,
              onPressed: _close,
              child: Text(l10n.zoneClose),
            ),
          ],
        },
      ),
    );
  }

  Widget _confirmContent(BuildContext context, AppLocalizations l10n) {
    final messages = [
      if (widget.folder)
        _inward ? l10n.zoneInFolder(widget.name) : l10n.zoneOutFolder(widget.name)
      else
        _inward ? l10n.zoneInNote(widget.name) : l10n.zoneOutNote(widget.name),
      _inward ? l10n.zoneInResidue : l10n.zoneOutResidue,
      if (_inward) widget.folder ? l10n.zoneInFolderShares : l10n.zoneInNoteShares,
      if (widget.folder) l10n.zoneTrashedGoAlong,
    ];
    final hint = TextStyle(fontSize: 12, color: CupertinoColors.secondaryLabel.resolveFrom(context));
    return Padding(
      padding: const EdgeInsets.only(top: 8),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          for (final (index, message) in messages.indexed)
            Padding(
              padding: EdgeInsets.only(top: index == 0 ? 0 : 8),
              child: Text(message, key: Key('zone-move-message-$index'), textAlign: TextAlign.start),
            ),
          if (_canPurgeBackups)
            Padding(
              padding: const EdgeInsets.only(top: 12),
              child: GestureDetector(
                behavior: HitTestBehavior.opaque,
                onTap: () => setState(() => _purgeBackups = !_purgeBackups),
                child: Row(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    CupertinoCheckbox(
                      key: const Key('zone-move-purge-backups'),
                      value: _purgeBackups,
                      onChanged: (value) => setState(() => _purgeBackups = value ?? false),
                    ),
                    Expanded(
                      child: Padding(
                        padding: const EdgeInsets.only(top: 10),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(l10n.zonePurgeBackups, textAlign: TextAlign.start),
                            const SizedBox(height: 4),
                            Text(l10n.zonePurgeBackupsHint, style: hint, textAlign: TextAlign.start),
                          ],
                        ),
                      ),
                    ),
                  ],
                ),
              ),
            ),
        ],
      ),
    );
  }

  /// 「上次把……时中断了」：方向、笔记还是文件夹、有没有名称，各写整句
  static String _resumeOpening(AppLocalizations l10n, PendingMove pending) {
    final name = pending.name;
    final folder = pending.kind == 'folder';
    if (pending.direction == 'in') {
      if (folder) return name.isEmpty ? l10n.zoneInResumeFolderUnnamed : l10n.zoneInResumeFolder(name);
      return name.isEmpty ? l10n.zoneInResumeNoteUnnamed : l10n.zoneInResumeNote(name);
    }
    if (folder) return name.isEmpty ? l10n.zoneOutResumeFolderUnnamed : l10n.zoneOutResumeFolder(name);
    return name.isEmpty ? l10n.zoneOutResumeNoteUnnamed : l10n.zoneOutResumeNote(name);
  }

  Widget _resumeContent(BuildContext context, AppLocalizations l10n) {
    final pending = widget.pending!;
    final separator = Localizations.localeOf(context).languageCode == 'zh' ? '' : ' ';
    final message = [
      _resumeOpening(l10n, pending),
      pending.left > 0 ? l10n.zoneResumeLeft(pending.left) : l10n.zoneResumeOnlyFolder,
    ].join(separator);
    return Padding(
      padding: const EdgeInsets.only(top: 8),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(message, key: const Key('zone-resume-message'), textAlign: TextAlign.start),
          if (pending.purgeBackups) ...[
            const SizedBox(height: 8),
            Text(l10n.zoneResumeBackups, key: const Key('zone-resume-backups'), textAlign: TextAlign.start),
          ],
          const SizedBox(height: 8),
          Text(
            pending.direction == 'in' ? l10n.zoneInDiscardHint : l10n.zoneDiscardHint,
            style: TextStyle(fontSize: 12, color: CupertinoColors.secondaryLabel.resolveFrom(context)),
            textAlign: TextAlign.start,
          ),
        ],
      ),
    );
  }

  Widget _runningContent(BuildContext context, AppLocalizations l10n) {
    final fraction = _fraction;
    return Padding(
      key: const Key('zone-move-progress'),
      padding: const EdgeInsets.only(top: 8),
      child: Column(
        children: [
          Text(_progress, key: const Key('zone-move-progress-text')),
          const SizedBox(height: 12),
          if (fraction == null) const CupertinoActivityIndicator() else _ProgressBar(fraction),
          const SizedBox(height: 12),
          Text(
            l10n.zoneRunningHint,
            style: TextStyle(fontSize: 12, color: CupertinoColors.secondaryLabel.resolveFrom(context)),
          ),
        ],
      ),
    );
  }

  Widget _doneContent(BuildContext context) => Padding(
    padding: const EdgeInsets.only(top: 8),
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        for (final line in _lines)
          Padding(
            padding: const EdgeInsets.only(top: 6),
            child: Row(
              key: Key('zone-move-line-${line.type.name}'),
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Padding(
                  padding: const EdgeInsets.only(top: 2, right: 8),
                  child: Icon(
                    switch (line.type) {
                      ZoneLineType.success => LucideIcons.circleCheck,
                      ZoneLineType.warning => LucideIcons.triangleAlert,
                      ZoneLineType.error => LucideIcons.circleX,
                    },
                    size: 16,
                    color: _lineColor(line.type).resolveFrom(context),
                  ),
                ),
                Expanded(child: Text(line.text, textAlign: TextAlign.start)),
              ],
            ),
          ),
      ],
    ),
  );

  static CupertinoDynamicColor _lineColor(ZoneLineType type) => switch (type) {
    ZoneLineType.success => CupertinoColors.systemGreen,
    ZoneLineType.warning => CupertinoColors.systemOrange,
    ZoneLineType.error => CupertinoColors.systemRed,
  };
}

/// 移动文件夹时的进度条
class _ProgressBar extends StatelessWidget {
  const _ProgressBar(this.fraction);

  final double fraction;

  @override
  Widget build(BuildContext context) => ClipRRect(
    borderRadius: BorderRadius.circular(2),
    child: SizedBox(
      height: 4,
      child: Stack(
        children: [
          Positioned.fill(child: ColoredBox(color: CupertinoColors.systemFill.resolveFrom(context))),
          FractionallySizedBox(
            widthFactor: fraction.clamp(0, 1),
            heightFactor: 1,
            child: ColoredBox(color: CupertinoTheme.of(context).primaryColor),
          ),
        ],
      ),
    ),
  );
}
