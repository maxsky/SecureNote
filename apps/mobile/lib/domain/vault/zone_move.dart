// 普通区与私密笔记本之间的移动（M11 阶段 8，docs/09-sync-protocol.md 第 9 节，docs/05-threat-model.md 第 6 节）。
// 顺序照 Web 的 zone-move.ts、zone-sides.ts；这里只管顺序，两边具体怎么读写在 zone_sides.dart。
//
// 两边的数据形态不同（一边明文、一边密文），「移动」不是改一个字段，而是在另一边用新的 id 重建，确认推上去了，再把
// 原来的彻底删除（带「安全清除」）。不沿用原来的 id：沿用的话，服务端可以把新的密文和它见过的明文标题对应起来。
//
// 顺序保证了不丢数据：新建的那份没推上去时撤销，原来的原封不动；最坏的情况是两边各有一份。
// 和 Web 不一样的地方（App 的写入先进本地库再推，D43）：
// - 原来那份有没推上去的改动（被拒绝的、等着重试的）、或者有附件还没传完的，这篇不移；
// - 删除原来的那份推不上去（断网、上了锁）时留在队列里，下次同步时删（Web 是让人自己去删）。
//
// 中途断了能接着做（M12，D44，照 Web 的 zone-move.ts）：开始之前把要移的条目和预先生成的新 id 写成一份记录（[MoveJob]，
// 存在本地库里），每做完一步存一次。记录里只有 id、所在的文件夹、在不在回收站、做到了哪一步，没有标题、正文。
// 断网、私密笔记本被上锁、App 被关掉算中断，记录留着，下次解锁私密笔记本后问要不要接着做。接着做时：转存过的附件
// 不再传；新的那篇可能建好了还没来得及记下，按 id 查一下（之前的那次同步会把服务端有的拉下来），有了就不再建；
// 删原来的之前核对它的序号和有没有没推上去的改动，读出来之后变了就不删（两边各一份）；删原来的文件夹之前核对里面的
// 东西，中断期间多了记录里没有的就不删。
import 'dart:convert';

import 'package:sn_store/sn_store.dart' show FolderRow;

/// 一篇笔记的全部内容（明文）
class MovableNote {
  const MovableNote({
    required this.title,
    required this.excerpt,
    required this.format,
    required this.schemaVersion,
    required this.pinned,
    required this.createdAt,
    required this.updatedAt,
    required this.doc,
    required this.markdown,
    required this.attachmentIds,
    this.trashed = false,
    this.changeSeq = 0,
  });

  final String title;
  final String excerpt;
  final String format;
  final int schemaVersion;
  final bool pinned;
  final int createdAt;
  final int updatedAt;

  /// 富文本笔记的 JSON；Markdown 笔记为 null
  final String? doc;
  final String markdown;

  /// 正文引用的附件
  final List<String> attachmentIds;

  /// 在原来那一边的回收站里：到了另一边也放进回收站
  final bool trashed;

  /// 本地这一行的序号（服务端给的）：删除原来的之前再核对一次，变了说明在别处改过
  final int changeSeq;

  /// 正文里的附件换成新的 id；没带过去的不声明引用（在正文里显示为占位）
  MovableNote withAttachments(Map<String, String> ids) => MovableNote(
    title: title,
    excerpt: excerpt,
    format: format,
    schemaVersion: schemaVersion,
    pinned: pinned,
    createdAt: createdAt,
    updatedAt: updatedAt,
    doc: doc == null ? null : replaceIds(doc!, ids),
    markdown: replaceIds(markdown, ids),
    attachmentIds: [for (final id in attachmentIds) ?ids[id]],
    trashed: trashed,
    changeSeq: changeSeq,
  );
}

/// 转存途中的一个附件的明文：暂存目录里的文件，交给另一边之后就不在了
class MovableFile {
  const MovableFile(this.path, this.name);

  final String path;

  /// 原来的文件名
  final String name;
}

/// 一边的全部文件夹和笔记，含回收站里的（移动整个文件夹时用）
class ZoneSnapshot {
  const ZoneSnapshot({required this.folders, required this.notes});

  /// 私密笔记本的是解开之后的（解不开的名称是「无法解密的文件夹」）
  final List<FolderRow> folders;
  final List<({String id, String? folderId, bool trashed})> notes;
}

/// 一边在移动里要做的事（zone_sides.dart）
abstract interface class ZoneSide {
  /// 读出一篇笔记的全部内容（明文），回收站里的也能读。已经不在了返回 null。有没推上去的改动、附件还没传完时
  /// 抛出 [MoveUnsynced]
  Future<MovableNote?> read(String id);

  /// 这一篇此刻的序号、有没有没推上去的改动；已经不在了返回 null。删除原来的之前核对用
  Future<({int changeSeq, bool unsynced})?> state(String id);

  /// 本地有没有这一篇（之前的同步已经把服务端有的拉下来了）：上次可能建好了，还没来得及记下就中断了
  Future<bool> exists(String id);

  Future<ZoneSnapshot> snapshot();

  /// 这一边能放附件（实例启用了附件）
  bool get canUpload;

  /// 取一个附件的明文，放在暂存目录里。文件已经不在了（或者解不开）返回 null；取的过程出了别的错就抛出，这篇先不移
  Future<MovableFile?> fetchAttachment(String id);

  /// 把附件传到这一边（私密笔记本的先加密），马上传完，返回新 id
  Future<String> upload(MovableFile file);

  /// 用 [id] 新建一篇笔记，放在 [folderId] 里（null 是最外层），推上去；没被接受时撤销并抛出 [MoveRefused]
  Future<void> createNote(MovableNote note, String? folderId, {required String id});

  /// 用 [id] 新建文件夹，推上去；没被接受时撤销并抛出 [MoveRefused]。[sortKey] 为 null 时排在同级的最后
  Future<void> createFolder({
    required String id,
    required String name,
    String? parentId,
    String? sortKey,
    required int createdAt,
    required int updatedAt,
  });

  /// 放进回收站（原来就在回收站里的）。放不进去不算移动失败
  Future<void> trashNote(String id);
  Future<void> trashFolder(String id);

  /// 把已经移走的笔记彻底删除，带「安全清除」。本地马上删掉；返回 false 表示服务端那边没推上去，留在队列里下次同步时删
  Future<bool> purgeNote(String id);

  /// 把已经移空的文件夹彻底删除。返回值同 [purgeNote]
  Future<bool> purgeFolder(String id);

  /// 这些附件在本机的缓存不要了（移走的笔记原来的附件；没建成的笔记刚传上去的附件）
  Future<void> forgetAttachments(Iterable<String> ids);
}

enum MoveStage { reading, attachments, creating, purging }

class MoveProgress {
  const MoveProgress(this.stage, this.done, this.total);

  final MoveStage stage;
  final int done;
  final int total;
}

class MoveResult {
  const MoveResult({
    required this.id,
    required this.lostAttachments,
    required this.sourcePending,
    this.changedElsewhere = false,
  });

  /// 另一边新笔记的 id
  final String id;

  /// 没能带过去的附件个数（文件已经不在，或者另一边不能放附件）
  final int lostAttachments;

  /// 新的那份已经在另一边，原来的那份本地删了，服务端那边还没删掉（排在队列里，下次同步时删）
  final bool sourcePending;

  /// 中断之后接着做时发现原来的那份在别处改过（或者本机又有没推上去的改动）：没删，两边各一份
  final bool changedElsewhere;
}

class FolderMoveResult {
  const FolderMoveResult({
    required this.moved,
    required this.lostAttachments,
    required this.failed,
    required this.sourcePending,
    this.changedElsewhere = 0,
    this.folderKept = false,
  });

  final int moved;
  final int lostAttachments;

  /// 没能移过去的笔记的 id，它们和原来的文件夹都还在原处
  final List<String> failed;

  /// 有原来的笔记、文件夹在服务端还没删掉（排在队列里）
  final bool sourcePending;

  /// 中断之后接着做时发现在别处改过、原来的没删的笔记篇数
  final int changedElsewhere;

  /// 原来的文件夹没删：有在别处改过的笔记，或者里面多了中断期间放进去的东西（没移过去的笔记另算在 [failed] 里）
  final bool folderKept;
}

/// 要移动的已经不在了
class MoveSourceGone implements Exception {
  const MoveSourceGone();
}

/// 原来那份有没推上去的改动（被拒绝、等着重试），或者有附件还没传完：这篇不移
class MoveUnsynced implements Exception {
  const MoveUnsynced();
}

/// 另一边没有接受新建的那份（被拒绝），[code] 是服务端给的错误码
class MoveRefused implements Exception {
  const MoveRefused(this.code);

  final String? code;

  @override
  String toString() => 'MoveRefused($code)';
}

/// 断网、私密笔记本被上锁：停下来了，记录还在，下次解锁后可以接着做
class MoveInterrupted implements Exception {
  const MoveInterrupted(this.reason);

  final Object reason;

  @override
  String toString() => 'MoveInterrupted($reason)';
}

/// 一篇笔记做到了哪一步（和 Web 的 NoteStage 一样，只是 App 删除原来的那份不会失败，推不上去时记 [JobNote.sourcePending]）
enum NoteStage { pending, creating, created, done, gone, kept, failed }

const _settled = {NoteStage.done, NoteStage.gone, NoteStage.kept, NoteStage.failed};

class JobNote {
  JobNote({
    required this.id,
    required this.folderId,
    required this.newId,
    this.trashed = false,
    this.stage = NoteStage.pending,
    this.sourceSeq,
    Map<String, String>? attachments,
    this.lost = 0,
    this.sourcePending = false,
  }) : attachments = attachments ?? {};

  factory JobNote.fromJson(Map<String, Object?> json) => JobNote(
    id: json['id']! as String,
    folderId: json['folderId'] as String?,
    newId: json['newId']! as String,
    trashed: json['trashed'] as bool? ?? false,
    stage: NoteStage.values.byName(json['stage']! as String),
    sourceSeq: json['sourceSeq'] as int?,
    attachments: (json['attachments'] as Map? ?? const {}).cast<String, String>(),
    lost: json['lost'] as int? ?? 0,
    sourcePending: json['sourcePending'] as bool? ?? false,
  );

  final String id;

  /// 原来那一边所在的文件夹（移动整个文件夹时）；单篇移动时为 null
  final String? folderId;
  final String newId;
  final bool trashed;
  NoteStage stage;

  /// 读出来时的序号
  int? sourceSeq;

  /// 已经转存的附件：原来的 id → 新的 id
  final Map<String, String> attachments;
  int lost;

  /// 原来的那份本地删了，服务端那边还没删掉
  bool sourcePending;

  Map<String, Object?> toJson() => {
    'id': id,
    'folderId': folderId,
    'newId': newId,
    'trashed': trashed,
    'stage': stage.name,
    'sourceSeq': sourceSeq,
    'attachments': attachments,
    'lost': lost,
    'sourcePending': sourcePending,
  };
}

class JobFolder {
  JobFolder({
    required this.id,
    required this.parentId,
    required this.newId,
    required this.sortKey,
    required this.createdAt,
    required this.updatedAt,
    this.trashed = false,
    this.created = false,
  });

  factory JobFolder.fromJson(Map<String, Object?> json) => JobFolder(
    id: json['id']! as String,
    parentId: json['parentId'] as String?,
    newId: json['newId']! as String,
    sortKey: json['sortKey'] as String?,
    createdAt: json['createdAt']! as int,
    updatedAt: json['updatedAt']! as int,
    trashed: json['trashed'] as bool? ?? false,
    created: json['created'] as bool? ?? false,
  );

  final String id;
  final String? parentId;
  final String newId;

  /// 另一边的排序键：最上面那个为 null（建的时候排在另一边最外层的最后），下面的保持原来的
  final String? sortKey;
  final int createdAt;
  final int updatedAt;
  final bool trashed;
  bool created;

  Map<String, Object?> toJson() => {
    'id': id,
    'parentId': parentId,
    'newId': newId,
    'sortKey': sortKey,
    'createdAt': createdAt,
    'updatedAt': updatedAt,
    'trashed': trashed,
    'created': created,
  };
}

/// 一次移动的记录。名称、标题、正文都不在里面，用时从原来那一边读
class MoveJob {
  MoveJob({
    required this.direction,
    required this.kind,
    required this.rootId,
    required this.folders,
    required this.notes,
    required this.startedAt,
    this.purgeBackups = false,
  });

  factory MoveJob.fromJson(Map<String, Object?> json) => MoveJob(
    direction: json['direction']! as String,
    kind: json['kind']! as String,
    rootId: json['rootId']! as String,
    folders: [for (final item in json['folders']! as List) JobFolder.fromJson((item as Map).cast())],
    notes: [for (final item in json['notes']! as List) JobNote.fromJson((item as Map).cast())],
    startedAt: json['startedAt']! as int,
    purgeBackups: json['purgeBackups'] == true,
  );

  /// 读出来的记录；格式不认识（以后的版本写的）时为 null
  static MoveJob? tryParse(String? text) {
    if (text == null) return null;
    try {
      final json = (jsonDecode(text) as Map).cast<String, Object?>();
      return json['v'] == 1 ? MoveJob.fromJson(json) : null;
    } on Object {
      return null;
    }
  }

  /// in：移入私密笔记本；out：移出到普通区
  final String direction;

  /// note 或 folder
  final String kind;
  final String rootId;

  /// 上级排在前面，第一个是 [rootId]。单篇移动时为空
  final List<JobFolder> folders;
  final List<JobNote> notes;
  final int startedAt;

  /// 移入时选了「同时删除现有的全部备份」：做完了才删，中断后接着做完时再删，放弃时提示没删
  /// （2026-12-08 安全自查：原来中断后这个选择就丢了，明文一直留在备份里）
  final bool purgeBackups;

  /// 还没做完的有几篇
  int get notesLeft => notes.where((note) => !_settled.contains(note.stage)).length;

  String encode() => jsonEncode({
    'v': 1,
    'direction': direction,
    'kind': kind,
    'rootId': rootId,
    'folders': [for (final folder in folders) folder.toJson()],
    'notes': [for (final note in notes) note.toJson()],
    'startedAt': startedAt,
    if (purgeBackups) 'purgeBackups': true,
  });
}

/// 记录存在哪里（zone_sides.dart：本地库的 sync_state.zone_move）
abstract interface class MoveJobStore {
  Future<void> save(MoveJob job);
  Future<void> clear();
}

/// 出错时是不是「中断」：停下来，记录留着
typedef IsInterruption = bool Function(Object error);

/// 移动一篇笔记的记录
MoveJob noteJob(String direction, String id, String newId, int now, {bool purgeBackups = false}) => MoveJob(
  direction: direction,
  kind: 'note',
  rootId: id,
  folders: const [],
  notes: [JobNote(id: id, folderId: null, newId: newId)],
  startedAt: now,
  purgeBackups: purgeBackups,
);

/// 移动整个文件夹的记录：[rootId] 和它下面的全部文件夹、里面的笔记，回收站里的也算。来源一边没有这个文件夹时抛出
/// [MoveSourceGone]
MoveJob folderJob(
  String direction,
  ZoneSnapshot snapshot,
  String rootId,
  String Function() newId,
  int now, {
  bool purgeBackups = false,
}) {
  final plan = planFolderMove(snapshot, rootId);
  if (plan.folders.isEmpty) throw const MoveSourceGone();
  final trashedNotes = {
    for (final note in snapshot.notes)
      if (note.trashed) note.id,
  };
  return MoveJob(
    direction: direction,
    kind: 'folder',
    rootId: rootId,
    folders: [
      for (final (index, (:folder, :trashed)) in plan.folders.indexed)
        JobFolder(
          id: folder.id,
          parentId: index == 0 ? null : folder.parentId,
          newId: newId(),
          sortKey: index == 0 ? null : folder.sortKey,
          createdAt: folder.createdAt,
          updatedAt: folder.updatedAt,
          trashed: trashed,
        ),
    ],
    notes: [
      for (final note in plan.notes)
        JobNote(id: note.id, folderId: note.folderId, newId: newId(), trashed: trashedNotes.contains(note.id)),
    ],
    startedAt: now,
    purgeBackups: purgeBackups,
  );
}

/// 把一篇笔记往前推，直到这一篇结束。中断的错误包成 [MoveInterrupted] 抛出（记录留在中断前的那一步）；别的错误：
/// 还没建成的记成 failed 并原样抛出
Future<void> _advance(
  ZoneSide from,
  ZoneSide to,
  JobNote record,
  String? folderId,
  Future<void> Function() save,
  IsInterruption interrupted, {
  void Function(MoveProgress progress)? onProgress,
}) async {
  Never stop(Object error, StackTrace stack) {
    if (error is MoveInterrupted) Error.throwWithStackTrace(error, stack);
    if (interrupted(error)) Error.throwWithStackTrace(MoveInterrupted(error), stack);
    Error.throwWithStackTrace(error, stack);
  }

  bool isStop(Object error) => error is MoveInterrupted || interrupted(error);

  if (record.stage == NoteStage.creating) {
    // 上次发出了新建，不知道到没到：有了就当建好了，没有就从头来（转存过的附件照样用）
    try {
      record.stage = await to.exists(record.newId) ? NoteStage.created : NoteStage.pending;
    } catch (error, stack) {
      if (!isStop(error)) {
        record.stage = NoteStage.failed;
        await save();
      }
      stop(error, stack);
    }
    await save();
  }

  if (record.stage == NoteStage.pending) {
    try {
      onProgress?.call(const MoveProgress(MoveStage.reading, 0, 1));
      final source = await from.read(record.id);
      if (source == null) {
        record.stage = NoteStage.gone;
        await save();
        return;
      }
      record.sourceSeq = source.changeSeq;

      // ---- 附件：逐个取出明文、传到另一边，记下新旧 id 的对应。传过的不再传
      final wanted = source.attachmentIds.toSet().toList();
      var lost = 0;
      onProgress?.call(MoveProgress(MoveStage.attachments, 0, wanted.length));
      for (final (index, attachmentId) in wanted.indexed) {
        if (!record.attachments.containsKey(attachmentId)) {
          final file = to.canUpload ? await from.fetchAttachment(attachmentId) : null;
          if (file == null) {
            lost++;
          } else {
            record.attachments[attachmentId] = await to.upload(file);
            await save();
          }
        }
        onProgress?.call(MoveProgress(MoveStage.attachments, index + 1, wanted.length));
      }
      record.lost = lost;

      // ---- 在另一边用记录里的 id 新建。正文里的附件 id 换成新的
      onProgress?.call(const MoveProgress(MoveStage.creating, 0, 1));
      record.stage = NoteStage.creating;
      await save();
      await to.createNote(source.withAttachments(record.attachments), folderId, id: record.newId);
      record.stage = NoteStage.created;
      await save();
    } catch (error, stack) {
      if (isStop(error)) stop(error, stack);
      // 没建成：刚传上去的附件没有笔记引用（服务端会回收），本机的缓存不留
      await to.forgetAttachments(record.attachments.values).catchError((Object _) {});
      record.stage = NoteStage.failed;
      await save();
      Error.throwWithStackTrace(error, stack);
    }
  }

  if (record.stage == NoteStage.created) {
    onProgress?.call(const MoveProgress(MoveStage.purging, 0, 1));
    try {
      // 原来在回收站里的，到了这一边也在回收站里。放不进去不算移动失败：它只是多露了一会儿面
      if (record.trashed) {
        await to.trashNote(record.newId).catchError((Object error, StackTrace stack) {
          if (isStop(error)) stop(error, stack);
        });
      }
      // ---- 删除原来的之前核对：读出来之后在别处改过（或者本机又有没推上去的改动），就不删，两边各留一份
      final now = await from.state(record.id);
      if (now == null) {
        record.stage = NoteStage.done;
      } else if (now.unsynced || (record.sourceSeq != null && now.changeSeq != record.sourceSeq)) {
        record.stage = NoteStage.kept;
      } else {
        record.sourcePending = !await from.purgeNote(record.id);
        record.stage = NoteStage.done;
        // 原来那份的附件在本机的缓存（普通区的是明文）不再留着
        await from.forgetAttachments(record.attachments.keys).catchError((Object _) {});
      }
    } catch (error, stack) {
      stop(error, stack);
    }
    await save();
  }
}

/// 移动一篇笔记，或者接着做上次没做完的那一篇。在另一边建好之前出的错都原样抛出，此时原来的那份原封未动；
/// 中断时抛出 [MoveInterrupted]，记录留着。结束（成功或失败）时删掉记录
Future<MoveResult> runNoteJob(
  ZoneSide from,
  ZoneSide to,
  MoveJob job,
  MoveJobStore store,
  IsInterruption interrupted, {
  void Function(MoveProgress progress)? onProgress,
}) async {
  final record = job.notes.single;
  try {
    await _advance(from, to, record, null, () => store.save(job), interrupted, onProgress: onProgress);
  } on MoveInterrupted {
    rethrow;
  } catch (_) {
    await store.clear().catchError((Object _) {});
    rethrow;
  }
  await store.clear().catchError((Object _) {});
  if (record.stage == NoteStage.gone) throw const MoveSourceGone();
  return MoveResult(
    id: record.newId,
    lostAttachments: record.lost,
    sourcePending: record.sourcePending,
    changedElsewhere: record.stage == NoteStage.kept,
  );
}

/// 移动整个文件夹，或者接着做上次没做完的：先在另一边把文件夹建好，再逐篇移笔记，把原来在回收站里的文件夹放进回收站，
/// 最后删除原来的文件夹。有笔记没移过去、在别处改过，或者文件夹里多了记录里没有的东西时不删。进度是处理了几篇笔记。
/// 中断时抛出 [MoveInterrupted]，记录留着；结束时删掉记录
Future<FolderMoveResult> runFolderJob(
  ZoneSide from,
  ZoneSide to,
  MoveJob job,
  MoveJobStore store,
  IsInterruption interrupted, {
  void Function(int done, int total)? onProgress,
}) async {
  Future<void> save() => store.save(job);
  Future<T> guard<T>(Future<T> Function() work) async {
    try {
      return await work();
    } catch (error, stack) {
      if (error is! MoveInterrupted && interrupted(error)) Error.throwWithStackTrace(MoveInterrupted(error), stack);
      rethrow;
    }
  }

  final root = job.folders.firstOrNull;
  if (root == null) {
    await store.clear().catchError((Object _) {});
    throw const MoveSourceGone();
  }

  // ---- 文件夹。名称是明文，不进记录，从原来那一边读；那边已经没有的（中断期间在别处删了）不建，里面的笔记放进最上面那个
  ZoneSnapshot? snapshot;
  final targets = <String, String>{};
  for (final folder in job.folders) {
    if (!folder.created) {
      final current = snapshot ??= await guard<ZoneSnapshot>(from.snapshot);
      final name = current.folders.where((row) => row.id == folder.id).firstOrNull?.name;
      if (name == null && folder.id != root.id) continue;
      await guard(
        () => to.createFolder(
          id: folder.newId,
          name: name ?? '',
          parentId: folder.id == root.id ? null : (targets[folder.parentId] ?? root.newId),
          sortKey: folder.sortKey,
          createdAt: folder.createdAt,
          updatedAt: folder.updatedAt,
        ),
      );
      folder.created = true;
      await save();
    }
    targets[folder.id] = folder.newId;
  }

  // ---- 逐篇移动笔记
  final total = job.notes.length;
  var done = job.notes.where((note) => _settled.contains(note.stage)).length;
  onProgress?.call(done, total);
  for (final record in job.notes) {
    if (_settled.contains(record.stage)) continue;
    final folderId = record.folderId == null ? null : (targets[record.folderId] ?? root.newId);
    try {
      await _advance(from, to, record, folderId, save, interrupted);
    } on MoveInterrupted {
      rethrow;
    } catch (_) {
      // 别的错误：这一篇记成 failed，接着移别的
    }
    done++;
    onProgress?.call(done, total);
  }

  var moved = 0;
  var lost = 0;
  var pending = false;
  var changed = 0;
  final failed = <String>[];
  for (final record in job.notes) {
    if (record.stage == NoteStage.done || record.stage == NoteStage.kept) {
      moved++;
      lost += record.lost;
    }
    if (record.sourcePending) pending = true;
    if (record.stage == NoteStage.kept) changed++;
    if (!_settled.contains(record.stage) || record.stage == NoteStage.failed) failed.add(record.id);
  }

  // ---- 原来在回收站里的文件夹：里面的笔记都放好之后，再放进这一边的回收站
  for (final folder in job.folders) {
    if (!folder.trashed || !folder.created) continue;
    await to.trashFolder(folder.newId).catchError((Object error, StackTrace stack) {
      if (error is! MoveInterrupted && interrupted(error)) Error.throwWithStackTrace(MoveInterrupted(error), stack);
    });
  }

  // ---- 最后删除原来的文件夹：每一篇都移走了（done 或 gone），里面也没有记录之外的东西
  var folderKept = false;
  final allMoved = job.notes.every((note) => note.stage == NoteStage.done || note.stage == NoteStage.gone);
  if (!allMoved) {
    folderKept = failed.isEmpty;
  } else {
    final plan = planFolderMove(await guard(from.snapshot), root.id);
    final known = {for (final folder in job.folders) folder.id, for (final note in job.notes) note.id};
    final extra = [
      for (final (:folder, trashed: _) in plan.folders) folder.id,
      for (final note in plan.notes) note.id,
    ].any((id) => !known.contains(id));
    if (extra) {
      folderKept = true;
    } else if (plan.folders.isNotEmpty) {
      if (!await guard(() => from.purgeFolder(root.id))) pending = true;
    }
  }
  await store.clear().catchError((Object _) {});
  return FolderMoveResult(
    moved: moved,
    lostAttachments: lost,
    failed: failed,
    sourcePending: pending,
    changedElsewhere: changed,
    folderKept: folderKept,
  );
}

/// 要移动的文件夹（[rootId] 和它下面的全部文件夹，上级排在前面）和里面的笔记，回收站里的也算
({List<({FolderRow folder, bool trashed})> folders, List<({String id, String folderId})> notes}) planFolderMove(
  ZoneSnapshot snapshot,
  String rootId,
) {
  final root = snapshot.folders.where((folder) => folder.id == rootId).firstOrNull;
  if (root == null) return (folders: const [], notes: const []);
  final folders = [(folder: root, trashed: false)];
  final inside = {rootId};
  // 一层一层往下找：先加进来的是上级
  for (var at = 0; at < folders.length; at++) {
    final parent = folders[at].folder;
    for (final folder in snapshot.folders) {
      if (folder.parentId != parent.id || inside.contains(folder.id)) continue;
      inside.add(folder.id);
      folders.add((folder: folder, trashed: folder.deletedAt != null));
    }
  }
  final notes = [
    for (final note in snapshot.notes)
      if (note.folderId case final folderId? when inside.contains(folderId)) (id: note.id, folderId: folderId),
  ];
  return (folders: folders, notes: notes);
}

/// 附件 id 的写法（编辑器的 attachments.ts）：文档里是节点的 attachmentId，Markdown 里是 `sn-attachment:<id>`
final _attachmentId = RegExp(r'^[A-Za-z0-9_-]{1,64}$');
final _attachmentUrl = RegExp(r'sn-attachment:([A-Za-z0-9_-]{1,64})');

/// 正文引用的附件，去重、按出现的顺序（和 Web 的 attachmentIdsFromDoc、attachmentIdsFromMarkdown 一样：富文本看文档，
/// Markdown 看源码。源码里代码块中写着的地址也算进去：多转存一个，不会少）
List<String> attachmentIdsOf(String format, String? doc, String markdown) {
  final ids = <String>{};
  if (format == 'rich' && doc != null) {
    void walk(Object? node) {
      if (node is! Map) return;
      final attrs = node['attrs'];
      if (attrs is Map) {
        final id = attrs['attachmentId'];
        if (id is String && _attachmentId.hasMatch(id)) ids.add(id);
      }
      final content = node['content'];
      if (content is List) content.forEach(walk);
    }

    try {
      walk(jsonDecode(doc));
    } on FormatException {
      // 富文本的 JSON 坏了：按没有附件处理，正文原样搬过去
    }
  } else {
    for (final match in _attachmentUrl.allMatches(markdown)) {
      ids.add(match.group(1)!);
    }
  }
  return ids.toList();
}

/// 把正文里的附件 id 换成新的（和 Web 的 replaceIds 一样，按字符串替换）
String replaceIds(String text, Map<String, String> ids) {
  var out = text;
  for (final MapEntry(key: from, value: to) in ids.entries) {
    if (out.contains(from)) out = out.replaceAll(from, to);
  }
  return out;
}
