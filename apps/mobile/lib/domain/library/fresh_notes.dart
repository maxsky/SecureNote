// 点「新建」时只在内存里准备的笔记（2026-12-12 定的「空的新笔记不存」，D46；App 2026-12-15 跟上）。
// 不写本地库、不进列表、不排进待推送队列；编辑页上标题或正文第一次有输入时才写进本地库（之后照常推上去），
// 什么都没写就离开，它就没有存在过。和 Web 的 notes/core/pending-notes.ts 里的 fresh 一样，只是 App 写的是本地库。
import 'package:riverpod_annotation/riverpod_annotation.dart';
import 'package:sn_store/sn_store.dart';

import 'space.dart';

part 'fresh_notes.g.dart';

/// 准备好、还没写进本地库的一篇
class FreshNote {
  const FreshNote({
    required this.id,
    required this.space,
    required this.folderId,
    required this.body,
    required this.createdAt,
  });

  final String id;
  final Space space;

  /// 放在哪个文件夹里（null 是最外层）
  final String? folderId;

  /// 空正文：富文本是一个空段落，Markdown 是空串（和 Web 建的请求一样，正文是空的）
  final NoteBody body;
  final int createdAt;

  /// 编辑页显示用的元数据（本地库里还没有这一行）。[title]：已经写进本地库时用的标题（库的监听还没推过来的那一会儿）
  NoteRow row({String title = ''}) => NoteRow(
    rid: 0,
    id: id,
    folderId: folderId,
    title: title,
    excerpt: '',
    format: body.format,
    pinned: false,
    schemaVersion: body.schemaVersion,
    contentVersion: 0,
    contentSize: 0,
    createdAt: createdAt,
    updatedAt: createdAt,
    changeSeq: 0,
    seenGen: 0,
  );

  /// 编辑页显示用的正文：本地新建的基准版本是 0
  NoteContentRow get content => NoteContentRow(
    noteId: id,
    format: body.format,
    doc: body.doc,
    markdown: body.markdown,
    schemaVersion: body.schemaVersion,
    baseVersion: 0,
  );
}

/// 准备着的新笔记，按 id。编辑页离开时拿掉（写进本地库之后也拿掉）
@Riverpod(keepAlive: true)
class FreshNotes extends _$FreshNotes {
  @override
  Map<String, FreshNote> build() => const {};

  void add(FreshNote note) => state = {...state, note.id: note};

  void remove(String id) {
    if (!state.containsKey(id)) return;
    state = {...state}..remove(id);
  }
}
