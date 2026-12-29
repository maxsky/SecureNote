// 私密笔记本用到的那部分（M11）：新密钥、包密钥、JSON 信封、整个文件的分块加解密、私密条目的明文结构。
// 能和 Web 核对的都读 packages/shared/vectors（Web 加密的，这边解开；这边加密的，和向量逐字节一样）。
import 'dart:convert';
import 'dart:io';
import 'dart:typed_data';

import 'package:sn_crypto/sn_crypto.dart';
import 'package:sn_crypto/vault_items.dart';
import 'package:test/test.dart';

import 'vector_checks.dart';
import 'vectors_test.dart' show vectorsDir;

Map<String, dynamic> _load(String name) =>
    jsonDecode(File('$vectorsDir/$name').readAsStringSync()) as Map<String, dynamic>;

List<Map<String, dynamic>> _vectors(String name) => (_load(name)['vectors'] as List).cast<Map<String, dynamic>>();

const instanceId = '6f1c2a94-3b7e-4d21-9c58-0a4e7b9d2f13';
const vkId = '01938a6e-0000-7000-8000-00000000a001';

void main() {
  late SnCrypto c;
  late Directory dir;
  setUpAll(() async {
    c = await SnCrypto.init();
    dir = Directory.systemTemp.createTempSync('sn_crypto_test');
  });
  tearDownAll(() => dir.deleteSync(recursive: true));

  VaultKeyring keyring({String instance = instanceId, String vk = vkId}) =>
      VaultKeyring(c, instanceId: instance, vkId: vk, vaultKey: c.generateKey());

  group('随机数和新密钥', () {
    test('长度对，每次都不一样', () {
      expect(c.generateKey(), hasLength(keyBytes));
      expect(c.generateNoncePrefix(), hasLength(noncePrefixBytes));
      expect(fromBase64Url(c.generateSalt()), hasLength(saltBytes));
      expect(toHex(c.generateKey()), isNot(toHex(c.generateKey())));
    });
  });

  group('包密钥', () {
    test('wrapVaultKey 和 unwrapVaultKey 互逆；换了密钥槽 id 或 vk_id 就解不开', () {
      final kek = c.generateKey();
      final vk = c.generateKey();
      final slot = c.wrapVaultKey(kek, vk, instanceId: instanceId, vkId: vkId, slotId: 'slot-1');
      expect(slot[3], EnvelopeKind.keyslot);
      expect(c.unwrapVaultKey(kek, slot, instanceId: instanceId, vkId: vkId, slotId: 'slot-1'), vk);
      expect(
        () => c.unwrapVaultKey(kek, slot, instanceId: instanceId, vkId: vkId, slotId: 'slot-2'),
        throwsA(isA<DecryptError>()),
      );
      expect(
        () => c.unwrapVaultKey(kek, slot, instanceId: instanceId, vkId: 'other', slotId: 'slot-1'),
        throwsA(isA<DecryptError>()),
      );
    });

    test('密钥槽向量（keyslot.json）的 KEK 和位置：这边包的，用同样的 KEK 解出同一把 Vault Key', () {
      for (final v in _vectors('keyslot.json')) {
        final kek = hex(v['kek_hex'] as String);
        final vk = hex(v['vault_key_hex'] as String);
        final at = (instanceId: v['instance_id'] as String, vkId: v['vk_id'] as String, slotId: v['slot_id'] as String);
        final slot = c.wrapVaultKey(kek, vk, instanceId: at.instanceId, vkId: at.vkId, slotId: at.slotId);
        expect(slot.length, hex(v['envelope_hex'] as String).length, reason: v['name'] as String);
        expect(c.unwrapVaultKey(kek, slot, instanceId: at.instanceId, vkId: at.vkId, slotId: at.slotId), vk);
      }
    });
  });

  group('JSON 信封', () {
    test('Web 加密的元数据和正文（envelope.json）：openJson 解出的值重新编码后和原来的字节一样', () {
      for (final v in _vectors('envelope.json')) {
        final kind = v['kind'] as int;
        if (kind < EnvelopeKind.noteMeta || kind > EnvelopeKind.attachmentMeta) continue;
        final a = v['aad'] as Map<String, dynamic>;
        final aad = EnvelopeAad(
          instanceId: a['instance_id'] as String,
          vkId: a['vk_id'] as String,
          itemId: a['item_id'] as String,
          revision: a['revision'] as int?,
        );
        final value = c.openJson(kind, hex(v['key_hex'] as String), hex(v['envelope_hex'] as String), aad);
        // 键的顺序和空白不属于规范；这几条向量是 JSON.stringify 的结果，Dart 的 jsonEncode 恰好一致
        expect(jsonEncode(value), v['plaintext_utf8'], reason: v['name'] as String);
      }
    });

    test('明文不是 JSON、不是合法的 UTF-8：DecryptError', () {
      final key = c.generateKey();
      const aad = EnvelopeAad(instanceId: instanceId, vkId: vkId, itemId: 'n1');
      final notJson = c.sealEnvelope(EnvelopeKind.noteMeta, key, utf8.encode('{"title":'), aad);
      expect(() => c.openJson(EnvelopeKind.noteMeta, key, notJson, aad), throwsA(isA<DecryptError>()));
      final badUtf8 = c.sealEnvelope(EnvelopeKind.noteMeta, key, Uint8List.fromList([0x22, 0xff, 0x22]), aad);
      expect(() => c.openJson(EnvelopeKind.noteMeta, key, badUtf8, aad), throwsA(isA<DecryptError>()));
    });
  });

  group('私密条目的明文结构', () {
    test('Web 加密的向量：文件夹、笔记元数据、两种正文、附件元数据都按结构解得开', () {
      final byName = {for (final v in _vectors('envelope.json')) v['name'] as String: v};
      VaultKeyring ring(Map<String, dynamic> v) {
        final a = v['aad'] as Map<String, dynamic>;
        return VaultKeyring(
          c,
          instanceId: a['instance_id'] as String,
          vkId: a['vk_id'] as String,
          vaultKey: Uint8List(keyBytes),
        );
      }

      String item(Map<String, dynamic> v) => (v['aad'] as Map<String, dynamic>)['item_id'] as String;
      Uint8List key(Map<String, dynamic> v) => hex(v['key_hex'] as String);
      String env(Map<String, dynamic> v) => v['envelope_base64url'] as String;

      final folder = byName['folder-meta']!;
      expect(ring(folder).openFolderMeta(key(folder), item(folder), env(folder)).name, '证件与合同');

      final meta = byName['note-meta']!;
      final note = ring(meta).openNoteMeta(key(meta), item(meta), env(meta));
      expect(note.title, '周末购物清单 🛒');
      expect(note.excerpt, '', reason: '没有摘要的按空的处理');

      final md = byName['note-content-markdown']!;
      final rev = (md['aad'] as Map<String, dynamic>)['revision'] as int;
      final markdown = ring(md).openNoteContent(key(md), item(md), rev, env(md));
      expect(markdown.format, 'markdown');
      expect(markdown.docJson, isNull);
      expect(markdown.markdown, startsWith('# 周末购物清单'));

      final rich = byName['note-content-rich']!;
      final richRev = (rich['aad'] as Map<String, dynamic>)['revision'] as int;
      final doc = ring(rich).openNoteContent(key(rich), item(rich), richRev, env(rich));
      expect(doc.format, 'rich');
      expect(jsonDecode(doc.docJson!), {
        'type': 'doc',
        'content': [
          {
            'type': 'paragraph',
            'content': [
              {'type': 'text', 'text': '保险箱密码在第 3 页'},
            ],
          },
        ],
      });

      final att = byName['attachment-meta']!;
      final file = ring(att).openAttachmentMeta(key(att), item(att), env(att));
      expect(file.name, '护照扫描件.jpg');
      expect(file.mime, 'image/jpeg');
      expect(file.size, 3158073);
      expect((file.width, file.height, file.duration, file.thumbMime), (4032, 3024, null, null));
    });

    test('自己加密、自己解开；位置不对（实例、Vault Key、条目、修订号）都解不开', () {
      final r = keyring();
      final made = r.newDek('note-1');
      expect(r.openDek(made.wrapped, 'note-1'), made.dek);
      expect(() => r.openDek(made.wrapped, 'note-2'), throwsA(isA<DecryptError>()));

      final meta = r.sealNoteMeta(made.dek, 'note-1', const NoteMeta(title: '标题', excerpt: '摘要'));
      expect(r.openNoteMeta(made.dek, 'note-1', meta).excerpt, '摘要');
      expect(() => r.openNoteMeta(made.dek, 'note-2', meta), throwsA(isA<DecryptError>()));
      final elsewhere = VaultKeyring(c, instanceId: 'other-instance', vkId: vkId, vaultKey: r.exportVaultKey());
      expect(() => elsewhere.openNoteMeta(made.dek, 'note-1', meta), throwsA(isA<DecryptError>()));

      const content = NoteContent(format: 'rich', markdown: '你好\n', docJson: '{"type":"doc","content":[]}');
      final sealed = r.sealNoteContent(made.dek, 'note-1', 3, content);
      final opened = r.openNoteContent(made.dek, 'note-1', 3, sealed);
      expect((opened.format, opened.markdown, opened.docJson), ('rich', '你好\n', '{"type":"doc","content":[]}'));
      expect(() => r.openNoteContent(made.dek, 'note-1', 4, sealed), throwsA(isA<DecryptError>()));

      final folder = r.sealFolderMeta(made.dek, 'f-1', const FolderMeta(name: '文件夹'));
      expect(r.openFolderMeta(made.dek, 'f-1', folder).name, '文件夹');
      // 种类不同：拿文件夹的密文当笔记元数据解不开
      expect(() => r.openNoteMeta(made.dek, 'f-1', folder), throwsA(isA<DecryptError>()));

      const file = AttachmentMeta(name: 'a.mp4', mime: 'video/mp4', size: 10, duration: 1500, thumbMime: 'image/jpeg');
      final fileMeta = r.sealAttachmentMeta(made.dek, 'att-1', file);
      final fileBack = r.openAttachmentMeta(made.dek, 'att-1', fileMeta);
      expect(
        (fileBack.name, fileBack.duration, fileBack.thumbMime, fileBack.width),
        ('a.mp4', 1500, 'image/jpeg', null),
      );

      final thumb = Uint8List.fromList([1, 2, 3]);
      expect(r.openThumbnail(made.dek, 'att-1', r.sealThumbnail(made.dek, 'att-1', thumb)), thumb);
    });

    test('结构不对按解不开处理：没有标题、正文类型不认识、文档不是对象', () {
      final r = keyring();
      final dek = c.generateKey();
      String seal(int kind, Object value, [int? revision]) => toBase64Url(
        c.sealJson(kind, dek, value, EnvelopeAad(instanceId: instanceId, vkId: vkId, itemId: 'n', revision: revision)),
      );
      expect(
        () => r.openNoteMeta(dek, 'n', seal(EnvelopeKind.noteMeta, {'excerpt': 'x'})),
        throwsA(isA<DecryptError>()),
      );
      expect(() => r.openFolderMeta(dek, 'n', seal(EnvelopeKind.folderMeta, ['x'])), throwsA(isA<DecryptError>()));
      expect(
        () => r.openNoteContent(dek, 'n', 1, seal(EnvelopeKind.noteContent, {'format': 'html', 'markdown': ''}, 1)),
        throwsA(isA<DecryptError>()),
      );
      expect(
        () => r.openNoteContent(
          dek,
          'n',
          1,
          seal(EnvelopeKind.noteContent, {'format': 'rich', 'doc': 'x', 'markdown': ''}, 1),
        ),
        throwsA(isA<DecryptError>()),
      );
      expect(() => r.openNoteMeta(dek, 'n', 'not base64!'), throwsA(isA<DecryptError>()));
      // 附件元数据读得宽：缺字段按没有
      final loose = r.openAttachmentMeta(dek, 'n', seal(EnvelopeKind.attachmentMeta, {'size': 'big'}));
      expect((loose.name, loose.mime, loose.size), ('', 'application/octet-stream', 0));
    });

    test('上锁（dispose）之后 Vault Key 清零，再用就是 StateError', () {
      final r = keyring();
      final copy = r.exportVaultKey();
      r.dispose();
      expect(r.disposed, isTrue);
      expect(() => r.newDek('x'), throwsStateError);
      expect(copy, hasLength(keyBytes), reason: '导出的副本由调用方自己管');
    });
  });

  group('整个文件的分块加解密', () {
    test('encryptFile 的结果和 Web 的向量逐字节一样（分块不变）；decryptFile 还原', () async {
      for (final v in _vectors('chunks.json')) {
        final size = v['plain_size'] as int;
        final plain = v['plaintext_source'] == 'inline' ? hex(v['plaintext_hex'] as String) : pattern(size);
        final dek = hex(v['dek_hex'] as String);
        final prefix = hex(v['nonce_prefix_hex'] as String);
        final aad = ChunkAad(instanceId: v['instance_id'] as String, attachmentId: v['attachment_id'] as String);
        final src = File('${dir.path}/${v['name']}.plain')..writeAsBytesSync(plain);
        final enc = '${dir.path}/${v['name']}.enc';
        final written = await c.encryptFile(dek, prefix, aad, src.path, enc);
        expect(written, v['cipher_size'], reason: v['name'] as String);
        expect(sha(File(enc).readAsBytesSync()), v['ciphertext_sha256_hex'], reason: v['name'] as String);

        final out = '${dir.path}/${v['name']}.out';
        expect(await c.decryptFile(dek, prefix, aad, enc, out), size);
        expect(sha(File(out).readAsBytesSync()), v['plaintext_sha256_hex']);
      }
    });

    test('密文被改过、被截短、换了附件 id：DecryptError，写了一半的输出删掉', () async {
      final dek = c.generateKey();
      final prefix = c.generateNoncePrefix();
      const aad = ChunkAad(instanceId: instanceId, attachmentId: 'att-1');
      final src = File('${dir.path}/two.plain')..writeAsBytesSync(pattern(chunkPlainBytes + 100));
      final enc = '${dir.path}/two.enc';
      await c.encryptFile(dek, prefix, aad, src.path, enc);
      final bytes = File(enc).readAsBytesSync();

      final tampered = File('${dir.path}/tampered.enc')
        ..writeAsBytesSync(Uint8List.fromList(bytes)..[chunkCipherBytes + 5] ^= 1);
      final out = '${dir.path}/tampered.out';
      await expectLater(c.decryptFile(dek, prefix, aad, tampered.path, out), throwsA(isA<DecryptError>()));
      expect(File(out).existsSync(), isFalse);

      // 去掉末块：第一块还是「非末块」，按末块解不开
      final truncated = File('${dir.path}/truncated.enc')..writeAsBytesSync(bytes.sublist(0, chunkCipherBytes));
      await expectLater(c.decryptFile(dek, prefix, aad, truncated.path, out), throwsA(isA<DecryptError>()));
      final odd = File('${dir.path}/odd.enc')..writeAsBytesSync(bytes.sublist(0, 10));
      await expectLater(c.decryptFile(dek, prefix, aad, odd.path, out), throwsA(isA<DecryptError>()));

      const other = ChunkAad(instanceId: instanceId, attachmentId: 'att-2');
      await expectLater(c.decryptFile(dek, prefix, other, enc, out), throwsA(isA<DecryptError>()));
      expect(File(out).existsSync(), isFalse);
    });
  });
}
