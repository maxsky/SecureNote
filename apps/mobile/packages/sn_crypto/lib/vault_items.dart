// 私密条目里加密的明文（docs/06-crypto-spec.md 第 5 节）。
// 结构和 Web 读写的一样（apps/web/app/features/vault/core/vault-library.ts、attachments/core/vault-attachments.ts）：
//
//   文件夹元数据（种类 5）  {"name": "…"}
//   笔记元数据（种类 3）    {"title": "…", "excerpt": "…"}，摘要可以没有
//   笔记正文（种类 4）      {"format": "rich", "doc": {…}, "markdown": "…"} 或 {"format": "markdown", "markdown": "…"}，
//                          修订号是正文的版本号（content_version）
//   附件元数据（种类 6）    {"name", "mime", "size", "width", "height", "duration", "thumb_mime"}
//   缩略图（种类 7）        图片的原始字节，不是 JSON
//
// 每个条目有自己的 DEK，DEK 由 Vault Key 加密（种类 2）。读的时候结构不对和解不开一样，都是 DecryptError：
// 密文损坏或被换过的条目由调用方单列出来（「无法解密的条目」），不让整个列表打不开。
library;

import 'dart:convert';
import 'dart:typed_data';

import 'sn_crypto.dart';

class FolderMeta {
  const FolderMeta({required this.name});
  final String name;
}

class NoteMeta {
  const NoteMeta({required this.title, this.excerpt = ''});
  final String title;
  final String excerpt;
}

class NoteContent {
  const NoteContent({required this.format, required this.markdown, this.docJson});

  /// rich 或 markdown
  final String format;

  /// 富文本的文档（Tiptap 的 JSON），按文本存；Markdown 笔记没有
  final String? docJson;
  final String markdown;
}

class AttachmentMeta {
  const AttachmentMeta({
    required this.name,
    required this.mime,
    required this.size,
    this.width,
    this.height,
    this.duration,
    this.thumbMime,
  });

  final String name;
  final String mime;

  /// 明文的字节数
  final int size;
  final int? width;
  final int? height;

  /// 毫秒
  final int? duration;

  /// 缩略图的类型；没有缩略图时为空
  final String? thumbMime;
}

/// 一把解开的 Vault Key 和它所在的位置（实例 id、Vault Key 的 id），加解密私密条目都经过它。
/// 上锁时调用 [dispose]：Vault Key 清零，之后再用就抛出 StateError。
class VaultKeyring {
  VaultKeyring(this.crypto, {required this.instanceId, required this.vkId, required Uint8List vaultKey})
    : _vaultKey = Uint8List.fromList(vaultKey) {
    if (vaultKey.length != keyBytes) throw ArgumentError('The Vault Key must be $keyBytes bytes');
  }

  final SnCrypto crypto;
  final String instanceId;
  final String vkId;
  Uint8List? _vaultKey;

  bool get disposed => _vaultKey == null;

  Uint8List get _key {
    final key = _vaultKey;
    if (key == null) throw StateError('The vault is locked');
    return key;
  }

  /// Vault Key 的一份副本，用来封进 Keystore 的数据块（指纹解锁）。调用方用完清零。
  Uint8List exportVaultKey() => Uint8List.fromList(_key);

  void dispose() {
    final key = _vaultKey;
    if (key != null) key.fillRange(0, key.length, 0);
    _vaultKey = null;
  }

  EnvelopeAad _aad(String itemId, [int? revision]) =>
      EnvelopeAad(instanceId: instanceId, vkId: vkId, itemId: itemId, revision: revision);

  // ---------- DEK ----------

  /// 新条目（或者解不开、要修好的文件夹）的 DEK：返回 DEK 和被 Vault Key 加密后的文本。
  ({Uint8List dek, String wrapped}) newDek(String itemId) {
    final dek = crypto.generateKey();
    final wrapped = crypto.wrapDek(_key, dek, instanceId: instanceId, vkId: vkId, itemId: itemId);
    return (dek: dek, wrapped: toBase64Url(wrapped));
  }

  /// 解开条目的 DEK。调用方用完（或上锁时）清零。
  Uint8List openDek(String wrapped, String itemId) =>
      crypto.unwrapDek(_key, _envelope(wrapped), instanceId: instanceId, vkId: vkId, itemId: itemId);

  /// 把已有的 DEK 用这把 Vault Key 重新包一次（备份是重建之前的、移动时换了条目的 id）。
  String wrapDek(Uint8List dek, String itemId) =>
      toBase64Url(crypto.wrapDek(_key, dek, instanceId: instanceId, vkId: vkId, itemId: itemId));

  // ---------- 文件夹 ----------

  String sealFolderMeta(Uint8List dek, String folderId, FolderMeta meta) =>
      _seal(EnvelopeKind.folderMeta, dek, {'name': meta.name}, _aad(folderId));

  FolderMeta openFolderMeta(Uint8List dek, String folderId, String text) {
    final value = _object(_open(EnvelopeKind.folderMeta, dek, text, _aad(folderId)));
    return FolderMeta(name: _string(value['name']));
  }

  // ---------- 笔记 ----------

  String sealNoteMeta(Uint8List dek, String noteId, NoteMeta meta) =>
      _seal(EnvelopeKind.noteMeta, dek, {'title': meta.title, 'excerpt': meta.excerpt}, _aad(noteId));

  NoteMeta openNoteMeta(Uint8List dek, String noteId, String text) {
    final value = _object(_open(EnvelopeKind.noteMeta, dek, text, _aad(noteId)));
    final excerpt = value['excerpt'];
    return NoteMeta(title: _string(value['title']), excerpt: excerpt is String ? excerpt : '');
  }

  /// revision 是这份正文保存成功之后的版本号：新建时是 1，保存时是基准版本加 1。
  String sealNoteContent(Uint8List dek, String noteId, int revision, NoteContent content) {
    final Map<String, Object?> value;
    if (content.format == 'rich') {
      final doc = content.docJson;
      value = {'format': 'rich', 'doc': doc == null ? null : jsonDecode(doc), 'markdown': content.markdown};
    } else {
      value = {'format': content.format, 'markdown': content.markdown};
    }
    return _seal(EnvelopeKind.noteContent, dek, value, _aad(noteId, revision));
  }

  NoteContent openNoteContent(Uint8List dek, String noteId, int revision, String text) {
    final value = _object(_open(EnvelopeKind.noteContent, dek, text, _aad(noteId, revision)));
    final format = _string(value['format']);
    if (format != 'rich' && format != 'markdown') throw const DecryptError();
    final doc = value['doc'];
    if (doc != null && doc is! Map) throw const DecryptError();
    return NoteContent(
      format: format,
      markdown: _string(value['markdown']),
      docJson: format == 'rich' && doc != null ? jsonEncode(doc) : null,
    );
  }

  // ---------- 附件 ----------

  String sealAttachmentMeta(Uint8List dek, String attachmentId, AttachmentMeta meta) =>
      _seal(EnvelopeKind.attachmentMeta, dek, {
        'name': meta.name,
        'mime': meta.mime,
        'size': meta.size,
        'width': meta.width,
        'height': meta.height,
        'duration': meta.duration,
        'thumb_mime': meta.thumbMime,
      }, _aad(attachmentId));

  /// Web 写的时候不校验，这里读得宽一些：缺的、类型不对的字段按「没有」处理，只有解不开才算坏。
  AttachmentMeta openAttachmentMeta(Uint8List dek, String attachmentId, String text) {
    final value = _object(_open(EnvelopeKind.attachmentMeta, dek, text, _aad(attachmentId)));
    String? str(Object? v) => v is String ? v : null;
    int? integer(Object? v) => v is num && v.isFinite ? v.toInt() : null;
    return AttachmentMeta(
      name: str(value['name']) ?? '',
      mime: str(value['mime']) ?? 'application/octet-stream',
      size: integer(value['size']) ?? 0,
      width: integer(value['width']),
      height: integer(value['height']),
      duration: integer(value['duration']),
      thumbMime: str(value['thumb_mime']),
    );
  }

  /// 缩略图（视频的封面）：原始字节加密成种类 7 的信封。
  Uint8List sealThumbnail(Uint8List dek, String attachmentId, Uint8List image) =>
      crypto.sealEnvelope(EnvelopeKind.thumbnail, dek, image, _aad(attachmentId));

  Uint8List openThumbnail(Uint8List dek, String attachmentId, Uint8List envelope) =>
      crypto.openEnvelope(EnvelopeKind.thumbnail, dek, envelope, _aad(attachmentId));

  // ---------- 内部 ----------

  String _seal(int kind, Uint8List dek, Object value, EnvelopeAad aad) =>
      toBase64Url(crypto.sealJson(kind, dek, value, aad));

  Object? _open(int kind, Uint8List dek, String text, EnvelopeAad aad) =>
      crypto.openJson(kind, dek, _envelope(text), aad);

  static Uint8List _envelope(String text) {
    try {
      return fromBase64Url(text);
    } on FormatException catch (e) {
      throw DecryptError(e);
    }
  }

  static Map<String, Object?> _object(Object? value) {
    if (value is! Map<String, Object?>) throw const DecryptError();
    return value;
  }

  static String _string(Object? value) {
    if (value is! String) throw const DecryptError();
    return value;
  }
}
