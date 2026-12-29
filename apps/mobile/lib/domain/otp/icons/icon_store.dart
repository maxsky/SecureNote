// 图标包在本机的存放（M13 阶段 7）：App 私有目录的 `otp-icons/<包的 id>/` 下，`index.json` 是索引，`icons.bin` 是所有图标首尾相接。
// 从实例下载的和手动导入的放在一起，靠索引里有没有 imported_at 区分。图标包是公开的数据，不加密；和实例无关，换实例、登出都不删。
import 'dart:convert';
import 'dart:io';
import 'dart:typed_data';

import 'icon_pack.dart';

class OtpIconStore {
  OtpIconStore(Directory support) : dir = Directory('${support.path}/otp-icons');

  final Directory dir;

  Directory _packDir(String id) {
    if (!iconPackIdPattern.hasMatch(id)) throw ArgumentError.value(id, 'id', 'not an icon pack id');
    return Directory('${dir.path}/$id');
  }

  File _blob(String id) => File('${_packDir(id).path}/icons.bin');

  /// 下载到一半的文件放在这里（[OtpIconStore.dir] 下，不在任何包的目录里）
  File incoming(String id) {
    _packDir(id);
    return File('${dir.path}/.incoming-$id');
  }

  /// 读全部包的索引。坏了的、格式不认识的当作没有
  Future<List<OtpIconPack>> loadAll() async {
    if (!await dir.exists()) return const [];
    final packs = <OtpIconPack>[];
    await for (final entity in dir.list()) {
      if (entity is! Directory) continue;
      final id = entity.uri.pathSegments.where((s) => s.isNotEmpty).last;
      if (!iconPackIdPattern.hasMatch(id)) continue;
      try {
        final json = jsonDecode(await File('${entity.path}/index.json').readAsString());
        final pack = json is Map<String, Object?> ? OtpIconPack.fromJson(json) : null;
        if (pack != null && pack.id == id && await _blob(id).exists()) packs.add(pack);
      } catch (_) {
        // 写到一半被结束、手动改坏了：下次按「没有」处理，下载的会重新下
      }
    }
    return packs;
  }

  /// 写入一个包，同 id 的旧版本整个换掉。先写在旁边的临时目录，写完再换上，中途断了不留半个包
  Future<void> save(ParsedIconPack parsed) async {
    final target = _packDir(parsed.pack.id);
    final staging = Directory('${dir.path}/.staging-${parsed.pack.id}');
    if (await staging.exists()) await staging.delete(recursive: true);
    await staging.create(recursive: true);
    await File('${staging.path}/icons.bin').writeAsBytes(parsed.blob, flush: true);
    await File('${staging.path}/index.json').writeAsString(jsonEncode(parsed.pack.toJson()), flush: true);
    if (await target.exists()) await target.delete(recursive: true);
    await staging.rename(target.path);
  }

  Future<void> delete(String id) async {
    final target = _packDir(id);
    if (await target.exists()) await target.delete(recursive: true);
  }

  /// 一个图标的字节。文件不在了（刚被删、换了版本）时返回 null
  Future<Uint8List?> read(String packId, OtpIconEntry entry) async {
    try {
      final builder = BytesBuilder(copy: false);
      await _blob(packId).openRead(entry.offset, entry.offset + entry.length).forEach(builder.add);
      final bytes = builder.takeBytes();
      return bytes.length == entry.length ? bytes : null;
    } on FileSystemException {
      return null;
    }
  }
}
