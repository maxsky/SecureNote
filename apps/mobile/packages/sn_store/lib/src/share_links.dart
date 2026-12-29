// 这台设备上建的分享的完整链接（M10 阶段 7½，D37）：创建时记下，打开分享面板时取出来；服务器上已经没有的
// （撤销了、到期了）不再记着。
import 'package:drift/drift.dart';

import 'database.dart';

extension ShareLinkStore on StoreDatabase {
  Future<void> rememberShareLink({
    required String id,
    required String noteId,
    required String url,
    required int expiresAt,
    required int createdAt,
  }) => into(shareLinks).insertOnConflictUpdate(
    ShareLinksCompanion.insert(id: id, noteId: noteId, url: url, expiresAt: expiresAt, createdAt: createdAt),
  );

  /// 记着的链接（分享 id → 链接），[noteId] 给了时只看这一篇的。到期的顺手删掉
  Future<Map<String, String>> knownShareLinks({String? noteId, required int now}) async {
    await (delete(shareLinks)..where((t) => t.expiresAt.isSmallerOrEqualValue(now))).go();
    final query = select(shareLinks);
    if (noteId != null) query.where((t) => t.noteId.equals(noteId));
    return {for (final row in await query.get()) row.id: row.url};
  }

  /// 服务器上还在的分享是 [active]，其余的不再记着。[noteId] 给了时只看这一篇的
  Future<void> keepShareLinks(Iterable<String> active, {String? noteId}) {
    final ids = active.toList();
    return (delete(shareLinks)..where((t) {
          final gone = t.id.isNotIn(ids);
          return noteId == null ? gone : gone & t.noteId.equals(noteId);
        }))
        .go();
  }

  Future<void> forgetShareLink(String id) => (delete(shareLinks)..where((t) => t.id.equals(id))).go();
}
