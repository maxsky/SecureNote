// 双端联合测试里比较「看到的内容」用的：Web 一侧的 snapshot 和 App 一侧的 view 是同样的形状
import 'package:test/test.dart';

typedef View = Map<String, Object?>;

Map<String, Map<String, Object?>> notesOf(View view) =>
    (view['notes']! as Map).map((id, note) => MapEntry(id as String, (note as Map).cast<String, Object?>()));
Map<String, Map<String, Object?>> foldersOf(View view) =>
    (view['folders']! as Map).map((id, folder) => MapEntry(id as String, (folder as Map).cast<String, Object?>()));
Map<String, Object?> noteOf(View view, String id) => notesOf(view)[id] ?? (throw TestFailure('note $id is missing'));
Map<String, Object?> folderOf(View view, String id) =>
    foldersOf(view)[id] ?? (throw TestFailure('folder $id is missing'));
String? markdownOf(View view, String id) => noteOf(view, id)['markdown'] as String?;
String titleOf(View view, String id) => noteOf(view, id)['title']! as String;

/// 正文是这一段的笔记
List<String> withMarkdown(View view, String text) => [
  for (final MapEntry(:key, :value) in notesOf(view).entries)
    if (value['markdown'] == text) key,
];
