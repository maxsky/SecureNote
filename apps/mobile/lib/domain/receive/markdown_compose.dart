// 编辑页用不了（系统 WebView 低于 126、被停用）时，接收分享的正文在这里拼成一篇 Markdown 笔记（M12 阶段 6，
// 2026-12-06 定的，docs/15-mobile-client.md 第 5.10 节）。
//
// 照编辑器包 composeNote 的 Markdown 一路（packages/editor/src/convert/compose.ts）做的简化版。下面这些和它逐条一样：
// 按空行分段、段内换行是硬换行、文字的转义（HTML 的 & < >，Markdown 的 \ ` * _ [ ] ~ $，行首的标题、列表、分隔线、
// 表格）、附件的写法、摘要、大小上限。两边的测试读同一份测试向量（packages/shared/vectors/compose-markdown.json），
// 结果要一个字都不差。
//
// 简化的只有识别链接：编辑器包用 linkifyjs，这里只认 http://、https://、www. 开头的网址和邮箱，不认没写协议的域名
// （example.com 照原样是文字），括号不成对时网址到那里为止。没认出来的网址照样原样显示，只是不能点。
import '../attachments/attachments.dart';

/// Markdown 笔记的源码最长这么多字节（UTF-8），和编辑器包的 SIZE_LIMITS.markdownSource、服务端一致
const markdownSourceMaxBytes = 768 * 1024;

/// 摘要最长这么多个字符（码点），和编辑器包的 EXCERPT_MAX_LENGTH 一致
const _excerptMax = 200;

class ComposedMarkdown {
  const ComposedMarkdown({required this.markdown, required this.excerpt, required this.attachmentIds});

  final String markdown;
  final String excerpt;
  final List<String> attachmentIds;

  /// 超过了正文的大小上限
  bool get exceeded => utf8Length(markdown) > markdownSourceMaxBytes;
}

/// 拼出正文：[text] 原样显示，[attachments] 按顺序排在后面
ComposedMarkdown composeMarkdownNote(String text, List<InsertedAttachment> attachments) {
  final paragraphs = [for (final lines in _paragraphs(text)) _paragraph(lines)];
  final blocks = [
    for (final paragraph in paragraphs) _renderParagraph(paragraph),
    ...attachments.map(_renderAttachment),
  ];
  final ids = <String>{for (final attachment in attachments) attachment.id};
  return ComposedMarkdown(
    markdown: blocks.join('\n\n').replaceAll(RegExp(r'^\n+|\n+$'), ''),
    excerpt: _excerpt(paragraphs, attachments),
    attachmentIds: ids.toList(),
  );
}

/// 字符串编码成 UTF-8 后的字节数（不真的编码；和编辑器包的 utf8Length 一样，落单的代理项算 3 个字节）
int utf8Length(String text) {
  var bytes = 0;
  for (var i = 0; i < text.length; i += 1) {
    final code = text.codeUnitAt(i);
    if (code < 0x80) {
      bytes += 1;
    } else if (code < 0x800) {
      bytes += 2;
    } else if (code >= 0xd800 && code <= 0xdbff && i + 1 < text.length) {
      final next = text.codeUnitAt(i + 1);
      if (next >= 0xdc00 && next <= 0xdfff) {
        bytes += 4;
        i += 1;
      } else {
        bytes += 3;
      }
    } else {
      bytes += 3;
    }
  }
  return bytes;
}

// ---------------------------------------------------------------------------
// 分段
// ---------------------------------------------------------------------------

final _controls = RegExp(r'[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]');
final _blankLines = RegExp(r'\n(?:[ \t]*\n)+');
final _visible = RegExp(r'\S');

/// 文字按空行分段，每段是几行。每段开头的空格、制表符去掉（四个空格开头在 Markdown 里是代码块）
List<List<String>> _paragraphs(String text) {
  final clean = text.replaceAll(RegExp(r'\r\n?'), '\n').replaceAll(_controls, ' ').replaceFirst(RegExp(r'\s+$'), '');
  if (!_visible.hasMatch(clean)) return const [];
  return [
    for (final block in clean.split(_blankLines))
      if (_visible.hasMatch(block)) block.replaceFirst(RegExp(r'^[ \t\n]+'), '').split('\n'),
  ];
}

/// 段里的一小段文字，[href] 不为 null 时是链接
class _Run {
  const _Run(this.text, [this.href]);

  final String text;
  final String? href;
}

/// 一段：每行拆成文字和链接，行与行之间是硬换行
List<List<_Run>> _paragraph(List<String> lines) => [for (final line in lines) _inline(line)];

// ---------------------------------------------------------------------------
// 链接
// ---------------------------------------------------------------------------

/// 网址：http://、https://、www. 开头，到空白、全角字符（中文标点）、< > " \ ` 为止。前面紧挨着字母的也算
/// （abchttps://…）：解析 Markdown 的 marked 也会从那里认出网址，这里不当成链接的话，网址里转义用的反斜杠会显示出来。
/// 邮箱：可以带 mailto:
final _links = RegExp(
  r'(?<url>(?:https?://|www\.)[^\s<>"\\`\u3000-\u303f\uff00-\uffef]+)'
  r'|(?<email>(?<![A-Za-z0-9._%+-])(?:mailto:)?[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}(?![A-Za-z0-9-]))',
  caseSensitive: false,
);
final _urlStart = RegExp(r'^(?:https?://[\p{L}\p{N}]|www\.[^.])', caseSensitive: false, unicode: true);
const _closing = {')': '(', ']': '[', '}': '{'};

/// 网址末尾不算进去的标点（和 linkifyjs 一样：句末的点、逗号、问号……）
const _trailing = '.,:;!?\'"';

List<_Run> _inline(String line) {
  final runs = <_Run>[];
  var at = 0;
  for (final match in _links.allMatches(line)) {
    final email = match.namedGroup('email') != null;
    final value = email ? match[0]! : _trimUrl(match[0]!);
    if (value == null) continue;
    final href = email
        ? (value.toLowerCase().startsWith('mailto:') ? value : 'mailto:$value')
        : (value.toLowerCase().startsWith('www.') ? 'http://$value' : value);
    if (match.start > at) runs.add(_Run(line.substring(at, match.start)));
    runs.add(_Run(value, href));
    at = match.start + value.length;
  }
  if (at < line.length) runs.add(_Run(line.substring(at)));
  return runs;
}

/// 网址的边界：括号要成对（不成对的那个起就不算），末尾的标点去掉。剩下的不像网址时为 null
String? _trimUrl(String raw) {
  final open = <(String, int)>[];
  var end = raw.length;
  for (var i = 0; i < raw.length; i += 1) {
    final char = raw[i];
    if (char == '(' || char == '[' || char == '{') {
      open.add((char, i));
    } else if (_closing[char] case final opener?) {
      if (open.isEmpty || open.last.$1 != opener) {
        end = i;
        break;
      }
      open.removeLast();
    }
  }
  // 在 end 之前还没合上的括号：从第一个起就不算（Markdown 的链接地址里括号不成对会让整个链接失效）
  if (open.isNotEmpty) end = open.first.$2;
  var value = raw.substring(0, end);
  while (value.isNotEmpty && _trailing.contains(value[value.length - 1])) {
    value = value.substring(0, value.length - 1);
  }
  return _urlStart.hasMatch(value) ? value : null;
}

// ---------------------------------------------------------------------------
// 写成 Markdown
// ---------------------------------------------------------------------------

/// 文字：先 HTML 的实体（@tiptap/markdown 的 encodeHtmlEntities），再 Markdown 的符号（editor 包 manager.ts 的
/// escapeMarkdownSyntax，比官方多了 $）
String _escapeText(String text) => text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAllMapped(RegExp(r'[\\`*_[\]~$]'), (match) => '\\${match[0]}');

/// 段落里每一行的行首（editor 包 schema/extensions.ts 的 escapeLineStarts）
String _escapeLineStarts(String markdown) => markdown
    .split('\n')
    .map(
      (line) => line
          .replaceFirstMapped(RegExp(r'^(\s{0,3})(#{1,6})(?=\s|$)'), (m) => '${m[1]}\\${m[2]}')
          .replaceFirstMapped(RegExp(r'^(\s{0,3})(\d{1,9})([.)])(?=\s|$)'), (m) => '${m[1]}${m[2]}\\${m[3]}')
          .replaceFirstMapped(RegExp(r'^(\s{0,3})([-+])(?=\s|$)'), (m) => '${m[1]}\\${m[2]}')
          .replaceFirstMapped(RegExp(r'^(\s{0,3})([-=])(?=[-=\s]*$)'), (m) => '${m[1]}\\${m[2]}')
          .replaceFirstMapped(RegExp(r'^(\s{0,3})\|'), (m) => '${m[1]}\\|'),
    )
    .join('\n');

/// 一段：行与行之间是硬换行（两个空格加换行），链接写成 [文字](地址)
String _renderParagraph(List<List<_Run>> lines) {
  final buffer = StringBuffer();
  for (final (index, runs) in lines.indexed) {
    if (index > 0) buffer.write('  \n');
    for (final run in runs) {
      final text = _escapeText(run.text);
      buffer.write(run.href == null ? text : '[$text](${run.href})');
    }
  }
  return _escapeLineStarts(buffer.toString());
}

/// 图片说明、链接文字里的方括号和反斜杠（editor 包 core/attachments.ts 的 escapeLabel）
String _escapeLabel(String text) =>
    text.replaceAllMapped(RegExp(r'[\\[\]]'), (match) => '\\${match[0]}').replaceAll(RegExp(r'\r?\n'), ' ');

/// 文件名去掉扩展名（editor 包 core/upload.ts 的 fileStem）
String _fileStem(String name) {
  final stem = name.replaceFirst(RegExp(r'\.[^./\\]*$'), '');
  return stem.isEmpty ? name : stem;
}

/// 和编辑器里插入的一样：图片的说明、视频和音频的标题是文件名去掉扩展名，文件卡片用全名
String _renderAttachment(InsertedAttachment attachment) {
  final url = 'sn-attachment:${attachment.id}';
  return switch (attachment.kind) {
    'image' => '![${_escapeLabel(_fileStem(attachment.name))}]($url)',
    'video' || 'audio' => '![${_escapeLabel(_fileStem(attachment.name))}]($url#${attachment.kind})',
    _ => '[${_escapeLabel(attachment.name)}]($url)',
  };
}

// ---------------------------------------------------------------------------
// 摘要（editor 包 core/excerpt.ts 的 docToExcerpt）
// ---------------------------------------------------------------------------

/// 按顺序取文字，硬换行、块与块之间是空格，连续的空白压成一个，最长 200 个字符；图片、视频、音频不算，文件取文件名
String _excerpt(List<List<List<_Run>>> paragraphs, List<InsertedAttachment> attachments) {
  final parts = <String>[];
  // 和编辑器包一样多取一些再裁剪，取够了就停（长文不用整篇拼起来）
  var budget = _excerptMax * 4 + 64;
  bool push(String text) {
    if (text.isNotEmpty) {
      parts.add(text);
      budget -= text.length;
    }
    return budget > 0;
  }

  collect:
  {
    for (final lines in paragraphs) {
      for (final (index, runs) in lines.indexed) {
        if (index > 0 && !push(' ')) break collect;
        for (final run in runs) {
          if (!push(run.text)) break collect;
        }
      }
      if (!push(' ')) break collect;
    }
    for (final attachment in attachments) {
      if (attachment.kind != 'file') continue;
      if (!push(attachment.name) || !push(' ')) break collect;
    }
  }
  final text = parts.join().replaceAll(RegExp(r'\s+'), ' ').replaceAll(RegExp(r'^ | $'), '');
  final points = text.runes;
  return points.length > _excerptMax ? String.fromCharCodes(points.take(_excerptMax)) : text;
}
