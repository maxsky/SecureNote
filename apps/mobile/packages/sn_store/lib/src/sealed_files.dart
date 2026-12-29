// 按块加密存放的文件（docs/06-crypto-spec.md 第 5.3 节的分块格式：1 MiB 一块，XChaCha20-Poly1305，nonce 是前缀加块号）。
// 私密附件的密文（M11 阶段 6）和附件缓存里的普通附件（M12 阶段 5，D44）都是这种格式，读写共用这里：
// - [readSealedRange]：明文的哪一段，就读出所在的块、解密、截取。回环服务给 WebView、上传时按分片读都走这里；
// - [ChunkSealer]：边收边加密（下载进缓存时，`.part` 里就是密文），不用事先知道总长。
import 'dart:io';
import 'dart:math';
import 'dart:typed_data';

import 'package:sn_crypto/sn_crypto.dart' as sc;

/// 一个分块加密的文件的钥匙
class ChunkKey {
  const ChunkKey(this.dek, this.noncePrefix, this.aad);

  final Uint8List dek;
  final Uint8List noncePrefix;
  final sc.ChunkAad aad;
}

/// 分块密文里第 [index] 块从哪里开始、多长
({int offset, int length, bool isLast}) chunkAt(int index, int cipherSize, int count) {
  final isLast = index == count - 1;
  final offset = index * sc.chunkCipherBytes;
  return (offset: offset, length: isLast ? cipherSize - offset : sc.chunkCipherBytes, isLast: isLast);
}

/// 解开第 [index] 块，截出明文的 [position, end) 落在这一块里的部分（复制一份，块本身清零）
Uint8List decryptSlice(
  sc.SnCrypto crypto,
  ChunkKey key,
  int index,
  bool isLast,
  Uint8List sealed,
  int position,
  int end,
) {
  final plain = crypto.decryptChunk(key.dek, key.noncePrefix, key.aad, index, isLast, sealed);
  try {
    final chunkStart = index * sc.chunkPlainBytes;
    final from = position - chunkStart;
    final to = min(end - chunkStart, plain.length);
    if (from < 0 || from >= to) throw const sc.DecryptError();
    return Uint8List.fromList(Uint8List.sublistView(plain, from, to));
  } finally {
    plain.fillRange(0, plain.length, 0);
  }
}

/// 分块密文 [file] 的明文的 [start, end)，一块一块地产出。密文被改过、长度不合规则时抛 [sc.DecryptError]；
/// [alive] 返回假时（私密笔记本上了锁）抛 [StateError]
Stream<Uint8List> readSealedRange(
  sc.SnCrypto crypto,
  ChunkKey key,
  File file,
  int start,
  int end, {
  bool Function()? alive,
}) async* {
  if (start >= end) return;
  final raf = await file.open();
  try {
    final cipherSize = await raf.length();
    final int plain;
    try {
      plain = sc.plainSize(cipherSize);
    } on RangeError catch (error) {
      throw sc.DecryptError(error);
    }
    if (start < 0 || end > plain) throw RangeError.range(end, start, plain, 'end');
    final count = sc.chunkCount(plain);
    var index = start ~/ sc.chunkPlainBytes;
    var position = start;
    while (position < end) {
      if (alive != null && !alive()) throw StateError('The vault is locked');
      final chunk = chunkAt(index, cipherSize, count);
      await raf.setPosition(chunk.offset);
      final sealed = await raf.read(chunk.length);
      if (sealed.length != chunk.length) throw const sc.DecryptError();
      final piece = decryptSlice(crypto, key, index, chunk.isLast, sealed, position, end);
      yield piece;
      position += piece.length;
      index++;
    }
  } finally {
    await raf.close();
  }
}

/// 边收边加密：攒到多于一块（1 MiB）就封上前面的一块交给 [_out]，[close] 时把剩下的封成最后一块（空文件也有一块）。
/// 封完的明文清零
class ChunkSealer {
  ChunkSealer(this._crypto, this._key, this._out);

  final sc.SnCrypto _crypto;
  final ChunkKey _key;
  final void Function(Uint8List sealed) _out;
  final _pending = BytesBuilder();
  var _index = 0;
  var _closed = false;

  /// 封好的密文一共多少字节
  int written = 0;

  void add(List<int> data) {
    if (_closed) throw StateError('The sealer is closed');
    _pending.add(data);
    // 多于一块才封：正好一块时还不知道它是不是最后一块
    while (_pending.length > sc.chunkPlainBytes) {
      final all = _pending.takeBytes();
      _pending.add(Uint8List.sublistView(all, sc.chunkPlainBytes));
      _seal(Uint8List.sublistView(all, 0, sc.chunkPlainBytes), isLast: false);
      all.fillRange(0, all.length, 0);
    }
  }

  void close() {
    if (_closed) return;
    _closed = true;
    final rest = _pending.takeBytes();
    _seal(rest, isLast: true);
    rest.fillRange(0, rest.length, 0);
  }

  void _seal(Uint8List plain, {required bool isLast}) {
    final sealed = _crypto.encryptChunk(_key.dek, _key.noncePrefix, _key.aad, _index, isLast, plain);
    _index++;
    written += sealed.length;
    _out(sealed);
  }
}
