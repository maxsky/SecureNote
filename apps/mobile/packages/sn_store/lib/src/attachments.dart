// 附件在本机（docs/11-attachments.md 第 2 节，docs/15-mobile-client.md 第 4.4 节，D37）：
// - [AttachmentFiles]：实例目录 files/ 下的文件，登记在 attachment_cache 表里，按最近使用淘汰。本机还没传完的
//   是 pinned，不淘汰。普通附件加密存放（M12 阶段 5，D44）：每个文件一把随机的钥匙，记在本地库里，分块的格式和私密
//   附件一样（sealed_files.dart）；下载时边下边加密，`.part` 里也是密文。私密附件的文件本来就是密文，原样存放；
// - [AttachmentUploader]：本机的上传队列（uploads 表）。选好文件就插入笔记、排进队列，这里一次传一个：
//   初始化（幂等）→ 小文件整个传、大文件按服务端给的分片只补缺的 → 缩略图 → 完成。连不上服务器就停下，下次
//   （回到前台、同步之后、后台的周期任务）接着传，进度以服务端记的为准。被服务端拒绝的删掉本机的副本、记一条通知，
//   笔记里的这个附件显示为「附件不可用」。普通附件边解密边传。
//
// 私密附件（M11 阶段 6）：排队之前已经加密好（files/ 下是密文），传法一样，只是初始化时交的是密文的那一套
// （和 Web 的 upload.ts 一样：kind 填 file，名称、类型、尺寸都不给，在 meta_enc 里）。服务端要求处于解锁态，
// 所以只在 App 解锁着的时候传（[AttachmentUploader.run] 的 vault），后台的周期任务不传；服务端说上了锁（423）
// 时这一轮不再传私密的，告诉调用方（[UploadReport.vaultLocked]）。缓存里私密附件的文件也是密文，和普通附件共用上限。
import 'dart:async';
import 'dart:io';
import 'dart:typed_data';

import 'package:drift/drift.dart';
import 'package:sn_api/sn_api.dart';
import 'package:sn_crypto/sn_crypto.dart' as sc;

import 'database.dart';
import 'ops.dart';
import 'records.dart' show MutationKind;
import 'sealed_files.dart';
import 'sync_engine.dart' show attachmentCompanionOf;

/// 附件 id 都是小写的 UUID。不像的一律不认，免得拼出别的路径
final attachmentIdPattern = RegExp(r'^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$');

/// 不超过这个大小的文件算哈希（和 Web 一样，docs/11-attachments.md 第 2 节）
const hashMaxBytes = 16 * 1024 * 1024;

const _normal = 'normal';
const _vault = 'vault';

/// 缓存里的一个文件。普通附件用自己的钥匙加密存放（[key] 不为 null），读的时候现解；私密附件的密文原样存放，
/// 读出来的就是密文（由私密笔记本那边解）
class CachedFile {
  CachedFile(this.file, this.key, this._crypto);

  final File file;
  final ChunkKey? key;
  final sc.SnCrypto? _crypto;

  bool get sealed => key != null;

  /// 内容的字节数（加密存放的是明文的）。长度不合分块的规则时抛 [RangeError]
  int get size {
    final length = file.lengthSync();
    return key == null ? length : sc.plainSize(length);
  }

  /// 内容的 [start, end)，一段一段地产出。加密存放的读出所在的块现解（密文被改过时抛 [sc.DecryptError]）
  Stream<Uint8List> read(int start, int end) async* {
    final key = this.key;
    if (key != null) {
      yield* readSealedRange(_crypto!, key, file, start, end);
      return;
    }
    final raf = await file.open();
    try {
      await raf.setPosition(start);
      var left = end - start;
      while (left > 0) {
        final bytes = await raf.read(left < 256 * 1024 ? left : 256 * 1024);
        if (bytes.isEmpty) break;
        left -= bytes.length;
        yield bytes;
      }
    } finally {
      await raf.close();
    }
  }

  /// 整个内容读进内存（缩略图这类小文件）
  Future<Uint8List> readAll() async {
    final builder = BytesBuilder(copy: false);
    await for (final piece in read(0, size)) {
      builder.add(piece);
    }
    return builder.takeBytes();
  }

  /// 把内容写到 [target]（交给别的 App 打开、转存到另一边）：加密存放的在另一个 isolate 里解密。
  /// 失败时不留下写了一半的 [target]
  Future<void> copyTo(File target) async {
    final key = this.key;
    if (key == null) {
      await file.copy(target.path);
      return;
    }
    await _crypto!.decryptFile(key.dek, key.noncePrefix, key.aad, file.path, target.path);
  }
}

class AttachmentFiles {
  AttachmentFiles(this.db, Directory instanceDir, {this.crypto, int Function()? clock, int Function()? limit})
    : dir = Directory('${instanceDir.path}/files'),
      _clock = clock ?? (() => DateTime.now().millisecondsSinceEpoch),
      _limit = limit ?? (() => defaultLimit);

  /// 缓存的默认上限：1 GB（docs/15-mobile-client.md 第 4.4 节）
  static const defaultLimit = 1024 * 1024 * 1024;

  final StoreDatabase db;
  final Directory dir;

  /// 读写普通附件（加密存放）时要用。只删文件的地方（私密笔记本重建时清缓存）可以不给
  final sc.SnCrypto? crypto;
  final int Function() _clock;
  final int Function() _limit;

  /// 正在下载的：同一个文件同时只下载一次
  final _fetching = <String, Future<CachedFile>>{};

  static String _variant(bool thumb) => thumb ? 'thumb' : 'body';

  sc.SnCrypto get _crypto => crypto ?? (throw StateError('AttachmentFiles needs SnCrypto for normal attachments'));

  /// 缓存文件分块用的附加认证数据：和私密附件同一种格式，实例 id 那一格写 local（钥匙只在本机，每个文件一把）
  static sc.ChunkAad _aad(String id, bool thumb) =>
      sc.ChunkAad(instanceId: 'local', attachmentId: thumb ? '$id.thumb' : id);

  /// 附件 [id] 在本机的文件（不管在不在）
  File fileOf(String id, {bool thumb = false}) {
    if (!attachmentIdPattern.hasMatch(id)) throw ArgumentError.value(id, 'id', 'not an attachment id');
    return File('${dir.path}/$id${thumb ? '.thumb' : ''}');
  }

  SimpleSelectStatement<$AttachmentCacheTable, CachedFileRow> _row(String id, String variant) =>
      db.select(db.attachmentCache)..where((t) => t.id.equals(id) & t.variant.equals(variant));

  CachedFile _open(CachedFileRow row) {
    final thumb = row.variant == 'thumb';
    final key = row.fileKey;
    final prefix = row.noncePrefix;
    return CachedFile(
      fileOf(row.id, thumb: thumb),
      key == null || prefix == null ? null : ChunkKey(key, prefix, _aad(row.id, thumb)),
      crypto,
    );
  }

  /// 本机有这个文件就返回它（不算用过：上传时读）；没有时返回 null
  Future<CachedFile?> entry(String id, {bool thumb = false}) async {
    if (!attachmentIdPattern.hasMatch(id)) return null;
    final row = await _row(id, _variant(thumb)).getSingleOrNull();
    if (row == null) return null;
    final cached = _open(row);
    return await cached.file.exists() ? cached : null;
  }

  /// 本机有这个文件就返回它，并记下刚用过；没有时返回 null
  Future<CachedFile?> cached(String id, {bool thumb = false}) async {
    if (!attachmentIdPattern.hasMatch(id)) return null;
    final variant = _variant(thumb);
    final row = await _row(id, variant).getSingleOrNull();
    if (row == null) return null;
    final cached = _open(row);
    if (!await cached.file.exists()) {
      await (db.delete(db.attachmentCache)..where((t) => t.id.equals(id) & t.variant.equals(variant))).go();
      return null;
    }
    await (db.update(db.attachmentCache)..where((t) => t.id.equals(id) & t.variant.equals(variant))).write(
      AttachmentCacheCompanion(lastUsedAt: Value(_clock())),
    );
    return cached;
  }

  /// 本机有没有这个文件（不算用过，预先下载时用）
  Future<bool> has(String id, {bool thumb = false}) async =>
      attachmentIdPattern.hasMatch(id) && await _row(id, _variant(thumb)).getSingleOrNull() != null;

  Future<void> _register(
    String id, {
    required bool thumb,
    required int size,
    required bool pinned,
    required String scope,
    ChunkKey? key,
  }) => db
      .into(db.attachmentCache)
      .insertOnConflictUpdate(
        AttachmentCacheCompanion.insert(
          id: id,
          variant: _variant(thumb),
          size: size,
          lastUsedAt: _clock(),
          pinned: Value(pinned),
          scope: Value(scope),
          fileKey: Value(key?.dek),
          noncePrefix: Value(key?.noncePrefix),
        ),
      );

  ChunkKey _newKey(String id, bool thumb) =>
      ChunkKey(_crypto.generateKey(), _crypto.generateNoncePrefix(), _aad(id, thumb));

  /// 普通附件：把明文的 [source] 加密进缓存（新的钥匙，在另一个 isolate 里一块一块地加密），登记好。
  /// [pinned]：本机还没传完的，不淘汰。不删 [source]
  Future<void> sealFile(String id, File source, {bool thumb = false, bool pinned = false}) async {
    final target = fileOf(id, thumb: thumb);
    await dir.create(recursive: true);
    final key = _newKey(id, thumb);
    final size = await _crypto.encryptFile(key.dek, key.noncePrefix, key.aad, source.path, target.path);
    await _register(id, thumb: thumb, size: size, pinned: pinned, scope: _normal, key: key);
  }

  /// 同上，内容在内存里（缩略图）
  Future<void> sealBytes(String id, Uint8List data, {bool thumb = false, bool pinned = false}) async {
    final target = fileOf(id, thumb: thumb);
    await dir.create(recursive: true);
    final key = _newKey(id, thumb);
    final sealed = _crypto.encryptBytes(key.dek, key.noncePrefix, key.aad, data);
    await target.writeAsBytes(sealed, flush: true);
    await _register(id, thumb: thumb, size: sealed.length, pinned: pinned, scope: _normal, key: key);
  }

  /// 私密附件：密文已经放在 `fileOf(id)`（缩略图在 `fileOf(id, thumb: true)`），原样登记
  Future<void> registerVault(String id, {bool thumb = false, required int size, bool pinned = false}) =>
      _register(id, thumb: thumb, size: size, pinned: pinned, scope: _vault);

  /// 还没传完：不淘汰（文件已经登记过）
  Future<void> pin(String id) => (db.update(
    db.attachmentCache,
  )..where((t) => t.id.equals(id))).write(const AttachmentCacheCompanion(pinned: Value(true)));

  /// 传完了：以后可以按最近使用淘汰
  Future<void> unpin(String id) => (db.update(
    db.attachmentCache,
  )..where((t) => t.id.equals(id))).write(const AttachmentCacheCompanion(pinned: Value(false)));

  /// 删掉一个附件在本机的文件（文件本身和缩略图）
  Future<void> remove(String id) async {
    await (db.delete(db.attachmentCache)..where((t) => t.id.equals(id))).go();
    for (final thumb in [false, true]) {
      final file = fileOf(id, thumb: thumb);
      if (await file.exists()) await file.delete();
    }
  }

  /// 删掉几个附件在本机的文件（私密笔记本在别处重建时，清掉的私密附件）
  Future<void> removeAll(Iterable<String> ids) async {
    for (final id in ids) {
      if (attachmentIdPattern.hasMatch(id)) await remove(id);
    }
  }

  /// 占用的字节数。[pinned] 为假时是可以淘汰的（设置里显示的「已用」），为真时是本机还没传完的
  Future<int> usage({bool pinned = false}) async {
    final sum = db.attachmentCache.size.sum();
    final row =
        await (db.selectOnly(db.attachmentCache)
              ..addColumns([sum])
              ..where(db.attachmentCache.pinned.equals(pinned)))
            .getSingle();
    return row.read(sum) ?? 0;
  }

  /// 可以淘汰的文件超过上限时，从最久没用的删起，直到不超过。[keep] 是刚取到、马上要用的，不删
  Future<void> trim({String? keep}) => _evict(_limit(), keep: keep);

  /// 清空缓存：可以淘汰的全删，本机还没传完的留着
  Future<void> clear() => _evict(0);

  Future<void> _evict(int limit, {String? keep}) async {
    var total = await usage();
    if (total <= limit) return;
    final rows =
        await (db.select(db.attachmentCache)
              ..where((t) => t.pinned.equals(false))
              ..orderBy([(t) => OrderingTerm.asc(t.lastUsedAt)]))
            .get();
    for (final row in rows) {
      if (total <= limit) break;
      if (row.id == keep) continue;
      await (db.delete(db.attachmentCache)..where((t) => t.id.equals(row.id) & t.variant.equals(row.variant))).go();
      final file = fileOf(row.id, thumb: row.variant == 'thumb');
      if (await file.exists()) await file.delete();
      total -= row.size;
    }
  }

  /// 取一个附件的文件：本机有就直接用，没有就下载，下载完按上限淘汰别的。[vault]：私密附件，下载的是密文，原样存放；
  /// 普通附件边下边加密。请求失败时抛 [ApiException]
  Future<CachedFile> fetch(
    ApiClient api,
    String id, {
    bool thumb = false,
    bool vault = false,
    void Function(int received, int? total)? onProgress,
  }) async {
    final hit = await cached(id, thumb: thumb);
    if (hit != null) return hit;
    final key = '$id/${_variant(thumb)}';
    return _fetching[key] ??= _download(api, id, thumb, vault, onProgress).whenComplete(() {
      // 不能写成 `=> _fetching.remove(key)`：返回的是这个 Future 自己，whenComplete 会等它自己，永远完不了
      _fetching.remove(key);
    });
  }

  Future<CachedFile> _download(
    ApiClient api,
    String id,
    bool thumb,
    bool vault,
    void Function(int received, int? total)? onProgress,
  ) async {
    final file = fileOf(id, thumb: thumb);
    await dir.create(recursive: true);
    if (vault) {
      await api.downloadFile(id, file, thumb: thumb, onProgress: onProgress);
      await registerVault(id, thumb: thumb, size: await file.length());
    } else {
      final key = _newKey(id, thumb);
      final response = await api.openFile(id, thumb: thumb);
      final total = int.tryParse(response.headers.value('content-length') ?? '');
      // 先写到旁边的 .part（密文），写完再改名：中途断了不会留下半个文件
      final partial = File('${file.path}.part');
      final sink = partial.openWrite();
      final sealer = ChunkSealer(_crypto, key, sink.add);
      var received = 0;
      try {
        await for (final data in response.data!.stream) {
          sealer.add(data);
          received += data.length;
          onProgress?.call(received, total);
        }
        sealer.close();
        await sink.close();
      } catch (_) {
        await sink.close().catchError((_) {});
        await partial.delete().catchError((_) => partial);
        rethrow;
      }
      await partial.rename(file.path);
      await _register(id, thumb: thumb, size: sealer.written, pinned: false, scope: _normal, key: key);
    }
    await trim(keep: id);
    return (await entry(id, thumb: thumb)) ?? (throw StateError('the downloaded file is gone'));
  }

  // ---------------------------------------------------------------- 升级到第 8 版之前的明文缓存

  SimpleSelectStatement<$AttachmentCacheTable, CachedFileRow> _legacy({required bool pinned}) =>
      db.select(db.attachmentCache)
        ..where((t) => t.scope.equals(_normal) & t.fileKey.isNull() & t.pinned.equals(pinned));

  /// 升级前缓存的普通附件（明文）：删掉，用到时重新下载
  Future<void> dropLegacy() async {
    for (final row in await _legacy(pinned: false).get()) {
      await (db.delete(db.attachmentCache)..where((t) => t.id.equals(row.id) & t.variant.equals(row.variant))).go();
      final file = fileOf(row.id, thumb: row.variant == 'thumb');
      if (await file.exists()) await file.delete();
    }
  }

  /// 升级前排着等上传的普通附件（明文）：就地加密。上传的租约由调用方拿着（[AttachmentUploader.run]），
  /// 不会有人正读着它往服务端传。先写到旁边的 `.sealing`，记下钥匙，再改名换掉明文；中途被结束的，下次接着做
  Future<void> sealLegacy() async {
    if (await dir.exists()) {
      await for (final entity in dir.list()) {
        final name = entity.uri.pathSegments.last;
        if (entity is! File || !name.endsWith('.sealing')) continue;
        final base = name.substring(0, name.length - '.sealing'.length);
        final thumb = base.endsWith('.thumb');
        final id = thumb ? base.substring(0, base.length - '.thumb'.length) : base;
        final row = attachmentIdPattern.hasMatch(id) ? await _row(id, _variant(thumb)).getSingleOrNull() : null;
        if (row?.fileKey != null) {
          // 钥匙记下了、还没换上：换上
          await entity.rename(fileOf(id, thumb: thumb).path);
        } else {
          await entity.delete();
        }
      }
    }
    for (final row in await _legacy(pinned: true).get()) {
      final thumb = row.variant == 'thumb';
      final file = fileOf(row.id, thumb: thumb);
      if (!await file.exists()) continue;
      final sealing = File('${file.path}.sealing');
      final key = _newKey(row.id, thumb);
      final size = await _crypto.encryptFile(key.dek, key.noncePrefix, key.aad, file.path, sealing.path);
      await (db.update(db.attachmentCache)..where((t) => t.id.equals(row.id) & t.variant.equals(row.variant))).write(
        AttachmentCacheCompanion(size: Value(size), fileKey: Value(key.dek), noncePrefix: Value(key.noncePrefix)),
      );
      await sealing.rename(file.path);
    }
  }
}

/// 一次上传的结果
enum UploadStatus {
  /// 队列里的都处理完了（传完了，或者被拒绝了）
  ok,

  /// 连不上服务器：没传完的留着，下次接着传
  offline,

  /// 另一边（前台或后台）正在传
  busy,

  /// 会话失效，要重新登录
  needsLogin,

  /// 服务端暂时不收（写保护、额度用完、出错）：留着下次再试
  failed,
}

class UploadReport {
  const UploadReport(this.status, {this.uploaded = 0, this.rejected = 0, this.error, this.vaultLocked = false});

  final UploadStatus status;
  final int uploaded;
  final int rejected;
  final Object? error;

  /// 传私密附件时服务端说私密笔记本上了锁（423 vault_locked）：私密的留着，App 去续上解锁态或者上锁
  final bool vaultLocked;
}

/// 一个文件传到哪了
class UploadProgress {
  const UploadProgress(this.id, this.sent, this.total);

  final String id;
  final int sent;
  final int total;
}

/// 服务端明确不收这个文件：不再重试
/// 服务端不收这个附件（[AttachmentUploader.uploadDirect]）：太大、空间满了、这类附件没开……
class AttachmentRejected implements Exception {
  const AttachmentRejected(this.code);

  final String code;

  @override
  String toString() => 'AttachmentRejected($code)';
}

class _Rejected implements Exception {
  const _Rejected(this.code);
  final String code;
}

const _vaultScope = 'vault';

class AttachmentUploader {
  AttachmentUploader({
    required this.db,
    required this.files,
    required this.owner,
    int Function()? clock,
    this.onUploaded,
  }) : _clock = clock ?? (() => DateTime.now().millisecondsSinceEpoch);

  /// 上传用的租约（sync_lease 里 id = 2 的那一行）：前台和后台同一时刻只有一个在传
  static const leaseId = 2;
  static const leaseTtl = Duration(minutes: 2);

  final StoreDatabase db;
  final AttachmentFiles files;

  /// 租约的持有者
  final String owner;
  final int Function() _clock;

  /// 一个文件传完了，引用它的笔记重新排了一次推送：App 据此安排一次同步
  final void Function()? onUploaded;

  /// 排进上传队列。普通附件的文件已经加密进缓存（[AttachmentFiles.sealFile]，缩略图 [AttachmentFiles.sealBytes]），
  /// [size]、[thumbSize] 是明文的字节数。私密附件（[scope] 是 vault）：密文放在 `files.fileOf(id)`，缩略图在
  /// `files.fileOf(id, thumb: true)`，[size]、[thumbSize] 是密文的字节数，名称、类型这些照传给服务端的填（空的名称、
  /// application/octet-stream、file），另外给 [metaEnc]、[wrappedDek]、[noncePrefix]
  Future<void> enqueue({
    required String id,
    String? noteId,
    required String name,
    required String mime,
    required String kind,
    required int size,
    String? sha256,
    int? width,
    int? height,
    int? durationMs,
    int thumbSize = 0,
    String scope = 'normal',
    String? metaEnc,
    String? wrappedDek,
    String? noncePrefix,
  }) {
    if (scope == _vaultScope && (metaEnc == null || wrappedDek == null || noncePrefix == null)) {
      throw ArgumentError('a vault attachment needs meta_enc, wrapped_dek and nonce_prefix');
    }
    return db.transaction(() async {
      await db
          .into(db.uploads)
          .insert(
            UploadsCompanion.insert(
              id: id,
              scope: Value(scope),
              noteId: Value(noteId),
              name: name,
              mime: mime,
              kind: kind,
              size: size,
              sha256: Value(sha256),
              width: Value(width),
              height: Value(height),
              durationMs: Value(durationMs),
              thumbSize: Value(thumbSize),
              metaEnc: Value(metaEnc),
              wrappedDek: Value(wrappedDek),
              noncePrefix: Value(noncePrefix),
              createdAt: _clock(),
            ),
          );
      await _pinFiles(id, scope: scope, size: size, thumbSize: thumbSize);
    });
  }

  /// 传完之前不淘汰：私密附件的密文这时登记，普通附件加密进缓存时已经登记过
  Future<void> _pinFiles(String id, {required String scope, required int size, required int thumbSize}) async {
    if (scope == _vaultScope) {
      await files.registerVault(id, size: size, pinned: true);
      if (thumbSize > 0) await files.registerVault(id, thumb: true, size: thumbSize, pinned: true);
    } else {
      await files.pin(id);
    }
  }

  /// 把队列里的传完。一次一个文件；[shouldStop] 返回真时传完手上这个就停（后台任务的时间到了）。
  /// [vault]：私密附件也传（App 在前台、私密笔记本解锁着）；为假时只传普通附件
  Future<UploadReport> run(
    ApiClient api, {
    void Function(UploadProgress progress)? onProgress,
    bool Function()? shouldStop,
    bool vault = false,
  }) async {
    if (!await _acquireLease()) return const UploadReport(UploadStatus.busy);
    var uploaded = 0;
    var rejected = 0;
    Object? failure;
    var vaultLocked = false;
    final skipped = <String>{};
    try {
      // 升级前排着的明文：传之前先就地加密（拿着租约，没有别人在读）
      await files.sealLegacy();
      while (!(shouldStop?.call() ?? false)) {
        final includeVault = vault && !vaultLocked;
        final row =
            await (db.select(db.uploads)
                  ..where(
                    (t) =>
                        t.id.isNotIn(skipped) & (includeVault ? const Constant(true) : t.scope.isNotValue(_vaultScope)),
                  )
                  ..orderBy([(t) => OrderingTerm.asc(t.createdAt), (t) => OrderingTerm.asc(t.id)])
                  ..limit(1))
                .getSingleOrNull();
        if (row == null) break;
        try {
          await _upload(api, row, onProgress);
          uploaded++;
        } on _Rejected catch (rejection) {
          await _reject(row, rejection.code);
          rejected++;
        } on ApiException catch (error) {
          if (row.scope == _vaultScope && _isVaultLocked(error)) {
            // 私密的这一轮不传了，普通的照常
            vaultLocked = true;
            continue;
          }
          switch (error.kind) {
            case ApiFailureKind.network || ApiFailureKind.cancelled:
              return UploadReport(
                UploadStatus.offline,
                uploaded: uploaded,
                rejected: rejected,
                error: error,
                vaultLocked: vaultLocked,
              );
            case ApiFailureKind.unauthenticated:
              return UploadReport(
                UploadStatus.needsLogin,
                uploaded: uploaded,
                rejected: rejected,
                error: error,
                vaultLocked: vaultLocked,
              );
            default:
              await (db.update(db.uploads)..where((t) => t.id.equals(row.id))).write(
                UploadsCompanion(attempts: Value(row.attempts + 1), lastError: Value(error.code ?? error.kind.name)),
              );
              failure = error;
              // 写保护、额度用完：别的文件也传不了，这次到此为止；别的错误先跳过这一个
              if (error.status == 503 || error.status == 429) {
                return UploadReport(
                  UploadStatus.failed,
                  uploaded: uploaded,
                  rejected: rejected,
                  error: error,
                  vaultLocked: vaultLocked,
                );
              }
              skipped.add(row.id);
          }
        }
      }
      return UploadReport(
        failure == null ? UploadStatus.ok : UploadStatus.failed,
        uploaded: uploaded,
        rejected: rejected,
        error: failure,
        vaultLocked: vaultLocked,
      );
    } finally {
      await _releaseLease();
    }
  }

  static bool _isVaultLocked(ApiException error) => error.status == 423 && error.code == 'vault_locked';

  /// 不排队，马上把这一个传完（普通区和私密笔记本之间移动时，附件要先在另一边传好才能新建笔记，docs/09-sync-protocol.md
  /// 第 9 节）。文件和 [enqueue] 的一样已经放好（普通的加密进了缓存，私密的密文在 `files.fileOf(row.id)`）。
  /// 传完记进附件表（私密的记进 vault_attachments），和排队传的一样；服务端不收时抛出 [AttachmentRejected]，
  /// 连不上之类的错误照常抛出。没传成时本机的文件留着，由调用方删
  Future<void> uploadDirect(ApiClient api, UploadRow row, {void Function(UploadProgress progress)? onProgress}) async {
    if (row.scope == _vaultScope && (row.metaEnc == null || row.wrappedDek == null || row.noncePrefix == null)) {
      throw ArgumentError('a vault attachment needs meta_enc, wrapped_dek and nonce_prefix');
    }
    // 传的这一会儿不被淘汰
    await _pinFiles(row.id, scope: row.scope, size: row.size, thumbSize: row.thumbSize);
    try {
      await _upload(api, row, onProgress);
    } on _Rejected catch (rejection) {
      throw AttachmentRejected(rejection.code);
    }
  }

  /// 初始化时服务端明确拒绝的错误码（docs/11-attachments.md 第 2、5 节）
  static const _rejectedAtInit = {
    'too_large',
    'storage_full',
    'attachment_type_disabled',
    'attachments_disabled',
    'gone',
    'conflict',
    'not_found',
    'invalid_request',
  };

  Future<void> _upload(ApiClient api, UploadRow row, void Function(UploadProgress progress)? onProgress) async {
    final body = await files.entry(row.id);
    if (body == null || _sizeOf(body) != row.size) throw const _Rejected('missing');
    final vault = row.scope == _vaultScope;
    final UploadSession session;
    try {
      session = await api.call(
        (api) => api.attachments.initAttachmentUpload(
          body: AttachmentInit(
            id: row.id,
            scope: vault ? SyncScope.vault : SyncScope.normal,
            kind: AttachmentKind.fromJson(row.kind),
            size: row.size,
            thumbSize: row.thumbSize,
            name: row.name,
            mime: row.mime,
            width: row.width,
            height: row.height,
            durationMs: row.durationMs,
            sha256: row.sha256,
            metaEnc: row.metaEnc,
            wrappedDek: row.wrappedDek,
            noncePrefix: row.noncePrefix,
          ),
        ),
      );
    } on ApiException catch (error) {
      if (error.kind == ApiFailureKind.api && _rejectedAtInit.contains(error.code)) throw _Rejected(error.code!);
      rethrow;
    }
    if (session.attachment.status != AttachmentStatus.pending) return _done(row, session.attachment);

    await _send(api, row, body, session.upload, onProgress);
    if (row.thumbSize > 0) {
      final thumb = await files.entry(row.id, thumb: true);
      // 缩略图传不上去不妨碍附件本身：完成时服务端发现没有，就当作没有缩略图
      if (thumb != null && _sizeOf(thumb) == row.thumbSize) {
        try {
          await api.putStream(
            '/api/v1/attachments/${row.id}/thumb',
            thumb.read(0, row.thumbSize),
            length: row.thumbSize,
            // 私密附件的缩略图是密文（种类 7 的信封）
            contentType: vault ? 'application/octet-stream' : 'image/jpeg',
          );
        } on ApiException catch (error) {
          if (error.kind == ApiFailureKind.network || _isVaultLocked(error)) rethrow;
        }
      }
    }
    Attachment attachment;
    try {
      attachment = await api.completeUpload(row.id);
    } on ApiException catch (error) {
      // 服务端说还缺分片（记录分片的那次写入丢了）：按它说的补上，再完成一次
      if (!(error.code == 'conflict' && error.details['missing_parts'] is List)) rethrow;
      final again = await api.call((api) => api.attachments.getAttachmentUpload(id: row.id));
      await _send(api, row, body, again.upload, onProgress);
      attachment = await api.completeUpload(row.id);
    }
    await _done(row, attachment);
  }

  /// 文件内容的字节数；加密存放的长度不对（文件坏了）时为 -1
  static int _sizeOf(CachedFile file) {
    try {
      return file.size;
    } on RangeError {
      return -1;
    }
  }

  /// 传文件本身：小文件一次传完，大文件按服务端给的分片大小逐片传，已经传完的跳过。加密存放的按要传的那一段现解
  Future<void> _send(
    ApiClient api,
    UploadRow row,
    CachedFile file,
    UploadState state,
    void Function(UploadProgress progress)? onProgress,
  ) async {
    final path = '/api/v1/attachments/${row.id}';
    if (state.mode == UploadStateMode.single) {
      onProgress?.call(UploadProgress(row.id, 0, row.size));
      await _put(
        api,
        '$path/body',
        file,
        0,
        row.size,
        (sent) => onProgress?.call(UploadProgress(row.id, sent, row.size)),
      );
      return;
    }
    final partSize = state.partSize;
    final total = state.totalParts;
    int sizeOf(int n) => n < total ? partSize : row.size - partSize * (total - 1);
    var done = 0;
    for (final n in state.completedParts) {
      done += sizeOf(n);
    }
    onProgress?.call(UploadProgress(row.id, done, row.size));
    for (var n = 1; n <= total; n++) {
      if (state.completedParts.contains(n)) continue;
      final before = done;
      await _put(
        api,
        '$path/parts/$n',
        file,
        (n - 1) * partSize,
        sizeOf(n),
        (sent) => onProgress?.call(UploadProgress(row.id, before + sent, row.size)),
      );
      done += sizeOf(n);
      await _renewLease();
    }
  }

  Future<void> _put(
    ApiClient api,
    String path,
    CachedFile file,
    int start,
    int length,
    void Function(int sent) progress,
  ) async {
    try {
      await api.putStream(path, file.read(start, start + length), length: length, onProgress: progress);
    } on ApiException catch (error) {
      // 长度、校验和对不上：同样的内容再传也一样
      if (error.kind == ApiFailureKind.api && error.code == 'invalid_request') throw const _Rejected('invalid_request');
      rethrow;
    }
  }

  /// 传完了：记进附件表，以后可以淘汰；引用它的笔记再推一次正文。服务端在它传完之前收到的正文里，
  /// 这个 id 被忽略了（docs/11-attachments.md 第 4 节），要再声明一次引用。
  /// 私密附件记进 vault_attachments（服务端的回应里没有密文的字段，用本机排队时的那一份）；引用它的私密笔记排的推送
  /// 由同步引擎在推之前按新的版本号重新加密正文（sync_sides.dart 的 _contentWire），这里不用钥匙
  Future<void> _done(UploadRow row, Attachment attachment) async {
    final vault = row.scope == _vaultScope;
    await db.transaction(() async {
      if (vault) {
        await db
            .into(db.vaultAttachments)
            .insertOnConflictUpdate(
              VaultAttachmentsCompanion(
                id: Value(row.id),
                status: Value(attachment.status.toJson()),
                size: Value(attachment.size),
                metaEnc: Value(row.metaEnc!),
                wrappedDek: Value(row.wrappedDek!),
                noncePrefix: Value(row.noncePrefix!),
                sha256: const Value(null),
                hasThumb: Value(attachment.hasThumb),
                createdAt: Value(attachment.createdAt),
                changeSeq: Value(attachment.changeSeq),
              ),
            );
      } else {
        await db.into(db.attachments).insertOnConflictUpdate(attachmentCompanionOf(attachment));
      }
      await (db.delete(db.uploads)..where((t) => t.id.equals(row.id))).go();
      await files.unpin(row.id);
      final referencing = await db
          .customSelect(
            vault
                ? 'SELECT c.note_id AS id FROM vault_contents c JOIN vault_notes n ON n.id = c.note_id '
                      'WHERE n.deleted_at IS NULL AND c.attachment_ids LIKE ?'
                : 'SELECT c.note_id AS id FROM note_contents c JOIN notes n ON n.id = c.note_id '
                      'WHERE n.deleted_at IS NULL AND c.attachment_ids LIKE ?',
            variables: [Variable.withString('%"${row.id}"%')],
            readsFrom: vault ? {db.vaultContents, db.vaultNotes} : {db.noteContents, db.notes},
          )
          .map((r) => r.read<String>('id'))
          .get();
      for (final noteId in referencing) {
        // 被拒绝、等着用户处理的改动不去碰它（排一次推送会把它当成用户又改了）
        final pending = await db.pendingFor(noteId);
        if (pending.any((p) => p.rejectedCode != null)) continue;
        await db.enqueue(
          entity: 'note',
          entityId: noteId,
          type: MutationKind.notePutContent,
          now: _clock(),
          scope: row.scope,
        );
      }
    });
    onUploaded?.call();
  }

  /// 服务端不收：删掉队列里的这一行和本机的文件，记一条通知。私密附件的通知记在私密笔记本里，不写文件名（名称在
  /// 密文里，通知是明文）
  Future<void> _reject(UploadRow row, String code) async {
    await db.transaction(() async {
      await (db.delete(db.uploads)..where((t) => t.id.equals(row.id))).go();
      await db.addNotice(
        NoticeKind.uploadFailed,
        entity: 'attachment',
        entityId: row.id,
        title: row.scope == _vaultScope ? '' : row.name,
        code: code,
        now: _clock(),
        scope: row.scope,
      );
    });
    await files.remove(row.id);
  }

  // ---------------------------------------------------------------- 租约

  Future<bool> _acquireLease() async {
    final now = _clock();
    final changed = await db.customUpdate(
      'UPDATE sync_lease SET owner = ?, expires_at = ? WHERE id = $leaseId AND (owner IS NULL OR owner = ? OR expires_at <= ?)',
      variables: [
        Variable.withString(owner),
        Variable.withInt(now + leaseTtl.inMilliseconds),
        Variable.withString(owner),
        Variable.withInt(now),
      ],
      updates: {db.syncLease},
    );
    return changed == 1;
  }

  Future<void> _renewLease() => db.customUpdate(
    'UPDATE sync_lease SET expires_at = ? WHERE id = $leaseId AND owner = ?',
    variables: [Variable.withInt(_clock() + leaseTtl.inMilliseconds), Variable.withString(owner)],
    updates: {db.syncLease},
  );

  Future<void> _releaseLease() => db.customUpdate(
    'UPDATE sync_lease SET owner = NULL, expires_at = 0 WHERE id = $leaseId AND owner = ?',
    variables: [Variable.withString(owner)],
    updates: {db.syncLease},
  );
}
