// 验证码器的图标包（M13 阶段 7 第 7 步）：测试里现造的小图标包，格式和上游一样（Aegis 的 zip、Simple Icons 的 tgz）。
import 'dart:convert';
import 'dart:typed_data';

import 'package:archive/archive.dart';
import 'package:crypto/crypto.dart';

/// aegis-icons 那样的圆形图标
String circleSvg(String color) =>
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024">'
    '<circle cx="512" cy="512" r="512" style="fill:$color"/><path d="M300 300h424v424H300z" style="fill:#fff"/></svg>';

/// Simple Icons 那样的单色图形
const glyphSvg =
    '<svg role="img" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg"><title>x</title><path d="M2 2h20v20H2z"/></svg>';

/// PNG 的开头（签名和 IHDR），宽高是 [width]、[height]。只够读出尺寸，不是完整的图
Uint8List pngHeader(int width, int height) {
  final data = ByteData(33)
    ..setUint32(8, 13)
    ..setUint32(16, width)
    ..setUint32(20, height)
    ..setUint8(24, 8)
    ..setUint8(25, 6);
  final bytes = data.buffer.asUint8List();
  bytes.setRange(0, 8, [0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]);
  bytes.setRange(12, 16, 'IHDR'.codeUnits);
  return bytes;
}

/// JPEG 的开头（SOI、一个 APP0 段、SOF0），宽高是 [width]、[height]
Uint8List jpegHeader(int width, int height) => Uint8List.fromList([
  0xFF, 0xD8, //
  0xFF, 0xE0, 0x00, 0x04, 0x4A, 0x46, //
  0xFF, 0xC0, 0x00, 0x11, 0x08, height >> 8, height & 0xFF, width >> 8, width & 0xFF, 0x03, //
  ...List.filled(9, 0),
  0xFF, 0xD9,
]);

/// Aegis 格式的 zip。[icons] 是 (文件名, 名字, 发行方)；[extra]、[extraBytes] 是另外放进去的文件
Uint8List aegisZip(
  List<(String, String, List<String>)> icons, {
  String uuid = 'c1018b93-4e8c-490a-b575-30dde62a833e',
  String name = 'aegis-icons',
  int version = 20260701,
  Map<String, String> extra = const {},
  Map<String, List<int>> extraBytes = const {},
  bool withManifest = true,
}) {
  final archive = Archive();
  if (withManifest) {
    archive.addFile(
      ArchiveFile.string(
        'pack.json',
        jsonEncode({
          'uuid': uuid,
          'name': name,
          'version': version,
          'icons': [
            for (final (filename, title, issuer) in icons)
              {'filename': filename, 'name': title, 'category': null, 'issuer': issuer},
          ],
        }),
      ),
    );
  }
  for (final (filename, _, _) in icons) {
    if (!extra.containsKey(filename) && !extraBytes.containsKey(filename)) {
      archive.addFile(ArchiveFile.string(filename, circleSvg('#123456')));
    }
  }
  for (final MapEntry(:key, :value) in extra.entries) {
    archive.addFile(ArchiveFile.string(key, value));
  }
  for (final MapEntry(:key, :value) in extraBytes.entries) {
    archive.addFile(ArchiveFile.bytes(key, value));
  }
  return ZipEncoder().encodeBytes(archive);
}

/// Simple Icons 的 npm 包。[icons] 是 simple-icons.json 里的条目，每个都放一个图形
Uint8List simpleIconsTgz(List<Map<String, Object?>> icons) {
  final archive = Archive()
    ..addFile(ArchiveFile.string('package/package.json', '{"name":"simple-icons"}'))
    ..addFile(ArchiveFile.string('package/data/simple-icons.json', jsonEncode(icons)));
  for (final icon in icons) {
    archive.addFile(ArchiveFile.string('package/icons/${icon['slug']}.svg', glyphSvg));
  }
  return GZipEncoder().encodeBytes(TarEncoder().encodeBytes(archive));
}

/// 常用的一对：aegis-icons 有 GitHub、Microsoft，变体和通用图标；Simple Icons 有 GitHub、Riot Games、Huawei、X
Uint8List sampleAegis() => aegisZip([
  ('icons/1_Primary/GitHub.svg', 'GitHub', ['GitHub']),
  ('icons/1_Primary/Microsoft.svg', 'Microsoft', ['Microsoft', 'Microsoft Account']),
  ('icons/2_Variations/GitHub bg.var.svg', 'GitHub bg.var', ['GitHub bg.var']),
  ('icons/3_Generic/Key.svg', 'Key', ['Key']),
]);

Uint8List sampleSimpleIcons() => simpleIconsTgz([
  {'title': 'GitHub', 'slug': 'github', 'hex': '181717'},
  {
    'title': 'Riot Games',
    'slug': 'riotgames',
    'hex': 'EB0029',
    'aliases': {
      'aka': ['Riot'],
    },
  },
  {'title': 'Huawei', 'slug': 'huawei', 'hex': 'FF0000'},
  {'title': 'X', 'slug': 'x', 'hex': '000000'},
  {'title': 'Snapchat', 'slug': 'snapchat', 'hex': 'FFFC00'},
]);

String sha256Hex(List<int> bytes) => sha256.convert(bytes).toString();
