// 测试向量的核对逻辑（M9 的试验台在 App 里也跑过一遍，M10 起只在 dart test 里跑）。
import 'dart:async';
import 'dart:convert';
import 'dart:typed_data';

import 'package:crypto/crypto.dart' as dc;

import 'package:sn_crypto/sn_crypto.dart';

typedef VectorLoader = Map<String, dynamic> Function(String file);

class VectorCheck {
  VectorCheck(this.group, this.name, this.run);
  final String group;
  final String name;
  final FutureOr<void> Function(SnCrypto c) run;
}

class CheckFailure implements Exception {
  CheckFailure(this.message);
  final String message;
  @override
  String toString() => message;
}

Uint8List hex(String s) =>
    Uint8List.fromList([for (var i = 0; i < s.length; i += 2) int.parse(s.substring(i, i + 2), radix: 16)]);

String toHex(List<int> b) => b.map((x) => x.toRadixString(16).padLeft(2, '0')).join();

String sha(List<int> b) => dc.sha256.convert(b).toString();

Uint8List pattern(int n) {
  final out = Uint8List(n);
  for (var i = 0; i < n; i++) {
    out[i] = (i + i ~/ 251) % 256;
  }
  return out;
}

void eq(Object? actual, Object? expected, String what) {
  final a = actual is List<int> ? toHex(actual) : actual;
  final e = expected is List<int> ? toHex(expected) : expected;
  if (a != e) throw CheckFailure('$what: expected $e, got $a');
}

void throwsWhere(void Function() f, bool Function(Object e) ok, String what) {
  try {
    f();
  } catch (e) {
    if (ok(e)) return;
    throw CheckFailure('$what: wrong error $e');
  }
  throw CheckFailure('$what: did not fail');
}

Future<void> throwsWhereAsync(Future<void> Function() f, bool Function(Object e) ok, String what) async {
  try {
    await f();
  } catch (e) {
    if (ok(e)) return;
    throw CheckFailure('$what: wrong error $e');
  }
  throw CheckFailure('$what: did not fail');
}

EnvelopeAad _aadOf(Map<String, dynamic> a) => EnvelopeAad(
  instanceId: a['instance_id'] as String,
  vkId: a['vk_id'] as String,
  itemId: a['item_id'] as String,
  revision: a['revision'] as int?,
);

ChunkAad _chunkAadOf(Map<String, dynamic> m) =>
    ChunkAad(instanceId: m['instance_id'] as String, attachmentId: m['attachment_id'] as String);

List<Map<String, dynamic>> _list(Object? v) => (v as List).cast<Map<String, dynamic>>();

List<VectorCheck> vectorChecks(VectorLoader load, {void Function(String)? log}) {
  final checks = <VectorCheck>[];
  void add(String group, String name, FutureOr<void> Function(SnCrypto c) run) =>
      checks.add(VectorCheck(group, name, run));

  // kdf.json
  final kdf = load('kdf.json');
  for (final v in _list(kdf['vectors'])) {
    add('kdf', 'Argon2id + login-auth: ${v['name']}', (c) async {
      final password = v['password'] as String;
      eq(utf8.encode(password), v['password_utf8_hex'], 'password utf8');
      final params = KdfParams.fromJson(v['kdf'] as Map<String, dynamic>);
      final sw = Stopwatch()..start();
      final master = await c.argon2id(password, hex(v['salt_hex'] as String), params);
      sw.stop();
      log?.call('argon2id ${params.memoryKib} KiB x${params.iterations}: ${sw.elapsedMilliseconds} ms');
      eq(master, v['argon2id_hex'], 'argon2id');
      eq(c.hkdf(master, 'login-auth'), v['login_auth_hex'], 'login auth');
      eq(
        await c.deriveLoginAuth(password, v['salt_base64url'] as String, params),
        v['login_auth_base64url'],
        'login auth b64',
      );
    });
  }
  for (final v in _list(kdf['hkdf_vectors'])) {
    add('kdf', 'HKDF: ${v['name']}', (c) {
      for (final e in (v['okm_hex'] as Map).cast<String, String>().entries) {
        eq(c.hkdf(hex(v['ikm_hex'] as String), e.key.replaceAll('_', '-')), e.value, 'hkdf ${e.key}');
      }
    });
  }
  add('kdf', '参数太弱时拒绝', (c) async {
    await throwsWhereAsync(
      () => c.argon2id('x', Uint8List(16), const KdfParams(memoryKib: 16384, iterations: 3)),
      (e) => e is KdfError && e.weak,
      'weak kdf',
    );
  });

  // envelope.json
  for (final v in _list(load('envelope.json')['vectors'])) {
    add('envelope', v['name'] as String, (c) {
      final kind = v['kind'] as int;
      final aad = _aadOf(v['aad'] as Map<String, dynamic>);
      eq(utf8.decode(encodeEnvelopeAad(kind, aad)), v['aad_utf8'], 'aad');
      final key = hex(v['key_hex'] as String);
      final plain = hex(v['plaintext_hex'] as String);
      final env = c.sealEnvelopeWithNonce(kind, key, hex(v['nonce_hex'] as String), plain, aad);
      eq(env, v['envelope_hex'], 'envelope');
      eq(toBase64Url(env), v['envelope_base64url'], 'envelope b64');
      eq(fromBase64Url(v['envelope_base64url'] as String), env, 'from b64');
      eq(c.openEnvelope(kind, key, env, aad), plain, 'open');
    });
  }

  // keyslot.json
  for (final v in _list(load('keyslot.json')['vectors'])) {
    add('keyslot', '${v['slot_type']}: ${v['name']}', (c) async {
      final type = v['slot_type'] as String;
      final Uint8List secret;
      if (type == 'password') {
        secret = await c.argon2id(
          v['password'] as String,
          hex(v['salt_hex'] as String),
          KdfParams.fromJson(v['kdf'] as Map<String, dynamic>),
        );
        eq(secret, v['argon2id_hex'], 'argon2id');
      } else if (type == 'recovery') {
        secret = hex(v['recovery_key_hex'] as String);
        eq(formatRecoveryKey(secret), v['recovery_key_display'], 'display');
      } else {
        secret = hex(v['prf_output_hex'] as String);
        eq(c.derivePrfKek(secret), v['kek_hex'], 'prf kek');
      }
      final kek = c.hkdf(secret, (v['hkdf_info_kek'] as String).substring(hkdfInfoPrefix.length));
      eq(kek, v['kek_hex'], 'kek');
      if (v['hkdf_info_auth'] != null) {
        final auth = c.hkdf(secret, (v['hkdf_info_auth'] as String).substring(hkdfInfoPrefix.length));
        eq(auth, v['auth_hex'], 'auth');
        eq(toBase64Url(auth), v['auth_base64url'], 'auth b64');
      }
      final aad = EnvelopeAad(
        instanceId: v['instance_id'] as String,
        vkId: v['vk_id'] as String,
        itemId: v['slot_id'] as String,
      );
      eq(utf8.decode(encodeEnvelopeAad(EnvelopeKind.keyslot, aad)), v['aad_utf8'], 'aad');
      final vk = hex(v['vault_key_hex'] as String);
      final env = c.sealEnvelopeWithNonce(EnvelopeKind.keyslot, kek, hex(v['nonce_hex'] as String), vk, aad);
      eq(env, v['envelope_hex'], 'envelope');
      eq(c.unwrapVaultKey(kek, env, instanceId: aad.instanceId, vkId: aad.vkId, slotId: aad.itemId), vk, 'unwrap');
    });
  }

  // chunks.json
  final chunks = load('chunks.json');
  add('chunks', '长度换算', (c) {
    for (final s in _list(chunks['size_cases'])) {
      eq(chunkCount(s['plain_size'] as int), s['chunk_count'], 'count ${s['note']}');
      eq(cipherSize(s['plain_size'] as int), s['cipher_size'], 'cipher ${s['note']}');
      eq(plainSize(s['cipher_size'] as int), s['plain_size'], 'plain ${s['note']}');
    }
    for (final s in _list(chunks['invalid_cipher_sizes'])) {
      final size = s['cipher_size'] as int;
      throwsWhere(() => plainSize(size), (e) => e is RangeError, 'invalid size ${s['note']}');
      if (size <= 8 * chunkCipherBytes) {
        throwsWhere(
          () => c.decryptBytes(
            Uint8List(32),
            Uint8List(19),
            const ChunkAad(instanceId: 'i', attachmentId: 'a'),
            Uint8List(size),
          ),
          (e) => e is DecryptError,
          'decrypt invalid size ${s['note']}',
        );
      }
    }
  });
  for (final v in _list(chunks['vectors'])) {
    add('chunks', v['name'] as String, (c) {
      final plain = v['plaintext_source'] == 'inline'
          ? hex(v['plaintext_hex'] as String)
          : pattern(v['plain_size'] as int);
      eq(sha(plain), v['plaintext_sha256_hex'], 'plaintext sha');
      final dek = hex(v['dek_hex'] as String);
      final prefix = hex(v['nonce_prefix_hex'] as String);
      final aad = _chunkAadOf(v);
      eq(chunkCount(plain.length), v['chunk_count'], 'count');
      final cipher = c.encryptBytes(dek, prefix, aad, plain);
      eq(cipher.length, v['cipher_size'], 'cipher size');
      eq(sha(cipher), v['ciphertext_sha256_hex'], 'cipher sha');
      if (v['ciphertext_hex'] != null) eq(cipher, v['ciphertext_hex'], 'cipher');
      for (final ch in _list(v['chunks'])) {
        final d = chunkNonceAndAad(prefix, aad, ch['index'] as int, ch['is_last'] as bool);
        eq(d.nonce, ch['nonce_hex'], 'nonce');
        eq(utf8.decode(d.aad), ch['aad_utf8'], 'aad');
        final start = ch['cipher_offset'] as int;
        final part = Uint8List.sublistView(cipher, start, start + (ch['cipher_length'] as int));
        eq(sha(part), ch['ciphertext_sha256_hex'], 'chunk sha');
        eq(part.sublist(part.length - 16), ch['tag_hex'], 'tag');
      }
      eq(c.decryptBytes(dek, prefix, aad, cipher), plain, 'decrypt');
    });
  }

  // recovery.json
  final recovery = load('recovery.json');
  for (final v in _list(recovery['valid'])) {
    add('recovery', 'valid: ${v['name']}', (c) {
      final key = hex(v['key_hex'] as String);
      final display = formatRecoveryKey(key);
      eq(display, v['display'], 'display');
      eq(display.replaceAll('-', ''), v['encoded'], 'encoded');
      eq(parseRecoveryKey(v['display'] as String), key, 'parse display');
      eq(parseRecoveryKey(v['encoded'] as String), key, 'parse encoded');
    });
  }
  for (final v in _list(recovery['accepted_inputs'])) {
    add('recovery', 'accepted: ${v['name']}', (c) => eq(parseRecoveryKey(v['input'] as String), v['key_hex'], 'parse'));
  }
  for (final v in _list(recovery['invalid'])) {
    add('recovery', 'invalid: ${v['name']}', (c) {
      throwsWhere(
        () => parseRecoveryKey(v['input'] as String),
        (e) => e is InvalidRecoveryKeyError && e.reason == v['reason'],
        'reason ${v['reason']}',
      );
    });
  }

  // negative.json
  final neg = load('negative.json');
  add('negative', 'envelope 基准能解开', (c) {
    for (final b in _list(neg['envelope_bases'])) {
      final plain = c.openEnvelope(
        b['kind'] as int,
        hex(b['key_hex'] as String),
        hex(b['envelope_hex'] as String),
        _aadOf(b['aad'] as Map<String, dynamic>),
      );
      eq(plain, b['plaintext_hex'], 'base ${b['name']}');
    }
  });
  for (final v in _list(neg['envelope_cases'])) {
    add('negative', 'envelope 反例: ${v['name']}', (c) {
      throwsWhere(
        () => c.openEnvelope(
          v['kind'] as int,
          hex(v['key_hex'] as String),
          hex(v['envelope_hex'] as String),
          _aadOf(v['aad'] as Map<String, dynamic>),
        ),
        (e) => e is DecryptError,
        'must fail',
      );
    });
  }
  add('negative', 'chunk 基准能解开', (c) {
    final b = neg['chunk_base'] as Map<String, dynamic>;
    final plain = c.decryptChunk(
      hex(b['dek_hex'] as String),
      hex(b['nonce_prefix_hex'] as String),
      _chunkAadOf(b),
      b['index'] as int,
      b['is_last'] as bool,
      hex(b['ciphertext_hex'] as String),
    );
    eq(plain, b['plaintext_hex'], 'chunk base');
  });
  for (final v in _list(neg['chunk_cases'])) {
    add('negative', 'chunk 反例: ${v['name']}', (c) {
      final prefix = hex(v['nonce_prefix_hex'] as String);
      final d = chunkNonceAndAad(prefix, _chunkAadOf(v), v['index'] as int, v['is_last'] as bool);
      eq(d.nonce, v['nonce_hex'], 'nonce');
      eq(utf8.decode(d.aad), v['aad_utf8'], 'aad');
      throwsWhere(
        () => c.decryptChunk(
          hex(v['dek_hex'] as String),
          prefix,
          _chunkAadOf(v),
          v['index'] as int,
          v['is_last'] as bool,
          hex(v['ciphertext_hex'] as String),
        ),
        (e) => e is DecryptError,
        'must fail',
      );
    });
  }
  final fb = neg['file_base'] as Map<String, dynamic>;
  final fbDek = hex(fb['dek_hex'] as String);
  final fbPrefix = hex(fb['nonce_prefix_hex'] as String);
  final fbAad = _chunkAadOf(fb);
  Uint8List? base;
  Uint8List baseOf(SnCrypto c) => base ??= c.encryptBytes(fbDek, fbPrefix, fbAad, pattern(fb['plain_size'] as int));
  add('negative', 'file 基准', (c) {
    final plain = pattern(fb['plain_size'] as int);
    eq(sha(plain), fb['plaintext_sha256_hex'], 'plain sha');
    final b = baseOf(c);
    eq(b.length, fb['cipher_size'], 'size');
    eq(sha(b), fb['ciphertext_sha256_hex'], 'cipher sha');
    eq(c.decryptBytes(fbDek, fbPrefix, fbAad, b), plain, 'decrypt');
  });
  for (final v in _list(neg['file_cases'])) {
    add('negative', 'file 反例: ${v['name']}', (c) {
      final b = BytesBuilder(copy: false);
      final src = baseOf(c);
      for (final s in _list(v['segments'])) {
        final o = s['offset'] as int;
        b.add(Uint8List.sublistView(src, o, o + (s['length'] as int)));
      }
      final tampered = Uint8List.fromList(b.takeBytes());
      final flip = v['flip_byte_at'] as int?;
      if (flip != null) tampered[flip] ^= 0x01;
      eq(tampered.length, v['tampered_cipher_size'], 'size');
      eq(sha(tampered), v['tampered_ciphertext_sha256_hex'], 'sha');
      throwsWhere(() => c.decryptBytes(fbDek, fbPrefix, fbAad, tampered), (e) => e is DecryptError, 'must fail');
    });
  }
  for (final v in _list(neg['file_chunk_cases'])) {
    add('negative', 'file 分块反例: ${v['name']}', (c) {
      final s = v['segment'] as Map<String, dynamic>;
      final o = s['offset'] as int;
      final seg = Uint8List.sublistView(baseOf(c), o, o + (s['length'] as int));
      final d = chunkNonceAndAad(fbPrefix, fbAad, v['index'] as int, v['is_last'] as bool);
      eq(d.nonce, v['nonce_hex'], 'nonce');
      eq(utf8.decode(d.aad), v['aad_utf8'], 'aad');
      throwsWhere(
        () => c.decryptChunk(fbDek, fbPrefix, fbAad, v['index'] as int, v['is_last'] as bool, seg),
        (e) => e is DecryptError,
        'must fail',
      );
    });
  }
  return checks;
}
