// 接收别的 App 分享来的内容（M12 阶段 6，docs/15-mobile-client.md 第 5.10 节）：收到的分享、保存成一篇笔记。
//
// 保存的顺序：
// 1. 每个文件复制到暂存目录（普通区的 attachment-scratch/，私密笔记本的 vault-scratch/），走和插入附件一样的准备：
//    检查、取信息和缩略图、加密进缓存、删掉明文（UploadController.prepare）。不合格的跳过，记下原因；
// 2. 文字和准备好的附件交给编辑页拼成正文（编辑器包的 composeNote：和在编辑器里插入的一样，Markdown 笔记的文字原样显示）。
//    编辑页用不了（系统 WebView 低于 126）时由 Dart 版拼成 Markdown 笔记（markdown_compose.dart，2026-12-06 定的）；
// 3. 写进本地库（私密笔记本的先加密），附件排进上传队列（带上笔记的 id），推送交给同步。
// 中途出错时，准备好的附件从缓存里删掉，不留半篇笔记。
import 'dart:async';
import 'dart:io';
import 'dart:math' as math;

import 'package:riverpod_annotation/riverpod_annotation.dart';
import 'package:sn_store/sn_store.dart';

import '../../core/editor/editor_runtime.dart';
import '../../core/platform/attachment_platform.dart';
import '../../core/platform/share_platform.dart';
import '../attachments/attachments.dart';
import '../attachments/vault_attachments.dart';
import '../editor/editor_providers.dart';
import '../instances/instances_controller.dart';
import '../library/library_actions.dart';
import '../library/library_providers.dart';
import '../library/space.dart';
import '../sync/sync_controller.dart';
import 'markdown_compose.dart';

part 'received_share.g.dart';

/// 标题的长度上限（字符），和服务端一致
const maxShareTitleChars = 500;

/// 收到、还没处理的分享。新的换掉旧的（旧的那次平台那一侧不再留着）
@Riverpod(keepAlive: true)
class IncomingShares extends _$IncomingShares {
  @override
  IncomingShare? build() {
    final platform = ref.watch(sharePlatformProvider);
    final subscription = platform.arrivals.listen((_) => unawaited(_take()));
    ref.onDispose(subscription.cancel);
    // 冷启动时分享在通知 Dart 之前就到了：先取一次
    Future.microtask(_take);
    return null;
  }

  Future<void> _take() async {
    if (!ref.mounted) return;
    final share = await ref.read(sharePlatformProvider).take();
    if (share == null || !ref.mounted) return;
    final previous = state;
    if (previous != null) unawaited(ref.read(sharePlatformProvider).release(previous.id));
    state = share.isEmpty ? null : share;
  }

  /// 处理完了（保存了、取消了）
  void dismiss(IncomingShare share) {
    // 页面拆掉时才调用：整个 App 关掉（部件测试拆界面）时这里已经不在了
    if (!ref.mounted) return;
    if (state?.id == share.id) state = null;
    unawaited(ref.read(sharePlatformProvider).release(share.id));
  }
}

/// 没有加进笔记的一个文件。[reason]：too_large、video_disabled、empty、disabled（实例没启用附件）、unreadable
class ShareSkip {
  const ShareSkip(this.name, this.reason, {this.maxBytes});

  final String name;
  final String reason;
  final int? maxBytes;
}

/// 保存不了：[noInstance]（没有当前实例）、[vaultLocked]（选的是私密笔记本，已经上了锁）、[tooLong]（正文超过上限）
enum ShareSaveFailure { noInstance, vaultLocked, tooLong }

class ShareSaveException implements Exception {
  const ShareSaveException(this.failure);

  final ShareSaveFailure failure;

  @override
  String toString() => 'ShareSaveException($failure)';
}

class ShareSaveResult {
  const ShareSaveResult(this.noteId, this.skipped);

  final String noteId;
  final List<ShareSkip> skipped;
}

/// 提前能知道的不合格（大小、实例没启用附件），页面上先标出来。视频要复制、取了类型才知道，保存时再说
ShareSkip? precheckShared(SharedItem item, SyncStateRow limits) {
  if (limits.attachmentsEnabled == false) return ShareSkip(item.name, 'disabled');
  if (item.size == 0) return ShareSkip(item.name, 'empty');
  final max = limits.attachmentMaxBytes;
  if (max != null && item.size != null && item.size! > max) return ShareSkip(item.name, 'too_large', maxBytes: max);
  if (limits.allowVideoUpload == false && (item.mime ?? '').startsWith('video/')) {
    return ShareSkip(item.name, 'video_disabled');
  }
  return null;
}

/// 当前实例的附件限额（页面上提前检查用）。没有当前实例时为 null
@riverpod
Future<SyncStateRow?> shareLimits(Ref ref) async {
  final db = await ref.watch(currentStoreProvider.future);
  return db?.readState();
}

@Riverpod(keepAlive: true)
SharedNoteSaver sharedNoteSaver(Ref ref) => SharedNoteSaver(ref);

class SharedNoteSaver {
  SharedNoteSaver(this._ref);

  final Ref _ref;

  /// 存成一篇笔记，放在 [space] 的 [folderId] 里（null 是最外层）。[items] 是要加进去的文件（用户去掉的不在里面）。
  /// [onProgress]：处理到第几个文件（从 1 开始）
  Future<ShareSaveResult> save(
    IncomingShare share, {
    required String title,
    required String text,
    required List<SharedItem> items,
    required Space space,
    String? folderId,
    void Function(int done, int total)? onProgress,
  }) async {
    final LibraryWriter writer;
    try {
      writer = await _ref.read(libraryActionsProvider(space)).writer();
    } on StateError {
      throw ShareSaveException(space == Space.vault ? ShareSaveFailure.vaultLocked : ShareSaveFailure.noInstance);
    }
    // 正文由编辑页拼；用不了时（null）由 Dart 版拼成 Markdown 笔记
    final runtime = await _editor();
    final limits = await writer.db.readState();
    final uploads = _ref.read(uploadControllerProvider.notifier);
    // 保存之后马上回到对方的 App，附件在后台接着传：第一次时先问能不能在通知栏显示进度（回到对方之后就问不了了）
    if (items.isNotEmpty) await uploads.askNotificationsOnce();
    final platform = _ref.read(sharePlatformProvider);
    final scratch = space == Space.vault
        ? await _ref.read(vaultScratchDirProvider.future)
        : await _ref.read(attachmentScratchDirProvider.future);
    final skipped = <ShareSkip>[];
    final prepared = <PreparedUpload>[];
    try {
      for (final (done, item) in items.indexed) {
        onProgress?.call(done + 1, items.length);
        if (precheckShared(item, limits) case final skip?) {
          skipped.add(skip);
          continue;
        }
        final copy = File('${scratch.path}/share-${uuidv7()}');
        try {
          await platform.copy(share.id, item.index, copy.path, maxBytes: limits.attachmentMaxBytes);
          prepared.add(await uploads.prepare(PickedFile(copy.path, item.name), space: space));
        } on ShareCopyFailed catch (error) {
          skipped.add(
            ShareSkip(
              item.name,
              error.code == 'too_large' ? 'too_large' : 'unreadable',
              maxBytes: error.code == 'too_large' ? limits.attachmentMaxBytes : null,
            ),
          );
        } on UploadRefused catch (error) {
          skipped.add(ShareSkip(item.name, error.reason, maxBytes: error.maxBytes));
        } finally {
          // 准备好的已经挪走了；不合格、出错的在这里删
          await deleteQuietly(copy);
        }
      }

      final body = await _compose(runtime, text, [for (final upload in prepared) upload.inserted]);
      final tree = await _ref.read(folderTreeProvider(space).future);
      final noteId = await writer.createNote(
        folderId: folderId != null && (tree?.contains(folderId) ?? false) ? folderId : null,
        title: _clip(title.trim()),
        body: body,
      );
      for (final upload in prepared) {
        await uploads.enqueue(upload, noteId: noteId);
      }
      _ref.read(syncControllerProvider.notifier).localChanged();
      return ShareSaveResult(noteId, skipped);
    } catch (_) {
      final files = await _ref.read(attachmentFilesProvider.future);
      for (final upload in prepared) {
        await files?.remove(upload.row.id);
      }
      rethrow;
    }
  }

  String _clip(String title) =>
      title.runes.length > maxShareTitleChars ? String.fromCharCodes(title.runes.take(maxShareTitleChars)) : title;

  /// 交给编辑页拼成正文。格式用设置里的默认类型；富文本的 schema 版本和新建的空笔记一样（不高于实例认识的）。
  /// 编辑页用不了（[runtime] 为 null）时由 Dart 版拼，只能是 Markdown 笔记
  Future<NoteBody> _compose(EditorRuntime? runtime, String text, List<InsertedAttachment> attachments) async {
    if (runtime == null) {
      final note = composeMarkdownNote(text, attachments);
      if (note.exceeded) throw const ShareSaveException(ShareSaveFailure.tooLong);
      return NoteBody(
        format: 'markdown',
        markdown: note.markdown,
        excerpt: note.excerpt,
        schemaVersion: 0,
        attachmentIds: note.attachmentIds,
      );
    }
    final format = _ref.read(libraryPreferencesProvider).defaultNoteFormat == 'markdown' ? 'markdown' : 'rich';
    final result = await runtime.request('compose', {
      'format': format,
      'text': text,
      'attachments': [for (final attachment in attachments) attachment.toJson()],
    });
    final note = (result! as Map<Object?, Object?>).cast<String, Object?>();
    if ((note['size'] as Map<Object?, Object?>?)?['exceeded'] == true) {
      throw const ShareSaveException(ShareSaveFailure.tooLong);
    }
    final record = _ref.read(instancesProvider).current;
    final bundled = _ref.read(bundledEditorSchemaProvider);
    final ids = note['attachmentIds'];
    return NoteBody(
      format: format,
      doc: format == 'rich' ? note['doc'] as String? : null,
      markdown: note['markdown'] as String? ?? '',
      excerpt: note['excerpt'] as String? ?? '',
      schemaVersion: format == 'rich' ? math.max(1, math.min(bundled, record?.editorSchema ?? bundled)) : 0,
      attachmentIds: ids is List ? [for (final id in ids) id as String] : const [],
    );
  }

  /// 编辑页建好了就用它；还在建就等（最多 30 秒），用不了（或者等不到）时为 null
  Future<EditorRuntime?> _editor() async {
    final ready = Completer<EditorRuntime?>();
    final subscription = _ref.listen<EditorState>(editorEngineProvider, (_, state) {
      if (ready.isCompleted) return;
      switch (state) {
        case EditorReady(:final runtime):
          ready.complete(runtime);
        case EditorUnavailable():
          ready.complete(null);
        case EditorWarming():
          break;
      }
    }, fireImmediately: true);
    try {
      return await ready.future.timeout(const Duration(seconds: 30), onTimeout: () => null);
    } finally {
      subscription.close();
    }
  }
}
