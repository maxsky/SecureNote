// packages/crypto 的 Dart 移植。规范见 docs/06-crypto-spec.md。
// libsodium（经 package:sodium，构建钩子现场编译 1.0.22）提供 Argon2id、HKDF-SHA256、XChaCha20-Poly1305 IETF；
// SHA-256（恢复密钥的校验和）用 Dart 官方的 package:crypto。
// 测试读仓库里的 packages/shared/vectors，和 Web 端核对同一份向量（test/vectors_test.dart）。
library;

import 'dart:convert';
import 'dart:io';
import 'dart:typed_data';

import 'package:crypto/crypto.dart' as dart_crypto;
import 'package:sodium/sodium_sumo.dart';

const keyBytes = 32;
const saltBytes = 16;
const hkdfInfoPrefix = 'securenote/v1/';
const aadPrefix = 'securenote/v1';
const aeadNonceBytes = 24;
const aeadTagBytes = 16;
const envelopeHeaderBytes = 4;
const envelopeVersion = 1;
const envelopeOverheadBytes = envelopeHeaderBytes + aeadNonceBytes + aeadTagBytes;

const chunkPlainBytes = 1048576;
const chunkTagBytes = 16;
const chunkCipherBytes = chunkPlainBytes + chunkTagBytes;
const noncePrefixBytes = 19;
const maxChunkCount = 0x100000000;

class EnvelopeKind {
  static const keyslot = 1;
  static const wrappedDek = 2;
  static const noteMeta = 3;
  static const noteContent = 4;
  static const folderMeta = 5;
  static const attachmentMeta = 6;
  static const thumbnail = 7;
  static bool isKnown(int kind) => kind >= 1 && kind <= 7;
}

class DecryptError implements Exception {
  const DecryptError([this.cause]);
  final Object? cause;
  @override
  String toString() => 'DecryptError(${cause ?? ''})';
}

class InvalidRecoveryKeyError implements Exception {
  const InvalidRecoveryKeyError(this.reason);
  final String reason; // character | length | checksum
  @override
  String toString() => 'InvalidRecoveryKeyError($reason)';
}

class KdfError implements Exception {
  const KdfError(this.message, {this.weak = false});
  final String message;
  final bool weak;
  @override
  String toString() => 'KdfError($message)';
}

class KdfParams {
  const KdfParams({required this.memoryKib, required this.iterations, this.parallelism = 1, this.alg = 'argon2id'});
  factory KdfParams.fromJson(Map<String, dynamic> json) => KdfParams(
    alg: json['alg'] as String,
    memoryKib: json['memory_kib'] as int,
    iterations: json['iterations'] as int,
    parallelism: json['parallelism'] as int,
  );
  final String alg;
  final int memoryKib;
  final int iterations;
  final int parallelism;

  static const defaults = KdfParams(memoryKib: 64 * 1024, iterations: 3);

  void check() {
    if (alg != 'argon2id') throw KdfError('Unsupported key derivation algorithm: $alg');
    if (memoryKib < 32 * 1024 || iterations < 2) {
      throw const KdfError('KDF parameters below the allowed minimum', weak: true);
    }
    if (memoryKib > 1024 * 1024 || iterations > 64) {
      throw const KdfError('KDF parameters exceed what this client supports');
    }
    if (parallelism != 1) throw KdfError('Only parallelism 1 is supported, got $parallelism');
  }
}

class EnvelopeAad {
  const EnvelopeAad({required this.instanceId, required this.vkId, required this.itemId, this.revision});
  final String instanceId;
  final String vkId;
  final String itemId;
  final int? revision;
}

class ChunkAad {
  const ChunkAad({required this.instanceId, required this.attachmentId});
  final String instanceId;
  final String attachmentId;
}

class UnlockKeys {
  const UnlockKeys(this.kek, this.auth);
  final Uint8List kek;
  final String auth; // Base64URL
}

// ---------- Base64URL（无填充） ----------

final _base64UrlPattern = RegExp(r'^[A-Za-z0-9_-]*$');

String toBase64Url(List<int> bytes) => base64Url.encode(bytes).replaceAll('=', '');

Uint8List fromBase64Url(String text) {
  if (!_base64UrlPattern.hasMatch(text) || text.length % 4 == 1) {
    throw const FormatException('Not a valid Base64URL string');
  }
  final padded = text.padRight(text.length + (4 - text.length % 4) % 4, '=');
  return base64Url.decode(padded);
}

// ---------- AAD ----------

void _assertAadField(String value, String what) {
  if (value.isEmpty) throw ArgumentError('$what must not be empty');
  if (value.contains('|')) throw ArgumentError('$what must not contain "|"');
}

Uint8List encodeEnvelopeAad(int kind, EnvelopeAad aad) {
  if (!EnvelopeKind.isKnown(kind)) throw ArgumentError('Unknown envelope kind: $kind');
  _assertAadField(aad.instanceId, 'instance id');
  _assertAadField(aad.vkId, 'Vault Key id');
  _assertAadField(aad.itemId, 'item id');
  var revision = '';
  if (kind == EnvelopeKind.noteContent) {
    final r = aad.revision;
    if (r == null || r < 0 || r > 9007199254740991) {
      throw ArgumentError('Note content needs a revision that is a non-negative integer');
    }
    revision = '$r';
  } else if (aad.revision != null) {
    throw ArgumentError('Only note content carries a revision');
  }
  return utf8.encode('$aadPrefix|$kind|${aad.instanceId}|${aad.vkId}|${aad.itemId}|$revision');
}

({Uint8List nonce, Uint8List aad}) chunkNonceAndAad(Uint8List noncePrefix, ChunkAad aad, int index, bool isLast) {
  if (noncePrefix.length != noncePrefixBytes) throw ArgumentError('The nonce prefix must be $noncePrefixBytes bytes');
  if (index < 0 || index >= maxChunkCount) throw ArgumentError('The chunk index must fit in 4 bytes');
  _assertAadField(aad.instanceId, 'instance id');
  _assertAadField(aad.attachmentId, 'attachment id');
  final flag = isLast ? 1 : 0;
  final nonce = Uint8List(aeadNonceBytes)..setAll(0, noncePrefix);
  ByteData.sublistView(nonce).setUint32(noncePrefixBytes, index, Endian.big);
  nonce[aeadNonceBytes - 1] = flag;
  final aadBytes = utf8.encode('$aadPrefix|chunk|${aad.instanceId}|${aad.attachmentId}|$index|$flag');
  return (nonce: nonce, aad: aadBytes);
}

// ---------- 分块的长度换算 ----------

int chunkCount(int plainSize) {
  if (plainSize < 0) throw RangeError('plaintext size must be a non-negative integer');
  final count = plainSize == 0 ? 1 : (plainSize + chunkPlainBytes - 1) ~/ chunkPlainBytes;
  if (count > maxChunkCount) throw RangeError('File too large: the chunk index does not fit in 4 bytes');
  return count;
}

int cipherSize(int plainSize) => plainSize + chunkCount(plainSize) * chunkTagBytes;

int plainSize(int cipherSize) {
  if (cipherSize < 0) throw RangeError('ciphertext size must be a non-negative integer');
  final full = cipherSize ~/ chunkCipherBytes;
  final rest = cipherSize % chunkCipherBytes;
  if (full > maxChunkCount || (full == maxChunkCount && rest > 0)) {
    throw RangeError('File too large: the chunk index does not fit in 4 bytes');
  }
  if (rest == 0) {
    if (full == 0) throw RangeError('Invalid ciphertext size: at least one auth tag is required');
    return full * chunkPlainBytes;
  }
  if (rest < chunkTagBytes) throw RangeError('Invalid ciphertext size: the last chunk is shorter than an auth tag');
  if (rest == chunkTagBytes && full > 0) {
    throw RangeError('Invalid ciphertext size: no empty last chunk may follow full chunks');
  }
  return full * chunkPlainBytes + rest - chunkTagBytes;
}

bool _isValidPlainLength(int length, int index, bool isLast) {
  if (!isLast) return length == chunkPlainBytes;
  return length <= chunkPlainBytes && (length > 0 || index == 0);
}

// ---------- 用到 libsodium 的部分 ----------

class SnCrypto {
  SnCrypto(this.sodium);

  final SodiumSumo sodium;

  static Future<SnCrypto> init() async => SnCrypto(await SodiumSumoInit.init());

  /// Argon2id。默认参数（64 MiB、3 轮）在手机上要几百毫秒到一秒多，放到另一个 isolate 里算，
  /// 不占住调用它的线程（界面不卡）。参数的检查在调用方这边做，出错时直接抛出。
  Future<Uint8List> argon2id(String password, Uint8List salt, KdfParams kdf) {
    kdf.check();
    if (salt.length != saltBytes) throw KdfError('The salt must be $saltBytes bytes, got ${salt.length}');
    final sodium = this.sodium;
    return sodium.runIsolated((_, _) => _argon2id(sodium, password, salt, kdf));
  }

  static Uint8List _argon2id(SodiumSumo sodium, String password, Uint8List salt, KdfParams kdf) {
    final key = sodium.crypto.pwhash.callStr(
      outLen: keyBytes,
      password: password,
      salt: salt,
      opsLimit: kdf.iterations,
      memLimit: kdf.memoryKib * 1024,
      alg: CryptoPwhashAlgorithm.argon2id13,
    );
    try {
      return key.extractBytes();
    } finally {
      key.dispose();
    }
  }

  /// HKDF-SHA256，盐为空，info = "securenote/v1/<label>"，输出 32 字节。
  Uint8List hkdf(Uint8List secret, String label) {
    final hkdf = sodium.crypto.kdfHkdfSha256;
    final prk = hkdf.extract(ikm: secret);
    try {
      final okm = hkdf.expand(masterKey: prk, context: '$hkdfInfoPrefix$label', outLen: keyBytes);
      try {
        return okm.extractBytes();
      } finally {
        okm.dispose();
      }
    } finally {
      prk.dispose();
    }
  }

  Future<String> deriveLoginAuth(String password, String saltBase64Url, [KdfParams kdf = KdfParams.defaults]) async {
    final master = await argon2id(password, fromBase64Url(saltBase64Url), kdf);
    try {
      return toBase64Url(hkdf(master, 'login-auth'));
    } finally {
      master.fillRange(0, master.length, 0);
    }
  }

  UnlockKeys _unlockKeys(Uint8List secret, String kekLabel, String authLabel) =>
      UnlockKeys(hkdf(secret, kekLabel), toBase64Url(hkdf(secret, authLabel)));

  Future<UnlockKeys> deriveVaultPasswordKeys(String password, String saltBase64Url, KdfParams kdf) async {
    final vp = await argon2id(password, fromBase64Url(saltBase64Url), kdf);
    try {
      return _unlockKeys(vp, 'vault-kek', 'vault-auth');
    } finally {
      vp.fillRange(0, vp.length, 0);
    }
  }

  UnlockKeys deriveRecoveryKeys(Uint8List recoveryKey) {
    if (recoveryKey.length != keyBytes) throw ArgumentError('The recovery key must be $keyBytes bytes');
    return _unlockKeys(recoveryKey, 'recovery-kek', 'recovery-auth');
  }

  Uint8List derivePrfKek(Uint8List prfOutput) {
    if (prfOutput.length != keyBytes) throw ArgumentError('The PRF output must be $keyBytes bytes');
    return hkdf(prfOutput, 'prf-kek');
  }

  Uint8List aeadEncrypt(Uint8List key, Uint8List nonce, Uint8List plaintext, Uint8List aad) {
    if (key.length != keyBytes) throw ArgumentError('The key must be $keyBytes bytes');
    if (nonce.length != aeadNonceBytes) throw ArgumentError('The nonce must be $aeadNonceBytes bytes');
    final k = sodium.secureCopy(key);
    try {
      return sodium.crypto.aeadXChaCha20Poly1305IETF.encrypt(
        message: plaintext,
        nonce: nonce,
        key: k,
        additionalData: aad,
      );
    } finally {
      k.dispose();
    }
  }

  Uint8List aeadDecrypt(Uint8List key, Uint8List nonce, Uint8List sealed, Uint8List aad) {
    if (key.length != keyBytes || nonce.length != aeadNonceBytes || sealed.length < aeadTagBytes) {
      throw const DecryptError();
    }
    final k = sodium.secureCopy(key);
    try {
      return sodium.crypto.aeadXChaCha20Poly1305IETF.decrypt(
        cipherText: sealed,
        nonce: nonce,
        key: k,
        additionalData: aad,
      );
    } on SodiumException catch (e) {
      throw DecryptError(e);
    } finally {
      k.dispose();
    }
  }

  Uint8List sealEnvelopeWithNonce(int kind, Uint8List key, Uint8List nonce, Uint8List plaintext, EnvelopeAad aad) {
    final sealed = aeadEncrypt(key, nonce, plaintext, encodeEnvelopeAad(kind, aad));
    return Uint8List(envelopeHeaderBytes + aeadNonceBytes + sealed.length)
      ..setAll(0, [0x53, 0x4e, envelopeVersion, kind])
      ..setAll(envelopeHeaderBytes, nonce)
      ..setAll(envelopeHeaderBytes + aeadNonceBytes, sealed);
  }

  Uint8List sealEnvelope(int kind, Uint8List key, Uint8List plaintext, EnvelopeAad aad) =>
      sealEnvelopeWithNonce(kind, key, sodium.randombytes.buf(aeadNonceBytes), plaintext, aad);

  Uint8List openEnvelope(int kind, Uint8List key, Uint8List envelope, EnvelopeAad aad) {
    final Uint8List aadBytes;
    try {
      aadBytes = encodeEnvelopeAad(kind, aad);
    } catch (e) {
      throw DecryptError(e);
    }
    if (envelope.length < envelopeOverheadBytes ||
        envelope[0] != 0x53 ||
        envelope[1] != 0x4e ||
        envelope[2] != envelopeVersion ||
        envelope[3] != kind) {
      throw const DecryptError();
    }
    final nonce = Uint8List.sublistView(envelope, envelopeHeaderBytes, envelopeHeaderBytes + aeadNonceBytes);
    final sealed = Uint8List.sublistView(envelope, envelopeHeaderBytes + aeadNonceBytes);
    return aeadDecrypt(key, nonce, sealed, aadBytes);
  }

  Uint8List _openKey(int kind, Uint8List key, Uint8List envelope, EnvelopeAad aad) {
    final plain = openEnvelope(kind, key, envelope, aad);
    if (plain.length != keyBytes) {
      plain.fillRange(0, plain.length, 0);
      throw const DecryptError();
    }
    return plain;
  }

  Uint8List unwrapVaultKey(
    Uint8List kek,
    Uint8List envelope, {
    required String instanceId,
    required String vkId,
    required String slotId,
  }) => _openKey(EnvelopeKind.keyslot, kek, envelope, EnvelopeAad(instanceId: instanceId, vkId: vkId, itemId: slotId));

  Uint8List unwrapDek(
    Uint8List vaultKey,
    Uint8List envelope, {
    required String instanceId,
    required String vkId,
    required String itemId,
  }) => _openKey(
    EnvelopeKind.wrappedDek,
    vaultKey,
    envelope,
    EnvelopeAad(instanceId: instanceId, vkId: vkId, itemId: itemId),
  );

  // ---------- 随机数与新密钥（docs/06-crypto-spec.md 第 2、4.1 节） ----------

  /// 取 length 个密码学随机字节（libsodium 的 randombytes_buf）。
  Uint8List randomBytes(int length) => sodium.randombytes.buf(length);

  /// 一把新的 32 字节密钥：Vault Key、DEK、恢复密钥、App 的设备解锁凭据都是这个长度。
  Uint8List generateKey() => randomBytes(keyBytes);

  /// 一个新的 16 字节盐（Base64URL）：创建私密笔记本、修改二级密码时用。
  String generateSalt() => toBase64Url(randomBytes(saltBytes));

  /// 一个新的附件 nonce 前缀（19 字节），每个附件一个，存在附件行上。
  Uint8List generateNoncePrefix() => randomBytes(noncePrefixBytes);

  // ---------- 包密钥 ----------

  /// 用某个解锁手段的 KEK 加密 Vault Key，得到密钥槽的密文信封（种类 1，条目 id 是密钥槽 id）。
  Uint8List wrapVaultKey(
    Uint8List kek,
    Uint8List vaultKey, {
    required String instanceId,
    required String vkId,
    required String slotId,
  }) {
    if (vaultKey.length != keyBytes) throw ArgumentError('The Vault Key must be $keyBytes bytes');
    return sealEnvelope(
      EnvelopeKind.keyslot,
      kek,
      vaultKey,
      EnvelopeAad(instanceId: instanceId, vkId: vkId, itemId: slotId),
    );
  }

  /// 用 Vault Key 加密一把 DEK（种类 2，条目 id 是笔记、文件夹或附件的 id）。
  Uint8List wrapDek(
    Uint8List vaultKey,
    Uint8List dek, {
    required String instanceId,
    required String vkId,
    required String itemId,
  }) {
    if (dek.length != keyBytes) throw ArgumentError('The DEK must be $keyBytes bytes');
    return sealEnvelope(
      EnvelopeKind.wrappedDek,
      vaultKey,
      dek,
      EnvelopeAad(instanceId: instanceId, vkId: vkId, itemId: itemId),
    );
  }

  // ---------- 明文是 JSON 的信封（笔记和文件夹的元数据、笔记正文、附件元数据） ----------

  /// 把一个值按 JSON 加密：明文是 `jsonEncode(value)` 的 UTF-8，和 Web 的 `sealJson` 一样。
  /// 键的顺序和空白不属于规范，读的一方按 JSON 解析。值不能表示成 JSON 时抛出 JsonUnsupportedObjectError。
  Uint8List sealJson(int kind, Uint8List key, Object? value, EnvelopeAad aad) {
    final plaintext = utf8.encode(jsonEncode(value));
    try {
      return sealEnvelope(kind, key, plaintext, aad);
    } finally {
      plaintext.fillRange(0, plaintext.length, 0);
    }
  }

  /// 解开信封并按 JSON 解析。解密失败、明文不是合法的 UTF-8 或 JSON 时一律抛出 DecryptError。
  /// 不检查解析出来的结构，调用方用之前自己校验（vault_items.dart）。
  Object? openJson(int kind, Uint8List key, Uint8List envelope, EnvelopeAad aad) {
    final plaintext = openEnvelope(kind, key, envelope, aad);
    try {
      return jsonDecode(const Utf8Decoder().convert(plaintext));
    } on FormatException catch (e) {
      throw DecryptError(e);
    } finally {
      plaintext.fillRange(0, plaintext.length, 0);
    }
  }

  Uint8List encryptChunk(
    Uint8List dek,
    Uint8List noncePrefix,
    ChunkAad aad,
    int index,
    bool isLast,
    Uint8List plaintext,
  ) {
    final d = chunkNonceAndAad(noncePrefix, aad, index, isLast);
    if (!_isValidPlainLength(plaintext.length, index, isLast)) throw ArgumentError('Wrong chunk size');
    return aeadEncrypt(dek, d.nonce, plaintext, d.aad);
  }

  Uint8List decryptChunk(
    Uint8List dek,
    Uint8List noncePrefix,
    ChunkAad aad,
    int index,
    bool isLast,
    Uint8List ciphertext,
  ) {
    final ({Uint8List nonce, Uint8List aad}) d;
    try {
      d = chunkNonceAndAad(noncePrefix, aad, index, isLast);
    } catch (e) {
      throw DecryptError(e);
    }
    if (ciphertext.length < chunkTagBytes || !_isValidPlainLength(ciphertext.length - chunkTagBytes, index, isLast)) {
      throw const DecryptError();
    }
    return aeadDecrypt(dek, d.nonce, ciphertext, d.aad);
  }

  Uint8List encryptBytes(Uint8List dek, Uint8List noncePrefix, ChunkAad aad, Uint8List plaintext) {
    final count = chunkCount(plaintext.length);
    final output = Uint8List(cipherSize(plaintext.length));
    for (var index = 0; index < count; index++) {
      final isLast = index == count - 1;
      final start = index * chunkPlainBytes;
      final end = isLast ? plaintext.length : start + chunkPlainBytes;
      final sealed = encryptChunk(dek, noncePrefix, aad, index, isLast, Uint8List.sublistView(plaintext, start, end));
      output.setAll(index * chunkCipherBytes, sealed);
    }
    return output;
  }

  Uint8List decryptBytes(Uint8List dek, Uint8List noncePrefix, ChunkAad aad, Uint8List ciphertext) {
    final int total;
    try {
      total = plainSize(ciphertext.length);
    } catch (_) {
      throw const DecryptError();
    }
    final count = chunkCount(total);
    final output = Uint8List(total);
    try {
      for (var index = 0; index < count; index++) {
        final isLast = index == count - 1;
        final start = index * chunkCipherBytes;
        final end = isLast ? ciphertext.length : start + chunkCipherBytes;
        final plain = decryptChunk(dek, noncePrefix, aad, index, isLast, Uint8List.sublistView(ciphertext, start, end));
        output.setAll(index * chunkPlainBytes, plain);
        plain.fillRange(0, plain.length, 0);
      }
    } catch (_) {
      output.fillRange(0, output.length, 0);
      rethrow;
    }
    return output;
  }

  // ---------- 整个文件（附件） ----------

  /// 把 sourcePath 按 1 MiB 分块加密，写进 targetPath（覆盖），返回密文的字节数。
  /// 在另一个 isolate 里一块一块地读、加密、写，大视频也不会把整个文件读进内存，界面不卡。
  /// 失败时删掉写了一半的 targetPath 再抛出。
  Future<int> encryptFile(
    Uint8List dek,
    Uint8List noncePrefix,
    ChunkAad aad,
    String sourcePath,
    String targetPath,
  ) async {
    if (dek.length != keyBytes) throw ArgumentError('The DEK must be $keyBytes bytes');
    chunkNonceAndAad(noncePrefix, aad, 0, true); // 先在这边检查参数
    final sodium = this.sodium;
    final prefix = Uint8List.fromList(noncePrefix);
    try {
      return await sodium.runIsolated(
        (keys, _) => _encryptFile(sodium, keys.single, prefix, aad, sourcePath, targetPath),
        secureKeys: [sodium.secureCopy(dek)],
      );
    } catch (_) {
      _deleteQuietly(targetPath);
      rethrow;
    }
  }

  /// encryptFile 的反向：把 sourcePath 的分块密文解密写进 targetPath，返回明文的字节数。
  /// 密文不完整、被改过、长度不合分块的规则时抛出 DecryptError，并删掉写了一半的 targetPath。
  Future<int> decryptFile(
    Uint8List dek,
    Uint8List noncePrefix,
    ChunkAad aad,
    String sourcePath,
    String targetPath,
  ) async {
    if (dek.length != keyBytes || noncePrefix.length != noncePrefixBytes) throw const DecryptError();
    final sodium = this.sodium;
    final prefix = Uint8List.fromList(noncePrefix);
    try {
      return await sodium.runIsolated(
        (keys, _) => _decryptFile(sodium, keys.single, prefix, aad, sourcePath, targetPath),
        secureKeys: [sodium.secureCopy(dek)],
      );
    } catch (_) {
      _deleteQuietly(targetPath);
      rethrow;
    }
  }

  static int _encryptFile(
    SodiumSumo sodium,
    SecureKey key,
    Uint8List noncePrefix,
    ChunkAad aad,
    String sourcePath,
    String targetPath,
  ) {
    final input = File(sourcePath).openSync();
    final output = File(targetPath).openSync(mode: FileMode.writeOnly);
    try {
      final size = input.lengthSync();
      final count = chunkCount(size);
      var written = 0;
      for (var index = 0; index < count; index++) {
        final isLast = index == count - 1;
        final length = isLast ? size - index * chunkPlainBytes : chunkPlainBytes;
        final plain = input.readSync(length);
        try {
          if (plain.length != length) throw FileSystemException('The file changed while being encrypted', sourcePath);
          final d = chunkNonceAndAad(noncePrefix, aad, index, isLast);
          final sealed = sodium.crypto.aeadXChaCha20Poly1305IETF.encrypt(
            message: plain,
            nonce: d.nonce,
            key: key,
            additionalData: d.aad,
          );
          output.writeFromSync(sealed);
          written += sealed.length;
        } finally {
          plain.fillRange(0, plain.length, 0);
        }
      }
      output.flushSync();
      return written;
    } finally {
      input.closeSync();
      output.closeSync();
      key.dispose();
    }
  }

  static int _decryptFile(
    SodiumSumo sodium,
    SecureKey key,
    Uint8List noncePrefix,
    ChunkAad aad,
    String sourcePath,
    String targetPath,
  ) {
    final input = File(sourcePath).openSync();
    final output = File(targetPath).openSync(mode: FileMode.writeOnly);
    try {
      final cipherLength = input.lengthSync();
      final int total;
      try {
        total = plainSize(cipherLength);
      } on RangeError catch (e) {
        throw DecryptError(e);
      }
      final count = chunkCount(total);
      for (var index = 0; index < count; index++) {
        final isLast = index == count - 1;
        final length = isLast ? cipherLength - index * chunkCipherBytes : chunkCipherBytes;
        final sealed = input.readSync(length);
        if (sealed.length != length) throw const DecryptError();
        final d = chunkNonceAndAad(noncePrefix, aad, index, isLast);
        final Uint8List plain;
        try {
          plain = sodium.crypto.aeadXChaCha20Poly1305IETF.decrypt(
            cipherText: sealed,
            nonce: d.nonce,
            key: key,
            additionalData: d.aad,
          );
        } on SodiumException catch (e) {
          throw DecryptError(e);
        }
        output.writeFromSync(plain);
        plain.fillRange(0, plain.length, 0);
      }
      output.flushSync();
      return total;
    } finally {
      input.closeSync();
      output.closeSync();
      key.dispose();
    }
  }

  static void _deleteQuietly(String path) {
    try {
      File(path).deleteSync();
    } on FileSystemException {
      // 本来就没有
    }
  }
}

// ---------- 恢复密钥（Crockford Base32 + 2 字节 SHA-256 校验和） ----------

const _alphabet = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const recoveryKeyChars = 55;

final Map<String, int> _decodeTable = () {
  final table = <String, int>{};
  for (var v = 0; v < _alphabet.length; v++) {
    table[_alphabet[v]] = v;
    table[_alphabet[v].toLowerCase()] = v;
  }
  for (final a in ['O', 'o']) {
    table[a] = 0;
  }
  for (final a in ['I', 'i', 'L', 'l']) {
    table[a] = 1;
  }
  return table;
}();

final _ignored = RegExp(r'[\s-]');

Uint8List _checksum(Uint8List key) => Uint8List.fromList(dart_crypto.sha256.convert(key).bytes.sublist(0, 2));

String formatRecoveryKey(Uint8List key) {
  if (key.length != keyBytes) throw ArgumentError('The recovery key must be $keyBytes bytes');
  final payload = Uint8List(keyBytes + 2)
    ..setAll(0, key)
    ..setAll(keyBytes, _checksum(key));
  final groups = <String>[];
  final group = StringBuffer();
  var buffer = 0;
  var bits = 0;
  void push(int value) {
    group.write(_alphabet[value]);
    if (group.length == 5) {
      groups.add(group.toString());
      group.clear();
    }
  }

  for (final byte in payload) {
    buffer = (buffer << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      bits -= 5;
      push((buffer >> bits) & 31);
    }
    buffer &= (1 << bits) - 1;
  }
  if (bits > 0) push((buffer << (5 - bits)) & 31);
  return groups.join('-');
}

Uint8List parseRecoveryKey(String text) {
  final values = <int>[];
  for (final rune in text.runes) {
    final symbol = String.fromCharCode(rune);
    if (_ignored.hasMatch(symbol)) continue;
    final value = _decodeTable[symbol];
    if (value == null) throw const InvalidRecoveryKeyError('character');
    values.add(value);
  }
  if (values.length != recoveryKeyChars) throw const InvalidRecoveryKeyError('length');
  final payload = Uint8List(keyBytes + 2);
  var buffer = 0;
  var bits = 0;
  var offset = 0;
  for (final value in values) {
    buffer = (buffer << 5) | value;
    bits += 5;
    if (bits >= 8) {
      bits -= 8;
      payload[offset++] = (buffer >> bits) & 0xff;
      buffer &= (1 << bits) - 1;
    }
  }
  if (buffer != 0) throw const InvalidRecoveryKeyError('checksum');
  final key = Uint8List.fromList(payload.sublist(0, keyBytes));
  final expected = _checksum(key);
  if (expected[0] != payload[keyBytes] || expected[1] != payload[keyBytes + 1]) {
    throw const InvalidRecoveryKeyError('checksum');
  }
  return key;
}
