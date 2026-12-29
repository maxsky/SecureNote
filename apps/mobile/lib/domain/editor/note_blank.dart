// 一篇笔记算不算「空的」（2026-12-12 定的，D46；和 Web 的 notes/core/note-blank.ts 一样）：新建之后标题和正文都空着
// 离开，就不留下这篇笔记。只看字面上有没有东西，不猜用户的意图：只有空格、换行的算空；一个空的标题行、一条分隔线、
// 一张图片、一个空的待办都算写了东西。
import 'dart:convert';

/// 标题是空的（只有空白也算）
bool isBlankTitle(String title) => title.trim().isEmpty;

/// 正文是空的。两种笔记都看导出的 Markdown（富文本只有一个空段落时它是空串；分隔线、表格、公式、图片、待办都会写出字来），
/// 另外有附件引用的不算空。[attachmentIds]：正文引用的附件，null 是不知道（本地库里没有记）
bool isBlankBody(String markdown, Iterable<String>? attachmentIds) =>
    markdown.trim().isEmpty && (attachmentIds == null || attachmentIds.isEmpty);

/// 本地库里记的附件引用（JSON 数组）解开。解不开当没有
List<String>? attachmentIdsOf(String? json) {
  if (json == null) return null;
  try {
    return [for (final id in jsonDecode(json) as List) id as String];
  } catch (_) {
    return null;
  }
}
