// 普通区和私密笔记本在移动里各自要做的事（zone_move.dart 的 [ZoneSide]），以及一次移动的前后（M11 阶段 8，
// docs/09-sync-protocol.md 第 9 节）：
// - 先同步一次，原来那份的改动都推上去、正文是最新的；
// - 在同步的租约里做（期间前台不同步、后台的周期任务等着），私密笔记本不因离开 App、满 8 小时上锁，屏幕常亮
//   （屏幕超时熄灭会让私密笔记本上锁）；息屏、手动上锁照样马上锁，做到一半的那篇按「最坏两边各一份」收场；
// - 新建：写进本地库（私密的先加密）、排进队列，马上推，没被接受就撤销；删除原来的：本地删掉、排一个带安全清除的
//   彻底删除，马上推，推不上去留在队列里；
// - 附件：取出明文放进暂存目录（私密的先下载密文、解密；上锁、App 启动时整个清掉），在另一边准备好（私密的先加密）、
//   不排队直接传完；原来那份的附件在本机的缓存（普通区的是明文）随后删掉；
// - 做完同步一次：别的设备这期间的改动、被一并删除的附件都靠它带回来；
// - 开始之前把记录存进本地库（sync_state.zone_move），断网、上锁、App 被关掉之后，解锁私密笔记本时问要不要接着做
//   （zone_move.dart 的开头，D44）。
import 'dart:async';
import 'dart:io';

import 'package:drift/drift.dart' show Value;
import 'package:riverpod_annotation/riverpod_annotation.dart';
import 'package:sn_api/sn_api.dart';
import 'package:sn_crypto/sn_crypto.dart' as sc;
import 'package:sn_store/sn_store.dart';

import '../../core/platform/attachment_platform.dart';
import '../../core/platform/window_guard.dart';
import '../../data/store/store_keys.dart' show StoreLockedException;
import '../attachments/attachments.dart';
import '../attachments/vault_attachments.dart';
import '../auth/reauth.dart';
import '../instances/instance_api.dart';
import '../library/space.dart';
import '../sync/sync_controller.dart';
import 'vault_session.dart';
import 'zone_move.dart' as zone;
import 'zone_move.dart'
    show FolderMoveResult, MovableFile, MovableNote, MoveJob, MoveJobStore, MoveProgress, MoveResult, ZoneSnapshot;

part 'zone_sides.g.dart';

/// 私密笔记本上着锁（或者还没创建）：移不了
class ZoneNotReady implements Exception {
  const ZoneNotReady();
}

/// 开始之前的那次同步没成功（连不上之类），没有移动
class ZoneOffline implements Exception {
  const ZoneOffline(this.status);

  final SyncStatus? status;
}

/// 一次移动里两边共用的
class _Env {
  _Env({
    required this.db,
    required this.engine,
    required this.client,
    required this.files,
    required this.uploads,
    required this.scratch,
    required this.attachments,
  });

  final StoreDatabase db;
  final SyncEngine engine;
  final ApiClient client;
  final AttachmentFiles files;
  final UploadController uploads;

  /// 转存的附件的明文放在这里（私密附件的暂存目录下，上锁、App 启动时整个清掉）
  final Directory scratch;

  /// 实例启用了附件
  final bool attachments;
}

abstract class _Side implements zone.ZoneSide {
  _Side(this.env);

  final _Env env;

  Space get space;
  LibraryWriter get library;

  /// 推私密流的新建时要用
  VaultCipher? get cipher => null;

  /// 有没推上去的改动，或者引用的附件还在上传队列里
  Future<bool> _unsynced(String noteId, List<String> attachmentIds) async {
    if ((await env.db.pendingFor(noteId)).isNotEmpty) return true;
    if (attachmentIds.isEmpty) return false;
    final uploading = await (env.db.select(env.db.uploads)..where((t) => t.id.isIn(attachmentIds))).get();
    return uploading.isNotEmpty;
  }

  /// 暂存目录里的一个新文件
  Future<File> _scratchFile() async {
    await env.scratch.create(recursive: true);
    return File('${env.scratch.path}/${uuidv7()}');
  }

  @override
  bool get canUpload => env.attachments;

  @override
  Future<String> upload(MovableFile file) async {
    try {
      final prepared = await env.uploads.prepare(PickedFile(file.path, file.name), space: space);
      await env.uploads.uploadNow(env.client, prepared);
      return prepared.inserted.id;
    } finally {
      // 准备的时候已经挪走了（普通区的挪进缓存，私密的加密之后删掉）；没走到那一步的在这里删
      await deleteQuietly(File(file.path));
    }
  }

  /// 刚写进本地库的新建推上去；没被接受（或者出了错）就撤销：本地删掉，队列里的也删掉
  Future<void> _pushCreated(String id, {required bool folder}) async {
    final PushOutcome outcome;
    try {
      outcome = await env.engine.pushNow(space.scope, id, vault: cipher);
    } catch (_) {
      await library.dropImported(id, folder: folder);
      rethrow;
    }
    if (!outcome.accepted) {
      await library.dropImported(id, folder: folder);
      throw zone.MoveRefused(outcome.code ?? outcome.status);
    }
  }

  /// 推上去；推不上去就留在队列里（下次同步时推）。返回推上去了没有
  Future<bool> _pushQuietly(String id) async {
    try {
      return (await env.engine.pushNow(space.scope, id, vault: cipher)).accepted;
    } catch (_) {
      return false;
    }
  }

  @override
  Future<void> createNote(MovableNote note, String? folderId, {required String id}) async {
    await library.importNote(
      id: id,
      folderId: folderId,
      title: note.title,
      pinned: note.pinned,
      body: NoteBody(
        format: note.format,
        doc: note.doc,
        markdown: note.markdown,
        excerpt: note.excerpt,
        schemaVersion: note.schemaVersion,
        attachmentIds: note.attachmentIds,
      ),
      createdAt: note.createdAt,
      updatedAt: note.updatedAt,
    );
    await _pushCreated(id, folder: false);
  }

  @override
  Future<void> createFolder({
    required String id,
    required String name,
    String? parentId,
    String? sortKey,
    required int createdAt,
    required int updatedAt,
  }) async {
    await library.importFolder(
      id: id,
      name: name,
      parentId: parentId,
      sortKey: sortKey,
      createdAt: createdAt,
      updatedAt: updatedAt,
    );
    await _pushCreated(id, folder: true);
  }

  @override
  Future<void> trashNote(String id) async {
    await library.deleteNote(id);
    await _pushQuietly(id);
  }

  @override
  Future<void> trashFolder(String id) async {
    await library.deleteFolder(id);
    await _pushQuietly(id);
  }

  @override
  Future<bool> purgeNote(String id) async {
    await library.purgeNote(id, secure: true);
    return _pushQuietly(id);
  }

  @override
  Future<bool> purgeFolder(String id) async {
    await library.purgeFolder(id);
    return _pushQuietly(id);
  }

  @override
  Future<void> forgetAttachments(Iterable<String> ids) => env.files.removeAll(ids);

  /// 附件的文件：本机有就用，没有就下载（[vault]：私密的，密文原样放；普通的加密存放）。服务端已经没有了返回 null
  Future<CachedFile?> _fetch(String id, {bool vault = false}) async {
    try {
      return await env.files.fetch(env.client, id, vault: vault);
    } on ApiException catch (error) {
      if (error.status == 404 || error.status == 410) return null;
      rethrow;
    }
  }
}

class _NormalSide extends _Side {
  _NormalSide(super.env, this.library);

  @override
  final LocalLibrary library;

  @override
  Space get space => Space.normal;

  @override
  Future<MovableNote?> read(String id) async {
    final note = await env.db.noteById(id);
    if (note == null) return null;
    var content = await env.db.contentById(id);
    if (content == null || content.baseVersion < note.contentVersion) {
      await env.engine.fetchContentNow(id);
      content = await env.db.contentById(id);
    }
    if (content == null) throw StateError('the content of $id is not available');
    final attachmentIds = zone.attachmentIdsOf(content.format, content.doc, content.markdown);
    if (await _unsynced(id, attachmentIds)) throw const zone.MoveUnsynced();
    return MovableNote(
      title: note.title,
      excerpt: note.excerpt,
      format: content.format,
      schemaVersion: content.schemaVersion,
      pinned: note.pinned,
      createdAt: note.createdAt,
      updatedAt: note.updatedAt,
      doc: content.format == 'rich' ? content.doc : null,
      markdown: content.markdown,
      attachmentIds: attachmentIds,
      trashed: note.deletedAt != null,
      changeSeq: note.changeSeq,
    );
  }

  @override
  Future<({int changeSeq, bool unsynced})?> state(String id) async {
    final note = await env.db.noteById(id);
    if (note == null) return null;
    return (changeSeq: note.changeSeq, unsynced: (await env.db.pendingFor(id)).isNotEmpty);
  }

  @override
  Future<bool> exists(String id) async => await env.db.noteById(id) != null;

  @override
  Future<ZoneSnapshot> snapshot() async {
    final folders = await env.db.select(env.db.folders).get();
    final notes = await env.db.select(env.db.notes).get();
    return ZoneSnapshot(
      folders: folders,
      notes: [for (final note in notes) (id: note.id, folderId: note.folderId, trashed: note.deletedAt != null)],
    );
  }

  @override
  Future<MovableFile?> fetchAttachment(String id) async {
    if (!attachmentIdPattern.hasMatch(id)) return null;
    final row = await (env.db.select(env.db.attachments)..where((t) => t.id.equals(id))).getSingleOrNull();
    if (row == null || row.status != 'committed') return null;
    final file = await _fetch(id);
    if (file == null) return null;
    // 缓存里的那份不动（没移成的话还要用），解密一份去转存
    final copy = await _scratchFile();
    await file.copyTo(copy);
    return MovableFile(copy.path, row.name.isEmpty ? id : row.name);
  }
}

class _VaultSide extends _Side {
  _VaultSide(super.env, this.handle, this.crypto);

  final VaultHandle handle;
  final sc.SnCrypto crypto;

  @override
  VaultLibrary get library => handle.library;

  @override
  VaultCipher get cipher => handle.cipher;

  @override
  Space get space => Space.vault;

  @override
  Future<MovableNote?> read(String id) async {
    final note = await env.db.vaultNoteById(id);
    if (note == null) return null;
    var content = await env.db.vaultContentById(id);
    if (content == null || content.baseVersion < note.contentVersion) {
      await env.engine.fetchVaultContentNow(id);
      content = await env.db.vaultContentById(id);
    }
    if (content == null) throw StateError('the content of $id is not available');
    final meta = handle.cipher.noteMeta(note);
    final body = handle.cipher.content(note, content);
    final doc = body.format == 'rich' ? body.docJson : null;
    final attachmentIds = zone.attachmentIdsOf(body.format, doc, body.markdown);
    if (await _unsynced(id, attachmentIds)) throw const zone.MoveUnsynced();
    return MovableNote(
      title: meta.title,
      excerpt: meta.excerpt,
      format: body.format,
      schemaVersion: content.schemaVersion,
      pinned: note.pinned,
      createdAt: note.createdAt,
      updatedAt: note.updatedAt,
      doc: doc,
      markdown: body.markdown,
      attachmentIds: attachmentIds,
      trashed: note.deletedAt != null,
      changeSeq: note.changeSeq,
    );
  }

  @override
  Future<({int changeSeq, bool unsynced})?> state(String id) async {
    final note = await env.db.vaultNoteById(id);
    if (note == null) return null;
    return (changeSeq: note.changeSeq, unsynced: (await env.db.pendingFor(id)).isNotEmpty);
  }

  @override
  Future<bool> exists(String id) async => await env.db.vaultNoteById(id) != null;

  @override
  Future<ZoneSnapshot> snapshot() async {
    // 文件夹的名称解开了的（解不开的是「无法解密的文件夹」）；笔记按行来，解不开的也算在里面（移不过去，原来的文件夹留着）
    final index = await handle.reader.read();
    final notes = await env.db.select(env.db.vaultNotes).get();
    return ZoneSnapshot(
      folders: index.folders,
      notes: [for (final note in notes) (id: note.id, folderId: note.folderId, trashed: note.deletedAt != null)],
    );
  }

  @override
  Future<MovableFile?> fetchAttachment(String id) async {
    if (!attachmentIdPattern.hasMatch(id)) return null;
    final row = await (env.db.select(env.db.vaultAttachments)..where((t) => t.id.equals(id))).getSingleOrNull();
    if (row == null || row.status != 'committed') return null;
    final VaultAttachmentKey key;
    try {
      key = openVaultAttachment(
        handle,
        id: id,
        wrappedDek: row.wrappedDek,
        metaEnc: row.metaEnc,
        noncePrefix: row.noncePrefix,
      );
    } on sc.DecryptError {
      // 解不开的附件本来就看不了：当作没带过去
      return null;
    }
    final sealed = await _fetch(id, vault: true);
    if (sealed == null) return null;
    final plain = await _scratchFile();
    try {
      await crypto.decryptFile(key.dek, key.noncePrefix, key.aad, sealed.file.path, plain.path);
    } on sc.DecryptError {
      await deleteQuietly(plain);
      return null;
    }
    return MovableFile(plain.path, key.meta.name.isEmpty ? id : key.meta.name);
  }
}

@Riverpod(keepAlive: true)
ZoneMover zoneMover(Ref ref) => ZoneMover(ref);

/// 记录存在本地库里（sync_state.zone_move）：库是加密的，手机锁着时打不开
class _DbJobStore implements MoveJobStore {
  _DbJobStore(this.db);

  final StoreDatabase db;

  @override
  Future<void> save(MoveJob job) => db.writeState(SyncStateCompanion(zoneMove: Value(job.encode())));

  @override
  Future<void> clear() => db.writeState(const SyncStateCompanion(zoneMove: Value(null)));
}

/// 上次没做完的移动（被关掉了、断了网，或者私密笔记本被上锁）
class PendingMove {
  const PendingMove({
    required this.direction,
    required this.kind,
    required this.name,
    required this.left,
    this.purgeBackups = false,
  });

  /// 移入时选了删除全部备份、还没删（接着做完时再删）
  final bool purgeBackups;

  /// in：移入私密笔记本；out：移出到普通区
  final String direction;

  /// note 或 folder
  final String kind;

  /// 笔记的标题或文件夹的名称，读不到时为空
  final String name;

  /// 还没做完的笔记篇数。0 表示只差删除原来的文件夹
  final int left;
}

/// 接着做的结果：[note]、[folder] 有一个
class ResumedMove {
  const ResumedMove({required this.direction, this.note, this.folder, this.purgeBackups = false});

  final String direction;

  /// 那次移入时选了删除全部备份：做完了，该删了
  final bool purgeBackups;
  final MoveResult? note;
  final FolderMoveResult? folder;
}

typedef _Action<T> = Future<T> Function(
  zone.ZoneSide from,
  zone.ZoneSide to,
  MoveJobStore store,
  zone.IsInterruption interrupted,
);

/// 普通区和私密笔记本之间移动的入口：普通区这一侧是移入私密笔记本，私密笔记本那一侧是移出到普通区
class ZoneMover {
  ZoneMover(this._ref);

  final Ref _ref;

  /// 另一边此刻能接收：私密笔记本已经创建、解锁着
  bool get ready => _ref.read(vaultSessionProvider).handle != null;

  static String _direction(Space from) => from == Space.normal ? 'in' : 'out';

  /// 把 [from] 里的一篇笔记移到另一边，放在最外层
  /// [purgeBackups]：移入时选了删除全部备份，记进记录（删由调用方在做完之后做）
  Future<MoveResult> moveNote(
    Space from,
    String id, {
    void Function(MoveProgress progress)? onProgress,
    bool purgeBackups = false,
  }) => _run(_direction(from), (source, target, store, interrupted) async {
    final job = zone.noteJob(
      _direction(from),
      id,
      uuidv7(),
      DateTime.now().millisecondsSinceEpoch,
      purgeBackups: purgeBackups,
    );
    await store.save(job);
    return zone.runNoteJob(source, target, job, store, interrupted, onProgress: onProgress);
  });

  /// 把 [from] 里的一个文件夹（连同下面的文件夹和笔记）移到另一边，放在最外层。进度是处理了几篇笔记
  Future<FolderMoveResult> moveFolder(
    Space from,
    String id, {
    void Function(int done, int total)? onProgress,
    bool purgeBackups = false,
  }) => _run(_direction(from), (source, target, store, interrupted) async {
    final now = DateTime.now().millisecondsSinceEpoch;
    final job = zone.folderJob(_direction(from), await source.snapshot(), id, uuidv7, now, purgeBackups: purgeBackups);
    await store.save(job);
    return zone.runFolderJob(source, target, job, store, interrupted, onProgress: onProgress);
  });

  /// 上次没做完的移动。私密笔记本上着锁、没有记录时为 null。名称在这里从两边读（记录里没有）
  Future<PendingMove?> pending() async {
    final handle = _ref.read(vaultSessionProvider).handle;
    if (handle == null || handle.disposed) return null;
    final db = await _ref.read(currentStoreProvider.future);
    if (db == null) return null;
    final job = MoveJob.tryParse((await db.readState()).zoneMove);
    if (job == null) return null;
    var name = '';
    try {
      final normalId = job.direction == 'in' ? job.rootId : job.notes.firstOrNull?.newId;
      final vaultId = job.direction == 'in' ? job.notes.firstOrNull?.newId : job.rootId;
      if (job.kind == 'note') {
        final normal = normalId == null ? null : await db.noteById(normalId);
        final vault = vaultId == null ? null : await db.vaultNoteById(vaultId);
        name = normal?.title ?? (vault == null ? '' : handle.cipher.noteMeta(vault).title);
      } else {
        final root = job.folders.firstOrNull;
        final normalFolder = job.direction == 'in' ? job.rootId : root?.newId;
        final vaultFolder = job.direction == 'in' ? root?.newId : job.rootId;
        final rows = await db.select(db.folders).get();
        name = rows.where((row) => row.id == normalFolder).firstOrNull?.name ?? '';
        if (name.isEmpty) {
          final index = await handle.reader.read();
          name = index.folders.where((row) => row.id == vaultFolder).firstOrNull?.name ?? '';
        }
      }
    } catch (_) {
      // 名称只是给人看的：读不到也照样问
    }
    return PendingMove(
      direction: job.direction,
      kind: job.kind,
      name: name,
      left: job.notesLeft,
      purgeBackups: job.purgeBackups,
    );
  }

  /// 接着做上次没做完的移动。记录已经没有了时返回 null
  Future<ResumedMove?> resume({
    void Function(MoveProgress progress)? onNote,
    void Function(int done, int total)? onFolder,
  }) async {
    final db = await _ref.read(currentStoreProvider.future);
    final job = db == null ? null : MoveJob.tryParse((await db.readState()).zoneMove);
    if (job == null) return null;
    return _run(job.direction, (source, target, store, interrupted) async {
      // 在租约里再读一次：之前的那次同步之后，记录还是这一份
      final current = MoveJob.tryParse((await db!.readState()).zoneMove);
      if (current == null) return ResumedMove(direction: job.direction);
      return current.kind == 'note'
          ? ResumedMove(
              direction: current.direction,
              note: await zone.runNoteJob(source, target, current, store, interrupted, onProgress: onNote),
              purgeBackups: current.purgeBackups,
            )
          : ResumedMove(
              direction: current.direction,
              folder: await zone.runFolderJob(source, target, current, store, interrupted, onProgress: onFolder),
              purgeBackups: current.purgeBackups,
            );
    });
  }

  /// 放弃上次没做完的移动：删掉记录，不再问
  Future<void> discard() async {
    final db = await _ref.read(currentStoreProvider.future);
    if (db != null) await _DbJobStore(db).clear();
  }

  /// 出错时是不是「中断」：断网、私密笔记本被上锁（423、钥匙没了）、手机锁着本地库关了、别人拿着同步的租约
  bool _interrupted(Object error) {
    if (error is ApiException &&
        (error.kind == ApiFailureKind.network ||
            error.kind == ApiFailureKind.cancelled ||
            error.kind == ApiFailureKind.sessionLocked ||
            error.status == 423)) {
      return true;
    }
    if (error is ZoneNotReady || error is SyncBusyException || error is StoreLockedException) return true;
    final handle = _ref.read(vaultSessionProvider).handle;
    return handle == null || handle.disposed;
  }

  Future<T> _run<T>(String direction, _Action<T> action) async {
    final session = _ref.read(vaultSessionProvider.notifier);
    if (session.handle == null) throw const ZoneNotReady();
    final window = _ref.read(windowPlatformProvider);
    return session.keepUnlocked(() async {
      unawaited(window.setKeepScreenOn(true));
      try {
        // 先同步一次：原来那份的改动推上去、正文是最新的；排着的附件也先传完。接着做时，上次建好了没来得及记下的
        // 新笔记也在这一次拉下来
        final sync = _ref.read(syncControllerProvider.notifier);
        await sync.syncNow();
        await _ref.read(uploadControllerProvider.notifier).kick();
        final status = _ref.read(syncControllerProvider).status;
        if (status != SyncStatus.ok) throw ZoneOffline(status);
        final handle = session.handle;
        if (handle == null || handle.disposed) throw const ZoneNotReady();
        final crypto = await _ref.read(snCryptoProvider.future);
        final files = await _ref.read(attachmentFilesProvider.future);
        final library = await _ref.read(localLibraryProvider.future);
        final scratch = await _ref.read(vaultScratchDirProvider.future);
        if (files == null || library == null) throw const NoSessionException();
        return await sync.exclusive((engine, client) async {
          final state = await files.db.readState();
          final env = _Env(
            db: files.db,
            engine: engine,
            client: client,
            files: files,
            uploads: _ref.read(uploadControllerProvider.notifier),
            scratch: Directory('${scratch.path}/moving'),
            attachments: state.attachmentsEnabled ?? true,
          );
          final normal = _NormalSide(env, library);
          final vault = _VaultSide(env, handle, crypto);
          final store = _DbJobStore(files.db);
          return direction == 'in'
              ? action(normal, vault, store, _interrupted)
              : action(vault, normal, store, _interrupted);
        });
      } finally {
        unawaited(window.setKeepScreenOn(false));
      }
    });
  }

  /// 移入时可以「同时删除现有的全部备份」：实例启用了附件（备份放在存储桶里），并且现在有备份。问不到时当作没有
  Future<bool> hasBackups() async {
    try {
      final db = await _ref.read(currentStoreProvider.future);
      if (db == null || (await db.readState()).attachmentsEnabled != true) return false;
      final list = await _ref.read(instanceApiProvider)((api) => api.backups.listBackups());
      return list.backups.isNotEmpty;
    } catch (_) {
      return false;
    }
  }

  /// 删除现有的全部备份。服务端要求最近再次验证过主密码，要验证时调 [prompt]；取消时抛出 [ReauthCancelled]
  Future<void> purgeBackups(Future<bool> Function() prompt) =>
      withReauth(() => _ref.read(instanceApiProvider)((api) => api.backups.deleteAllBackups()), prompt);
}
