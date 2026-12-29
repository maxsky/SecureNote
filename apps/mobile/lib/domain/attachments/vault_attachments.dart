// 私密附件在 App 里（M11 阶段 6，docs/15-mobile-client.md 第 4.4、5.4 节，docs/11-attachments.md 第 6 节，D43）。
// 加密的格式和 Web 的 vault-attachments.ts 一样：每个附件自己的 DEK（由 Vault Key 包起来），文件名、类型、尺寸、时长加密在
// 元数据里（种类 6），内容按 1 MiB 分块加密，缩略图加密成种类 7 的信封。
//
// - 上传（[sealVaultUpload]）：选好的文件先挪进暂存目录（上锁、App 启动时清掉），取类型、尺寸、缩略图（字节在内存里）之后
//   在另一个 isolate 里加密进缓存（files/<id> 是密文），缩略图加密写进 files/<id>.thumb，再删掉明文。排进上传队列的只有密文。
// - 显示（回环服务）：缓存里有密文就按 WebView 要的范围读出所在的块、解密、截取（[DecryptingFileAttachment]，读法和缓存里
//   加密存放的普通附件共用 sn_store 的 sealed_files.dart）；没有时图片、文件、缩略图把密文下载进缓存，视频、音频按 Range 向
//   实例要对应的密文块、边下边解（[DecryptingRemoteAttachment]，不进缓存，和普通区的视频一样）。明文只在内存里，不写进任何文件。
// - 交给别的 App 打开（[HandOffs]）：解密到缓存目录 open/vault/ 下，上锁时删掉；刚交出去的等一会儿再删（「离开就上锁」
//   时对方可能还没来得及打开）。普通附件的在 open/files/ 下，手机锁上时删（M12 阶段 5）。App 启动时整个 open/ 都删掉
//   （main.dart）。
import 'dart:async';
import 'dart:io';
import 'dart:typed_data';

import 'package:clock/clock.dart';
import 'package:dio/dio.dart' show Response, ResponseBody;
import 'package:path_provider/path_provider.dart';
import 'package:riverpod_annotation/riverpod_annotation.dart';
import 'package:sn_api/sn_api.dart';
import 'package:sn_crypto/sn_crypto.dart' as sc;
import 'package:sn_crypto/vault_items.dart';
import 'package:sn_store/sn_store.dart';

import '../../core/editor/loopback_server.dart';
import '../instances/instance_api.dart' show NoSessionException;
import '../vault/vault_session.dart';

part 'vault_attachments.g.dart';

/// 加密之前的暂存（缓存目录下的 vault-scratch/）：选择器给的明文先挪到这里，加密完就删。上锁、App 启动时整个清掉。
/// 部件测试里换掉
@Riverpod(keepAlive: true)
Future<Directory> vaultScratchDir(Ref ref) async => Directory('${(await getTemporaryDirectory()).path}/vault-scratch');

/// 一个私密附件在解锁期间的钥匙和元数据
class VaultAttachmentKey {
  const VaultAttachmentKey({
    required this.id,
    required this.meta,
    required this.dek,
    required this.noncePrefix,
    required this.aad,
  });

  final String id;
  final AttachmentMeta meta;

  /// 附件的 DEK：在 [VaultCipher] 的缓存里，上锁时由它清零，这里不清
  final Uint8List dek;
  final Uint8List noncePrefix;
  final sc.ChunkAad aad;

  ChunkKey get chunkKey => ChunkKey(dek, noncePrefix, aad);
}

/// 解开私密附件的 DEK 和元数据。密文被换过、不属于这个位置时抛 [sc.DecryptError]；上了锁时抛 [StateError]
VaultAttachmentKey openVaultAttachment(
  VaultHandle handle, {
  required String id,
  required String wrappedDek,
  required String metaEnc,
  required String noncePrefix,
}) {
  final dek = handle.cipher.dekOf(id, wrappedDek);
  final meta = handle.keyring.openAttachmentMeta(dek, id, metaEnc);
  final Uint8List prefix;
  try {
    prefix = sc.fromBase64Url(noncePrefix);
  } on FormatException catch (error) {
    throw sc.DecryptError(error);
  }
  if (prefix.length != sc.noncePrefixBytes) throw const sc.DecryptError();
  return VaultAttachmentKey(
    id: id,
    meta: meta,
    dek: dek,
    noncePrefix: prefix,
    aad: sc.ChunkAad(instanceId: handle.keyring.instanceId, attachmentId: id),
  );
}

/// 缓存里的私密附件（密文文件）：WebView 要哪一段，就读出那一段所在的块、解密、截取。[alive] 为假（上了锁）就停
class DecryptingFileAttachment implements AttachmentSource {
  DecryptingFileAttachment(this.crypto, this.key, this.file, {required this.alive})
    : size = sc.plainSize(file.lengthSync());

  final sc.SnCrypto crypto;
  final VaultAttachmentKey key;
  final File file;
  final bool Function() alive;

  @override
  final int size;

  @override
  String get mime => key.meta.mime;

  @override
  Stream<Uint8List> read(int start, int end) => readSealedRange(crypto, key.chunkKey, file, start, end, alive: alive);
}

/// 在实例上的私密视频、音频，边下边播：WebView 要明文的哪一段，就向实例要那一段所在的密文块（Range），收齐一块解一块。
/// 服务端说私密笔记本上了锁时调用 [onVaultLocked]
class DecryptingRemoteAttachment implements AttachmentSource {
  DecryptingRemoteAttachment(
    this._open,
    this.crypto,
    this.key, {
    required this.cipherSize,
    required this.alive,
    this.onVaultLocked,
  }) : size = sc.plainSize(cipherSize);

  final Future<ApiClient?> Function() _open;
  final sc.SnCrypto crypto;
  final VaultAttachmentKey key;
  final int cipherSize;
  final bool Function() alive;
  final void Function()? onVaultLocked;

  @override
  final int size;

  @override
  String get mime => key.meta.mime;

  @override
  Stream<Uint8List> read(int start, int end) async* {
    if (start >= end) return;
    final count = sc.chunkCount(size);
    final first = start ~/ sc.chunkPlainBytes;
    final last = (end - 1) ~/ sc.chunkPlainBytes;
    final from = first * sc.chunkCipherBytes;
    final lastChunk = chunkAt(last, cipherSize, count);
    final to = lastChunk.offset + lastChunk.length;
    final client = await _open();
    if (client == null) throw const NoSessionException();
    try {
      final Response<ResponseBody> response;
      try {
        response = await client.openFile(key.id, range: 'bytes=$from-${to - 1}');
      } on ApiException catch (error) {
        if (error.status == 423 && error.code == 'vault_locked') onVaultLocked?.call();
        rethrow;
      }
      // 没按 Range 给（200，整个文件）：跳过前面的
      var skip = response.statusCode == 206 ? 0 : from;
      final pending = BytesBuilder(copy: false);
      var index = first;
      var position = start;
      var chunk = chunkAt(index, cipherSize, count);
      await for (final data in response.data!.stream) {
        var bytes = data;
        if (skip > 0) {
          if (bytes.length <= skip) {
            skip -= bytes.length;
            continue;
          }
          bytes = Uint8List.sublistView(bytes, skip);
          skip = 0;
        }
        pending.add(bytes);
        while (index <= last && pending.length >= chunk.length) {
          if (!alive()) throw StateError('The vault is locked');
          final all = pending.takeBytes();
          final piece = decryptSlice(
            crypto,
            key.chunkKey,
            index,
            chunk.isLast,
            Uint8List.sublistView(all, 0, chunk.length),
            position,
            end,
          );
          if (all.length > chunk.length) pending.add(Uint8List.sublistView(all, chunk.length));
          yield piece;
          position += piece.length;
          index++;
          if (index <= last) chunk = chunkAt(index, cipherSize, count);
        }
        if (index > last) break;
      }
      if (index <= last) throw ApiException(ApiFailureKind.network, message: 'the response ended early');
    } finally {
      // 播放器拖动进度条时会放弃旧的请求：流被取消，这里关掉连接
      client.close();
    }
  }
}

/// 加密好、要排进上传队列的私密附件
class SealedVaultUpload {
  const SealedVaultUpload({
    required this.cipherSize,
    required this.thumbSize,
    required this.metaEnc,
    required this.wrappedDek,
    required this.noncePrefix,
  });

  /// 密文的字节数（服务端只知道这个）
  final int cipherSize;

  /// 加密后的缩略图的字节数，0 表示没有
  final int thumbSize;
  final String metaEnc;
  final String wrappedDek;
  final String noncePrefix;
}

/// 把暂存里的明文 [plain] 加密进 [body]（按 1 MiB 分块，在另一个 isolate 里），缩略图 [thumb]（明文的 JPEG，在内存里，
/// 用完清零）加密成种类 7 的信封写进 [thumbTarget]，元数据 [meta] 加密成种类 6。DEK 新生成，记在 [VaultCipher] 里
/// （上锁时清零）。不删 [plain]，由调用方删
Future<SealedVaultUpload> sealVaultUpload({
  required sc.SnCrypto crypto,
  required VaultHandle handle,
  required String id,
  required File plain,
  required Uint8List? thumb,
  required File body,
  required File thumbTarget,
  required AttachmentMeta meta,
}) async {
  final made = handle.cipher.newDek(id);
  final prefix = crypto.generateNoncePrefix();
  final cipherSize = await crypto.encryptFile(
    made.dek,
    prefix,
    sc.ChunkAad(instanceId: handle.keyring.instanceId, attachmentId: id),
    plain.path,
    body.path,
  );
  var thumbSize = 0;
  if (thumb != null) {
    final image = thumb;
    try {
      final envelope = handle.keyring.sealThumbnail(made.dek, id, image);
      await thumbTarget.writeAsBytes(envelope, flush: true);
      thumbSize = envelope.length;
    } finally {
      image.fillRange(0, image.length, 0);
    }
  }
  return SealedVaultUpload(
    cipherSize: cipherSize,
    thumbSize: thumbSize,
    metaEnc: handle.keyring.sealAttachmentMeta(made.dek, id, meta),
    wrappedDek: made.wrapped,
    noncePrefix: sc.toBase64Url(prefix),
  );
}

/// 删掉一个文件、目录，没有也不算错
Future<void> deleteQuietly(FileSystemEntity entity) async {
  try {
    if (await entity.exists()) await entity.delete(recursive: true);
  } on FileSystemException {
    // 已经没了、正被删
  }
}

/// 同上，同步地删（上锁时的清理：都是几个小文件，不让上锁的顺序等着文件系统的回调）
void deleteQuietlySync(FileSystemEntity entity) {
  try {
    if (entity.existsSync()) entity.deleteSync(recursive: true);
  } on FileSystemException {
    // 已经没了、正被删
  }
}

/// 交给别的 App 打开的附件（明文副本）：每次一个新目录 <根>/<随机>/<原来的文件名>。私密的根是 open/vault/，上锁时删掉；
/// 普通的根是 open/files/，手机锁上时删掉（[clear]）。刚交出去的（[grace] 之内）等到满了再删：离开 App 就上锁时，对方可能
/// 还没来得及打开。已经打开了的不受影响（对方拿着打开的文件，删掉的只是目录里的名字）。
///
/// Android 14 起退到后台的 App 会被冻住（实测 Android 17 上回到桌面约 1 分钟后），息屏的通知和这里的计时器都要等解冻才走，
/// 所以另外交给原生那一侧的闹钟兜底（HandOffCleanup.kt，2026-12-06 定的）：交出普通附件的副本时调 [onPrepared]
/// （闹钟唤醒 App 看手机锁没锁），私密附件的副本还在宽限期里时调 [onDeferred]（到时间由它删）
class HandOffs {
  HandOffs(this._root, {this.onPrepared, this.onDeferred});

  static const grace = Duration(seconds: 15);

  final Future<Directory> Function() _root;
  final Future<void> Function()? onPrepared;
  final Future<void> Function(List<String> paths, Duration after)? onDeferred;
  final _handedAt = <String, DateTime>{};
  final _timers = <Timer>{};

  /// 准备一个副本的位置：新目录下，用 [name] 作文件名
  Future<File> prepare(String name) async {
    final dir = Directory('${(await _root()).path}/${newMutationId()}');
    await dir.create(recursive: true);
    _handedAt[dir.path] = clock.now();
    await _quietly(onPrepared?.call());
    return File('${dir.path}/$name');
  }

  /// 原生那一侧没有（部件测试、以后的 iOS）不妨碍交出去
  static Future<void> _quietly(Future<void>? call) async {
    try {
      await call;
    } catch (_) {}
  }

  /// 上锁、手机锁上时：删掉交出去的副本；刚交出去的等满 [grace] 再删
  Future<void> clear() async {
    final root = await _root();
    if (!root.existsSync()) return;
    final now = clock.now();
    for (final entry in root.listSync()) {
      final at = _handedAt[entry.path];
      final age = at == null ? null : now.difference(at);
      if (age != null && age < grace) {
        late final Timer timer;
        timer = Timer(grace - age, () {
          _timers.remove(timer);
          _handedAt.remove(entry.path);
          deleteQuietlySync(entry);
        });
        _timers.add(timer);
        await _quietly(onDeferred?.call([entry.path], grace - age));
        continue;
      }
      _handedAt.remove(entry.path);
      deleteQuietlySync(entry);
    }
  }

  void dispose() {
    for (final timer in _timers) {
      timer.cancel();
    }
    _timers.clear();
  }
}
