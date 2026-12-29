// 解开图标包（M13 阶段 7）：Aegis 格式的 zip（aegis-icons，也是手动导入的格式）、Simple Icons 的 npm 包（tgz）。
// 只读进内存、拼成本机的格式（icon_pack.dart），不按包里的路径往磁盘上写任何东西。几 MB 的解压在别的 isolate 里做（otp_icons.dart）。
// 包可能来自被攻破的实例、来路不明的导入，解开的量都有上限（安全审查 A-12）：zip 的每个条目解压时被它声明的大小限住
// （archive 4.7 起），先按声明的大小挑；清单、单个图标、全部图标加起来、gzip 解出的总量都设了上限；PNG、JPEG 按头里写的
// 宽高，太大的跳过（解码时按原尺寸占内存）。
import 'dart:convert';
import 'dart:typed_data';

import 'package:archive/archive.dart';

import 'icon_pack.dart';

/// 包的格式不对：缺清单、清单不是期望的结构、一个能用的图标都没有
class IconPackFormatException implements Exception {
  const IconPackFormatException(this.message);

  final String message;

  @override
  String toString() => 'IconPackFormatException: $message';
}

/// 单个图标的上限：aegis-icons 最大的几 KB，导入的包里放了大图的跳过
const maxIconBytes = 512 * 1024;

/// 一个包最多收这么多图标
const maxPackIcons = 20000;

/// 一个包里图标的字节加起来的上限，也是 tgz 解出来的上限（Simple Icons 16.41.0 整个解开约 16 MB）
const maxPackBytes = 64 * 1024 * 1024;

/// zip 里 pack.json 的上限（aegis-icons 的约 300 KB）
const maxManifestBytes = 8 * 1024 * 1024;

/// PNG、JPEG 图标的宽、高上限（像素）。显示时只有几十像素，但解码先按原尺寸：两万像素见方的要 1.6 GB
const maxIconPixels = 2048;

/// aegis-icons 里这两个目录是变体和通用图标，只能手动选，不参与按发行方匹配
const _manualOnlyDirs = ['/2_Variations/', '/3_Generic/'];

/// Aegis 格式：zip 里有 `pack.json`（uuid、name、version、icons），每个图标给出文件名、名字和对应的发行方。
/// 从实例下载的传 [id]、[name]、[version]（以实例给的为准）；导入的不传，用包自己写的，id 是 `import-` 加 uuid
ParsedIconPack parseAegisPack(
  Uint8List bytes, {
  String? id,
  String? name,
  String? version,
  String? sha256,
  int? rank,
  int? importedAt,
}) {
  final Archive archive;
  try {
    archive = ZipDecoder().decodeBytes(bytes);
  } catch (_) {
    throw const IconPackFormatException('not a zip file');
  }
  final manifestFile = archive.findFile('pack.json');
  if (manifestFile == null || !manifestFile.isFile) throw const IconPackFormatException('pack.json missing');
  if (manifestFile.size < 0 || manifestFile.size > maxManifestBytes) {
    throw const IconPackFormatException('pack.json too large');
  }
  final Object? manifest;
  try {
    manifest = jsonDecode(utf8.decode(manifestFile.content));
  } catch (_) {
    throw const IconPackFormatException('pack.json is not JSON');
  }
  if (manifest is! Map<String, Object?> || manifest['icons'] is! List<Object?>) {
    throw const IconPackFormatException('pack.json has no icons');
  }

  final builder = _PackBuilder();
  for (final raw in manifest['icons']! as List<Object?>) {
    if (builder.full) break;
    if (raw is! Map<String, Object?>) continue;
    final filename = raw['filename'];
    if (filename is! String) continue;
    final kind = _kindOf(filename);
    if (kind == null) continue;
    final file = archive.findFile(filename);
    // 先按声明的大小挑（解压时也被它限住）：单个太大的跳过，加起来到了上限就不再收
    if (file == null || !file.isFile || file.size < 0 || file.size > maxIconBytes) continue;
    if (builder.bytes + file.size > maxPackBytes) break;
    final content = file.content;
    if (content.isEmpty || content.length > maxIconBytes) continue;
    if (kind != OtpIconKind.svg && !rasterFits(content, kind)) continue;
    final title = raw['name'] is String ? raw['name']! as String : _stem(filename);
    final issuers = [
      for (final issuer in raw['issuer'] is List<Object?> ? raw['issuer']! as List<Object?> : const [])
        ?issuer as String?,
    ];
    final slash = '/${filename.replaceAll(r'\', '/')}';
    builder.add(
      name: _stem(filename),
      fallbackName: _withoutExtension(filename),
      title: title,
      keys: [...issuers, title],
      suggest: !_manualOnlyDirs.any(slash.contains),
      kind: kind,
      bytes: content,
    );
  }

  final ownName = manifest['name'] is String ? manifest['name']! as String : 'Icon pack';
  final ownVersion = '${manifest['version'] ?? ''}';
  return builder.build(
    id: id ?? _importedId(manifest['uuid'], bytes),
    name: name ?? ownName,
    version: version ?? ownVersion,
    sha256: sha256,
    rank: rank,
    importedAt: importedAt,
  );
}

/// Simple Icons 的 npm 包：`package/data/simple-icons.json`（旧版在 `_data/`）列出标题、slug、品牌色和别名，
/// 图形在 `package/icons/<slug>.svg`，是单色的一条 path
ParsedIconPack parseSimpleIconsPack(
  Uint8List bytes, {
  required String id,
  required String name,
  required String version,
  String? sha256,
  int? rank,
}) {
  final Uint8List unzipped;
  try {
    unzipped = GZipDecoder().decodeBytes(bytes, maxOutputSize: maxPackBytes);
  } on ArchiveLimitException {
    throw const IconPackFormatException('too large');
  } catch (_) {
    throw const IconPackFormatException('not a tgz file');
  }
  final Archive tar;
  try {
    tar = TarDecoder().decodeBytes(unzipped);
  } catch (_) {
    throw const IconPackFormatException('not a tgz file');
  }
  final files = {
    for (final file in tar.files)
      if (file.isFile) file.name: file,
  };
  final data = files['package/data/simple-icons.json'] ?? files['package/_data/simple-icons.json'];
  if (data == null) throw const IconPackFormatException('simple-icons.json missing');
  final Object? decoded;
  try {
    decoded = jsonDecode(utf8.decode(data.content));
  } catch (_) {
    throw const IconPackFormatException('simple-icons.json is not JSON');
  }
  final list = switch (decoded) {
    final List<Object?> icons => icons,
    {'icons': final List<Object?> icons} => icons,
    _ => throw const IconPackFormatException('simple-icons.json has no icons'),
  };

  final builder = _PackBuilder();
  for (final raw in list) {
    if (builder.full) break;
    if (raw is! Map<String, Object?>) continue;
    final title = raw['title'];
    final slug = raw['slug'];
    if (title is! String || slug is! String) continue;
    final file = files['package/icons/$slug.svg'];
    if (file == null || file.size > maxIconBytes) continue;
    if (builder.bytes + file.size > maxPackBytes) break;
    final hex = raw['hex'];
    final aliases = raw['aliases'] is Map<String, Object?> ? raw['aliases']! as Map<String, Object?> : const {};
    builder.add(
      name: slug,
      fallbackName: slug,
      title: title,
      keys: [
        title,
        for (final aka in aliases['aka'] is List<Object?> ? aliases['aka']! as List<Object?> : const [])
          ?aka as String?,
        for (final dup in aliases['dup'] is List<Object?> ? aliases['dup']! as List<Object?> : const [])
          if (dup is Map<String, Object?> && dup['title'] is String) dup['title']! as String,
        for (final loc
            in aliases['loc'] is Map<String, Object?> ? (aliases['loc']! as Map<String, Object?>).values : const [])
          ?loc as String?,
      ],
      suggest: true,
      kind: OtpIconKind.glyph,
      color: hex is String ? int.tryParse(hex, radix: 16) : null,
      bytes: file.content,
    );
  }
  return builder.build(id: id, name: name, version: version, sha256: sha256, rank: rank);
}

/// PNG、JPEG 的宽高（头里写的）在上限以内。读不出来的（不是 PNG、JPEG，或者头坏了）也算不行
bool rasterFits(Uint8List bytes, OtpIconKind kind) {
  final size = switch (kind) {
    OtpIconKind.png => _pngSize(bytes),
    OtpIconKind.jpeg => _jpegSize(bytes),
    _ => null,
  };
  if (size == null) return false;
  final (width, height) = size;
  return width > 0 && height > 0 && width <= maxIconPixels && height <= maxIconPixels;
}

const _pngSignature = [0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A];

/// PNG：签名后面第一个块必须是 IHDR，宽、高是它的前 8 个字节
(int, int)? _pngSize(Uint8List b) {
  if (b.length < 24) return null;
  for (var i = 0; i < _pngSignature.length; i++) {
    if (b[i] != _pngSignature[i]) return null;
  }
  if (String.fromCharCodes(b, 12, 16) != 'IHDR') return null;
  final data = ByteData.sublistView(b);
  return (data.getUint32(16), data.getUint32(20));
}

/// JPEG：从 SOI 往后逐段跳，第一个 SOFn 段里有高、宽
(int, int)? _jpegSize(Uint8List b) {
  if (b.length < 4 || b[0] != 0xFF || b[1] != 0xD8) return null;
  var i = 2;
  while (i + 4 <= b.length) {
    if (b[i] != 0xFF) return null;
    final marker = b[i + 1];
    if (marker == 0xFF) {
      // 填充
      i++;
      continue;
    }
    // 没有长度的标记
    if (marker == 0x01 || (marker >= 0xD0 && marker <= 0xD7)) {
      i += 2;
      continue;
    }
    // 到了图像数据或结尾还没有 SOF
    if (marker == 0xDA || marker == 0xD9) return null;
    final length = (b[i + 2] << 8) | b[i + 3];
    if (length < 2) return null;
    // SOF0–SOF15，除去 DHT（C4）、JPG（C8）、DAC（CC）
    if (marker >= 0xC0 && marker <= 0xCF && marker != 0xC4 && marker != 0xC8 && marker != 0xCC) {
      if (i + 9 > b.length) return null;
      return ((b[i + 7] << 8) | b[i + 8], (b[i + 5] << 8) | b[i + 6]);
    }
    i += 2 + length;
  }
  return null;
}

class _PackBuilder {
  final _entries = <OtpIconEntry>[];
  final _names = <String>{};
  final _blob = BytesBuilder(copy: false);

  bool get full => _entries.length >= maxPackIcons;

  /// 已经收下的图标加起来多少字节
  int get bytes => _blob.length;

  void add({
    required String name,
    required String fallbackName,
    required String title,
    required List<String> keys,
    required bool suggest,
    required OtpIconKind kind,
    required Uint8List bytes,
    int? color,
  }) {
    // 名字在包里要唯一（条目的图标字段靠它找回来）：重名的用带目录的路径，还重就不收
    final unique = _names.contains(name) ? fallbackName : name;
    if (unique.isEmpty || _names.contains(unique) || unique.contains('\n')) return;
    _names.add(unique);
    final normalized = <String>{for (final key in keys) normalizeIconKey(key)}..remove('');
    _entries.add(
      OtpIconEntry(
        name: unique,
        title: title.trim().isEmpty ? unique : title.trim(),
        keys: normalized.toList(),
        suggest: suggest,
        kind: kind,
        color: color,
        offset: _blob.length,
        length: bytes.length,
      ),
    );
    _blob.add(bytes);
  }

  ParsedIconPack build({
    required String id,
    required String name,
    required String version,
    String? sha256,
    int? rank,
    int? importedAt,
  }) {
    if (_entries.isEmpty) throw const IconPackFormatException('no usable icons');
    return ParsedIconPack(
      OtpIconPack(
        id: id,
        name: name,
        version: version,
        sha256: sha256,
        rank: rank,
        importedAt: importedAt,
        entries: _entries,
      ),
      _blob.takeBytes(),
    );
  }
}

OtpIconKind? _kindOf(String filename) => switch (filename.toLowerCase().split('.').last) {
  'svg' => OtpIconKind.svg,
  'png' => OtpIconKind.png,
  'jpg' || 'jpeg' => OtpIconKind.jpeg,
  _ => null,
};

String _withoutExtension(String path) {
  final dot = path.lastIndexOf('.');
  final trimmed = dot > path.lastIndexOf('/') ? path.substring(0, dot) : path;
  return trimmed.startsWith('icons/') ? trimmed.substring('icons/'.length) : trimmed;
}

String _stem(String path) {
  final withoutExtension = _withoutExtension(path);
  return withoutExtension.substring(withoutExtension.lastIndexOf('/') + 1);
}

/// 导入的包：`import-` 加包自己的 uuid（小写）；没有或不像 uuid 时用内容的摘要，同一个文件导入两次还是同一个 id
String _importedId(Object? uuid, Uint8List bytes) {
  if (uuid is String) {
    final cleaned = uuid.toLowerCase();
    if (RegExp(r'^[0-9a-f-]{8,40}$').hasMatch(cleaned)) return 'import-$cleaned';
  }
  var hash = 0x811c9dc5;
  for (final byte in bytes) {
    hash = ((hash ^ byte) * 0x01000193) & 0xFFFFFFFF;
  }
  return 'import-${hash.toRadixString(16).padLeft(8, '0')}';
}
