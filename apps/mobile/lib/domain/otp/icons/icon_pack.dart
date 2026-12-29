// 验证码器的图标包（M13 阶段 7，docs/15-mobile-client.md 第 6.10 节）：本机存放的格式。
// 图标包是公开的数据，不加密。条目用了哪个图标只记在条目自己的密文里（图标字段），这里不记，也不缓存「哪个发行方配哪个图标」。
import 'dart:typed_data';

/// 图标的种类
enum OtpIconKind {
  /// 完整的 SVG（aegis-icons、导入的包）
  svg,
  png,
  jpeg,

  /// 单色图形（Simple Icons）：按品牌色画圆底，图形是白色或深色
  glyph,
}

/// 包里的一个图标
class OtpIconEntry {
  const OtpIconEntry({
    required this.name,
    required this.title,
    required this.keys,
    required this.suggest,
    required this.kind,
    required this.offset,
    required this.length,
    this.color,
  });

  /// 包里唯一。条目的图标字段写 `<包的 id>:<name>`
  final String name;

  /// 给人看的名字
  final String title;

  /// 匹配、搜索用的键（`normalizeIconKey` 之后的）
  final List<String> keys;

  /// 参与按发行方的自动匹配。aegis-icons 的变体、通用图标只能手动选
  final bool suggest;
  final OtpIconKind kind;

  /// 单色图形的品牌色（0xRRGGBB）
  final int? color;

  /// 在包的 `icons.bin` 里的位置
  final int offset;
  final int length;

  Map<String, Object?> toJson() => {
    'n': name,
    't': title,
    'k': keys,
    if (suggest) 's': 1,
    'y': kind.name,
    'c': ?color,
    'o': offset,
    'l': length,
  };

  static OtpIconEntry fromJson(Map<String, Object?> json) => OtpIconEntry(
    name: json['n']! as String,
    title: json['t']! as String,
    keys: [for (final key in json['k']! as List<Object?>) key! as String],
    suggest: json['s'] == 1,
    kind: OtpIconKind.values.byName(json['y']! as String),
    color: json['c'] as int?,
    offset: json['o']! as int,
    length: json['l']! as int,
  );
}

/// 一个图标包的索引
class OtpIconPack {
  const OtpIconPack({
    required this.id,
    required this.name,
    required this.version,
    required this.entries,
    this.sha256,
    this.rank,
    this.importedAt,
  });

  /// 本机存放的格式。改了格式就加一，读到不认识的当作没有、重新下载
  static const storeFormat = 1;

  /// 从实例下载的是实例给的 id（`aegis-icons`、`simple-icons`）；导入的是 `import-` 加包自己的 uuid
  final String id;
  final String name;
  final String version;

  /// 下载的才有：整个文件的 SHA-256，和实例给的比较，变了才重新下载
  final String? sha256;

  /// 下载的才有：在实例给的列表里排第几（0 起），匹配时按它的先后
  final int? rank;

  /// 导入的才有：什么时候导入的（毫秒）。导入的包排在下载的前面，后导入的在前
  final int? importedAt;
  final List<OtpIconEntry> entries;

  bool get imported => importedAt != null;

  Map<String, Object?> toJson() => {
    'format': storeFormat,
    'id': id,
    'name': name,
    'version': version,
    'sha256': ?sha256,
    'rank': ?rank,
    'imported_at': ?importedAt,
    'icons': [for (final entry in entries) entry.toJson()],
  };

  /// 格式不认识时返回 null
  static OtpIconPack? fromJson(Map<String, Object?> json) {
    if (json['format'] != storeFormat) return null;
    return OtpIconPack(
      id: json['id']! as String,
      name: json['name']! as String,
      version: json['version']! as String,
      sha256: json['sha256'] as String?,
      rank: json['rank'] as int?,
      importedAt: json['imported_at'] as int?,
      entries: [
        for (final entry in json['icons']! as List<Object?>) OtpIconEntry.fromJson(entry! as Map<String, Object?>),
      ],
    );
  }
}

/// 解析出来、还没写盘的包：索引，加上所有图标首尾相接的字节
class ParsedIconPack {
  const ParsedIconPack(this.pack, this.blob);

  final OtpIconPack pack;
  final Uint8List blob;
}

/// 包的 id 用作目录名，只认这些字符
final iconPackIdPattern = RegExp(r'^[a-z0-9][a-z0-9-]{0,63}$');

/// 匹配用的键：小写，去掉空格、标点和符号，只留字母和数字（各种文字都算），「Battle.net」「battle net」都是 battlenet
String normalizeIconKey(String text) => text.toLowerCase().replaceAll(_notKey, '');

final _notKey = RegExp(r'[^\p{L}\p{N}]', unicode: true);
