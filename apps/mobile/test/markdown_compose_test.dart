// 系统 WebView 用不了时接收分享用的 Dart 版拼正文（lib/domain/receive/markdown_compose.dart）。和编辑器包的 composeNote
// 读同一份测试向量（packages/shared/vectors/compose-markdown.json）：Markdown 源码、摘要、附件 id 要一个字都不差。
// 向量由编辑器包生成，dartOnly 的几条（识别链接和 linkifyjs 不一样的）期望值是这里的输出，编辑器包核对它们解析回来是对的。
import 'dart:convert';
import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:securenote/domain/attachments/attachments.dart';
import 'package:securenote/domain/receive/markdown_compose.dart';

final _vectors = File('../../packages/shared/vectors/compose-markdown.json');

void main() {
  final cases = ((jsonDecode(_vectors.readAsStringSync()) as Map<String, Object?>)['cases']! as List<Object?>)
      .cast<Map<String, Object?>>();

  test('测试向量不是空的', () => expect(cases.length, greaterThan(20)));

  for (final item in cases) {
    test(item['name']! as String, () {
      final attachments = [
        for (final raw in (item['attachments'] as List<Object?>? ?? const []).cast<Map<String, Object?>>())
          InsertedAttachment(
            id: raw['id']! as String,
            name: raw['name']! as String,
            size: raw['size']! as int,
            kind: raw['kind']! as String,
          ),
      ];
      final note = composeMarkdownNote(item['text']! as String, attachments);
      expect(note.markdown, item['markdown']);
      expect(note.excerpt, item['excerpt']);
      expect(note.attachmentIds, item['attachmentIds']);
      expect(note.exceeded, isFalse);
    });
  }

  test('太长时报超过上限：按 UTF-8 的字节数，和编辑器包一样', () {
    expect(composeMarkdownNote('x' * (768 * 1024), const []).exceeded, isFalse);
    expect(composeMarkdownNote('x' * (768 * 1024 + 1), const []).exceeded, isTrue);
    // 一个汉字 3 个字节
    expect(composeMarkdownNote('字' * (256 * 1024), const []).exceeded, isFalse);
    expect(composeMarkdownNote('字' * (256 * 1024 + 1), const []).exceeded, isTrue);
    // 转义之后才是正文：& 变成 &amp;
    expect(composeMarkdownNote('&' * (200 * 1024), const []).exceeded, isTrue);
  });

  test('UTF-8 的字节数：代理对 4 个字节，落单的代理项 3 个', () {
    expect(utf8Length('a'), 1);
    expect(utf8Length('é'), 2);
    expect(utf8Length('字'), 3);
    expect(utf8Length('😀'), 4);
    expect(utf8Length('\ud83d'), 3);
    expect(utf8Length('\ud83dx'), 4);
    expect(utf8Length('😀字é a'), utf8.encode('😀字é a').length);
  });
}
