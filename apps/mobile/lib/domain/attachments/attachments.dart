// 附件在 App 里（docs/11-attachments.md，docs/15-mobile-client.md 第 4.4、5.4 节，D37）：
// - 选好的文件：按本机记下的限额检查 → 挪进暂存 → 类型、尺寸、缩略图、哈希 → 加密进缓存（M12 阶段 5：缓存里的普通附件
//   每个文件一把钥匙，记在本地库里）、删掉明文 → 排进上传队列 → 交给编辑器马上插入（维护者定的「先插入、后台上传」）；
// - 上传：[UploadController] 在前台把本地库里的队列传完（插入之后、回到前台、每次同步成功之后），进度给编辑页显示。
//   被系统回收之后由后台同步的周期任务接着传（background_sync.dart）；
// - 回环服务要的附件（[attachmentResolver]）：缓存里有就按要的范围现解着给（包括本机还没传完的），没有时图片边下边加密
//   进缓存，视频、音频按 Range 转发给实例，边下边播；
// - Wi-Fi 下同步之后预先下载图片（[ImagePrefetcher]，设置里能关）。
//
// 私密附件（M11 阶段 6）的加密、解密、交给别的 App 在 vault_attachments.dart；这里按笔记在哪一边分开：私密笔记里选的
// 文件加密之后才排进队列，私密附件只在解锁时传；回环服务给私密笔记的只有私密附件，给普通笔记的只有普通附件。
import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'dart:isolate';
import 'dart:typed_data';

import 'package:clock/clock.dart';
import 'package:crypto/crypto.dart';
import 'package:drift/drift.dart' show BooleanExpressionOperators, OrderingTerm;
import 'package:flutter/widgets.dart' show AppLifecycleListener;
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:path_provider/path_provider.dart';
import 'package:riverpod_annotation/riverpod_annotation.dart';
import 'package:sn_api/sn_api.dart';
import 'package:sn_crypto/sn_crypto.dart' as sc show DecryptError;
import 'package:sn_crypto/vault_items.dart' show AttachmentMeta;
import 'package:sn_store/sn_store.dart';

import '../../core/editor/editor_runtime.dart' show NoteAttachmentResolver;
import '../../core/editor/loopback_server.dart';
import '../../core/platform/attachment_platform.dart';
import '../../core/platform/upload_keep_alive.dart';
import '../../core/platform/window_guard.dart';
import '../../core/theme/theme_providers.dart';
import '../instances/instance_api.dart';
import '../instances/instances_controller.dart';
import '../library/space.dart';
import '../lock/app_lock.dart';
import '../sync/local_data.dart';
import '../sync/sync_controller.dart';
import '../vault/vault_session.dart';
import 'vault_attachments.dart';

part 'attachments.g.dart';

/// 选文件、取信息、交给系统打开。部件测试里换成假的
@Riverpod(keepAlive: true)
AttachmentPlatform attachmentPlatform(Ref ref) => DeviceAttachmentPlatform();

/// 附件缓存的上限（设置里改），默认 1 GB
@Riverpod(keepAlive: true)
class AttachmentCacheLimit extends _$AttachmentCacheLimit {
  @override
  int build() => ref.watch(initialAppSettingsProvider).attachmentCacheLimit;

  Future<void> set(int limit) async {
    state = limit;
    final store = ref.read(appSettingsStoreProvider);
    if (store != null) await store.save((await store.load()).copyWith(attachmentCacheLimit: limit));
    // 调小了：马上按新的上限淘汰
    await (await ref.read(attachmentFilesProvider.future))?.trim();
  }
}

/// Wi-Fi 下预先下载图片（设置里改），默认开
@Riverpod(keepAlive: true)
class PrefetchImages extends _$PrefetchImages {
  @override
  bool build() => ref.watch(initialAppSettingsProvider).prefetchImages;

  Future<void> set(bool value) async {
    state = value;
    final store = ref.read(appSettingsStoreProvider);
    if (store != null) await store.save((await store.load()).copyWith(prefetchImages: value));
  }
}

/// 当前实例的附件文件（实例目录的 files/）。普通附件加密存放；升级前留下的明文缓存在这里删掉（没传完的由上传之前加密）
@Riverpod(keepAlive: true)
Future<AttachmentFiles?> attachmentFiles(Ref ref) async {
  final id = ref.watch(instancesProvider.select((s) => s.currentId));
  final db = await ref.watch(currentStoreProvider.future);
  if (id == null || db == null) return null;
  final files = AttachmentFiles(
    db,
    ref.read(instanceRegistryProvider).instanceDir(id),
    crypto: await ref.read(snCryptoProvider.future),
    limit: () => ref.read(attachmentCacheLimitProvider),
  );
  unawaited(files.dropLegacy().catchError((Object _) {}));
  return files;
}

/// 普通附件加密之前的暂存（缓存目录下的 attachment-scratch/）：选择器给的明文先挪到这里，加密进缓存就删。App 启动时
/// 整个清掉。部件测试里换掉
@Riverpod(keepAlive: true)
Future<Directory> attachmentScratchDir(Ref ref) async =>
    Directory('${(await getTemporaryDirectory()).path}/attachment-scratch');

/// 选好的文件不合格，没有上传（和 Web 一样先在本机检查，docs/11-attachments.md 第 5 节）。
/// [reason]：empty（空文件）、too_large（超过单个附件的上限 [maxBytes]）、video_disabled（不许传视频）、
/// disabled（实例没启用附件）
class UploadRefused implements Exception {
  const UploadRefused(this.reason, this.name, {this.maxBytes});

  final String reason;
  final String name;
  final int? maxBytes;
}

/// 交给编辑器插入的附件（桥的 finishUpload，和 Web 的 UploadedAttachment 一样）
class InsertedAttachment {
  const InsertedAttachment({required this.id, required this.name, required this.size, required this.kind});

  final String id;
  final String name;
  final int size;
  final String kind;

  Map<String, Object?> toJson() => {'id': id, 'name': name, 'size': size, 'kind': kind};
}

/// 准备好、还没排进队列的一个附件：文件已经在实例目录里（私密的是密文）。[row] 是交给服务端的那一套（私密的只有
/// 密文的字段），[inserted] 是给编辑器的（明文的名称、大小、种类）
class PreparedUpload {
  const PreparedUpload(this.row, this.inserted);

  final UploadRow row;
  final InsertedAttachment inserted;
}

const _imageTypes = {'image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/avif', 'image/bmp'};
const _videoTypes = {'video/mp4', 'video/webm'};
const _audioTypes = {'audio/mpeg', 'audio/mp4', 'audio/aac', 'audio/ogg', 'audio/wav', 'audio/webm', 'audio/flac'};

/// 文件算哪一种附件：按类型判断，不看扩展名（和 Web 的 kindOf 一样，和服务端的内联白名单一致）。
/// 显示不了的图片（HEIC、SVG……）和播放不了的视频按普通文件处理，在笔记里是一张可以打开的卡片
String attachmentKindOf(String mime) {
  final type = mime.toLowerCase();
  if (_imageTypes.contains(type)) return 'image';
  if (_videoTypes.contains(type)) return 'video';
  if (_audioTypes.contains(type)) return 'audio';
  return 'file';
}

/// 文件内容的 SHA-256，Base64URL、不带填充（和 Web 一样）。在另一个 isolate 里算，不卡界面
Future<String> _sha256Of(String path) =>
    Isolate.run(() => base64Url.encode(sha256.convert(File(path).readAsBytesSync()).bytes).replaceAll('=', ''));

/// 缩略图不超过 1 MiB（服务端的限制）
const _thumbMaxBytes = 1024 * 1024;

/// 前台的上传。状态是正在传的文件的进度（附件 id → 进度），编辑页据此显示「正在上传」
@Riverpod(keepAlive: true)
class UploadController extends _$UploadController {
  final _owner = 'foreground-${newMutationId().substring(0, 8)}';
  AppLifecycleListener? _lifecycle;
  Future<void>? _running;
  bool _again = false;

  @override
  Map<String, UploadProgress> build() {
    ref.watch(instancesProvider.select((s) => s.currentId));
    _lifecycle ??= AppLifecycleListener(onResume: () => unawaited(kick()));
    ref.onDispose(() {
      _lifecycle?.dispose();
      _lifecycle = null;
    });
    // 每次同步成功之后：没传完的接着传（断网时同步不成功，联网后的第一次同步带着它）
    ref.listen(syncControllerProvider.select((view) => view.lastSyncedAt), (_, _) => unawaited(kick()));
    // 私密笔记本解锁了：排着的私密附件可以传了
    ref.listen(vaultUnlockedProvider, (_, unlocked) {
      if (unlocked) unawaited(kick());
    });
    // 上锁时清掉加密前的暂存（正在加密的那个会发现上了锁、作废）
    ref.onDispose(
      ref
          .read(vaultLockHooksProvider)
          .add(() async => deleteQuietlySync(await ref.read(vaultScratchDirProvider.future))),
    );
    Future.microtask(kick);
    return const {};
  }

  /// 选好的一个文件：检查、挪进实例目录、取信息和缩略图、排进上传队列，马上开始传。[space] 是笔记在哪一边：
  /// 私密笔记本里的先加密（[_prepareVault]）。返回交给编辑器插入的信息；不合格时抛 [UploadRefused]（文件留在原处，
  /// 由调用的地方删）
  Future<InsertedAttachment> add(PickedFile picked, {String? noteId, Space space = Space.normal}) async {
    await askNotificationsOnce();
    final prepared = await prepare(picked, space: space);
    await enqueue(prepared, noteId: noteId);
    return prepared.inserted;
  }

  /// 准备好的附件排进上传队列，马上开始传（接收分享时：先准备好全部附件、建好笔记，再排进去）。没排进去时删掉本机的文件
  Future<void> enqueue(PreparedUpload prepared, {String? noteId}) async {
    final db = await ref.read(currentStoreProvider.future);
    final files = await ref.read(attachmentFilesProvider.future);
    if (db == null || files == null) throw StateError('no current instance');
    final row = prepared.row;
    try {
      await _uploader(db, files).enqueue(
        id: row.id,
        noteId: noteId,
        name: row.name,
        mime: row.mime,
        kind: row.kind,
        size: row.size,
        sha256: row.sha256,
        width: row.width,
        height: row.height,
        durationMs: row.durationMs,
        thumbSize: row.thumbSize,
        scope: row.scope,
        metaEnc: row.metaEnc,
        wrappedDek: row.wrappedDek,
        noncePrefix: row.noncePrefix,
      );
    } catch (_) {
      await files.remove(row.id);
      rethrow;
    }
    unawaited(kick());
  }

  /// 不排队，马上传完一个准备好的附件（普通区和私密笔记本之间移动时，附件要先在另一边传好）。服务端不收时抛出
  /// [AttachmentRejected]，连不上之类的抛出 [ApiException]；没传成时删掉本机的文件
  Future<void> uploadNow(ApiClient client, PreparedUpload prepared) async {
    final db = await ref.read(currentStoreProvider.future);
    final files = await ref.read(attachmentFilesProvider.future);
    if (db == null || files == null) throw StateError('no current instance');
    try {
      await AttachmentUploader(db: db, files: files, owner: _owner).uploadDirect(client, prepared.row);
    } catch (_) {
      await files.remove(prepared.row.id);
      rethrow;
    }
  }

  /// 检查、取类型、尺寸、缩略图、哈希，加密进缓存（普通的用缓存自己的钥匙，私密的用附件的 DEK），还不排进队列
  /// （[add] 排进去；移动时 [uploadNow] 直接传）。不合格时抛 [UploadRefused]（大小不合格的文件留在原处，由调用的地方删；
  /// 已经挪进暂存的由这里删）
  Future<PreparedUpload> prepare(PickedFile picked, {Space space = Space.normal}) async {
    final db = await ref.read(currentStoreProvider.future);
    final files = await ref.read(attachmentFilesProvider.future);
    if (db == null || files == null) throw StateError('no current instance');
    final platform = ref.read(attachmentPlatformProvider);
    final name = picked.name.length > 255 ? picked.name.substring(0, 255) : picked.name;
    final source = File(picked.path);
    final size = await source.length();
    final limits = await db.readState();
    if (limits.attachmentsEnabled == false) throw UploadRefused('disabled', name);
    if (size == 0) throw UploadRefused('empty', name);
    if (limits.attachmentMaxBytes case final max? when size > max) {
      throw UploadRefused('too_large', name, maxBytes: max);
    }
    if (space == Space.vault) {
      return _prepareVault(files, platform, source, name, picked.name, size, limits);
    }

    final scratch = await ref.read(attachmentScratchDirProvider.future);
    await scratch.create(recursive: true);
    final id = uuidv7();
    final plain = File('${scratch.path}/$id');
    try {
      await _moveOrCopy(source, plain);
      await _dropEmptyPickerDir(source.parent);
      final info = await platform.inspect(plain.path, picked.name, thumb: true);
      final kind = attachmentKindOf(info.mime);
      if (limits.allowVideoUpload == false && (kind == 'video' || info.mime.startsWith('video/'))) {
        throw UploadRefused('video_disabled', name);
      }
      // 缩略图只给能在笔记里显示的图片和视频；生成不了、太大的不要
      final thumbnail = info.thumbnail;
      final keepThumb =
          (kind == 'image' || kind == 'video') &&
          thumbnail != null &&
          thumbnail.isNotEmpty &&
          thumbnail.length <= _thumbMaxBytes;
      final hash = size <= hashMaxBytes ? await _sha256Of(plain.path) : null;
      await files.sealFile(id, plain, pinned: true);
      if (keepThumb) await files.sealBytes(id, thumbnail, thumb: true, pinned: true);
      thumbnail?.fillRange(0, thumbnail.length, 0);
      return PreparedUpload(
        UploadRow(
          id: id,
          scope: Space.normal.scope,
          name: name,
          mime: info.mime,
          kind: kind,
          size: size,
          sha256: hash,
          width: info.width,
          height: info.height,
          durationMs: info.durationMs,
          thumbSize: keepThumb ? thumbnail.length : 0,
          attempts: 0,
          createdAt: clock.now().millisecondsSinceEpoch,
        ),
        InsertedAttachment(id: id, name: name, size: size, kind: kind),
      );
    } catch (_) {
      await files.remove(id);
      rethrow;
    } finally {
      await deleteQuietly(plain);
    }
  }

  /// 私密笔记本里选的文件（第 4.4 节）：先挪进暂存（选择器的副本不留），取类型、尺寸、缩略图，加密进缓存（密文），
  /// 删掉明文。排进队列的（scope 为 vault）只有密文，名称、类型都在密文里。加密的这一会儿上了锁就作废
  Future<PreparedUpload> _prepareVault(
    AttachmentFiles files,
    AttachmentPlatform platform,
    File source,
    String name,
    String originalName,
    int size,
    SyncStateRow limits,
  ) async {
    final handle = ref.read(vaultSessionProvider).handle;
    if (handle == null) throw StateError('the vault is locked');
    final crypto = await ref.read(snCryptoProvider.future);
    final scratch = await ref.read(vaultScratchDirProvider.future);
    await scratch.create(recursive: true);
    final id = uuidv7();
    final plain = File('${scratch.path}/$id');
    final body = files.fileOf(id);
    final thumbTarget = files.fileOf(id, thumb: true);
    try {
      await _moveOrCopy(source, plain);
      await _dropEmptyPickerDir(source.parent);
      final info = await platform.inspect(plain.path, originalName, thumb: true);
      final kind = attachmentKindOf(info.mime);
      if (limits.allowVideoUpload == false && (kind == 'video' || info.mime.startsWith('video/'))) {
        throw UploadRefused('video_disabled', name);
      }
      // 缩略图只给能在笔记里显示的图片和视频；生成不了、太大的不要
      final thumbnail = info.thumbnail;
      final hasThumb =
          (kind == 'image' || kind == 'video') &&
          thumbnail != null &&
          thumbnail.isNotEmpty &&
          thumbnail.length <= _thumbMaxBytes;
      await files.dir.create(recursive: true);
      final sealed = await sealVaultUpload(
        crypto: crypto,
        handle: handle,
        id: id,
        plain: plain,
        thumb: hasThumb ? thumbnail : null,
        body: body,
        thumbTarget: thumbTarget,
        meta: AttachmentMeta(
          name: name,
          mime: info.mime,
          size: size,
          width: info.width,
          height: info.height,
          duration: info.durationMs,
          thumbMime: hasThumb ? 'image/jpeg' : null,
        ),
      );
      // 加密的时候上了锁：编辑器已经清空了，这个附件插不进去
      if (handle.disposed) throw StateError('the vault was locked');
      return PreparedUpload(
        UploadRow(
          id: id,
          scope: Space.vault.scope,
          name: '',
          mime: 'application/octet-stream',
          kind: 'file',
          size: sealed.cipherSize,
          thumbSize: sealed.thumbSize,
          metaEnc: sealed.metaEnc,
          wrappedDek: sealed.wrappedDek,
          noncePrefix: sealed.noncePrefix,
          attempts: 0,
          createdAt: clock.now().millisecondsSinceEpoch,
        ),
        InsertedAttachment(id: id, name: name, size: size, kind: kind),
      );
    } catch (_) {
      await deleteQuietly(body);
      await deleteQuietly(thumbTarget);
      rethrow;
    } finally {
      await deleteQuietly(plain);
    }
  }

  /// 挪过去：同一个分区改名就行，不行再复制、删掉原来的
  static Future<void> _moveOrCopy(File source, File target) async {
    try {
      await source.rename(target.path);
    } on FileSystemException {
      await source.copy(target.path);
      await source.delete();
    }
  }

  /// 选择器给每次选的文件建了一个目录（缓存目录下的 `<uuid>/`、`file_picker/<时间>/`）：空了就删掉
  static Future<void> _dropEmptyPickerDir(Directory dir) async {
    try {
      final temp = await getTemporaryDirectory();
      if (dir.path == temp.path || !dir.path.startsWith(temp.path)) return;
      if (await dir.list().isEmpty) await dir.delete();
    } catch (_) {}
  }

  AttachmentUploader _uploader(StoreDatabase db, AttachmentFiles files) => AttachmentUploader(
    db: db,
    files: files,
    owner: _owner,
    // 传完了：引用它的笔记重新排了一次推送
    onUploaded: () => ref.read(syncControllerProvider.notifier).localChanged(),
  );

  /// 第一次加附件时问一次能不能显示通知（Android 13 起，2026-12-06 定的）：上传没完就离开 App 时，通知栏里显示进度、
  /// 让 App 活着（[UploadKeepAlivePlatform]）。系统的询问框是 App 自己打开的，应用锁不算离开
  Future<void> askNotificationsOnce() async {
    try {
      await ref.read(appLockProvider.notifier).whileAway(() => ref.read(uploadKeepAliveProvider).askNotifications());
    } catch (_) {
      // 问不了不妨碍上传
    }
  }

  /// 这一轮开着前台服务（上传没完时离开 App，不被系统冻住）
  bool _holding = false;
  DateTime _heldAt = DateTime.fromMillisecondsSinceEpoch(0);
  int _heldPercent = -2;

  /// 通知里的个数和进度：这一轮的文件里还没传完的几个，已传的字节占全部的多少
  void _hold(List<UploadRow> rows, {bool force = false}) {
    final total = rows.fold<int>(0, (sum, row) => sum + row.size);
    final sent = rows.fold<int>(0, (sum, row) => sum + (state[row.id]?.sent ?? 0));
    final left = rows.where((row) => (state[row.id]?.sent ?? 0) < row.size).length;
    final percent = total == 0 ? 0 : (sent * 100 ~/ total).clamp(0, 99);
    final now = DateTime.now();
    // 进度一秒最多报一次，没变就不报
    if (!force && (percent == _heldPercent || now.difference(_heldAt) < const Duration(seconds: 1))) return;
    _holding = true;
    _heldAt = now;
    _heldPercent = percent;
    unawaited(
      ref
          .read(uploadKeepAliveProvider)
          .hold(
            channel: UploadNoticeTexts.channel,
            title: UploadNoticeTexts.progress(left == 0 ? rows.length : left, percent),
            percent: percent,
          )
          .catchError((Object _) {}),
    );
  }

  void _release() {
    if (!_holding) return;
    _holding = false;
    _heldPercent = -2;
    unawaited(ref.read(uploadKeepAliveProvider).release().catchError((Object _) {}));
  }

  /// 把队列里的传完。正在传时，等这一轮完了再来一轮
  Future<void> kick() {
    if (!ref.mounted) return Future.value();
    if (_running case final running?) {
      _again = true;
      return running;
    }
    return _running = _loop();
  }

  Future<void> _loop() async {
    try {
      do {
        _again = false;
        await _once();
      } while (_again && ref.mounted);
    } on StoreClosedError {
      // 这一轮中间本地库被关掉了（登出、清掉过期的本地库，D46）：作罢，换上新的库之后同步成功时再来
    } finally {
      _running = null;
      if (ref.mounted) _release();
    }
  }

  Future<void> _once() async {
    final db = await ref.read(currentStoreProvider.future);
    final files = await ref.read(attachmentFilesProvider.future);
    if (db == null || files == null) return;
    // 私密附件只在解锁时传（服务端要求处于解锁态）
    final vault = ref.read(vaultSessionProvider).handle;
    final waiting = db.select(db.uploads)..limit(1);
    if (vault == null) waiting.where((t) => t.scope.equals(Space.normal.scope));
    if ((await waiting.get()).isEmpty) {
      if (state.isNotEmpty && ref.mounted) state = const {};
      return;
    }
    final client = await ref.read(instanceClientProvider)();
    if (client == null) return;
    // 这一轮要传的：通知里的个数和进度按它们算
    final pending = db.select(db.uploads);
    if (vault == null) pending.where((t) => t.scope.equals(Space.normal.scope));
    final round = await pending.get();
    _hold(round, force: true);
    try {
      final report = await _uploader(db, files).run(
        client,
        vault: vault != null,
        // 手机锁上了（D44）：不再开始新的文件，本地库要关
        shouldStop: () => ref.read(localDataGuardProvider).suspended,
        onProgress: (progress) {
          if (!ref.mounted) return;
          state = {...state, progress.id: progress};
          _hold(round);
        },
      );
      // 服务端的解锁态没了：用指纹解锁的悄悄续上（之后同步成功会再来一轮），用二级密码的和同步时一样上锁
      if (report.vaultLocked && vault != null && ref.mounted) {
        ref.read(vaultSessionProvider.notifier).serverLocked(vault);
      }
    } catch (_) {
      // 库被关掉（切换了实例）之类：下次再传
    } finally {
      client.close();
    }
    if (!ref.mounted) return;
    final left = {for (final row in await db.select(db.uploads).get()) row.id};
    state = {
      for (final entry in state.entries)
        if (left.contains(entry.key)) entry.key: entry.value,
    };
  }
}

/// 一篇笔记里还没传完的附件
@riverpod
Stream<List<UploadRow>> noteUploads(Ref ref, String noteId) async* {
  final db = await ref.watch(currentStoreProvider.future);
  if (db == null) {
    yield const [];
    return;
  }
  yield* (db.select(db.uploads)
        ..where((t) => t.noteId.equals(noteId))
        ..orderBy([(t) => OrderingTerm.asc(t.createdAt)]))
      .watch();
}

/// 在实例上的附件，视频、音频边下边播：WebView 要哪一段，就向实例要哪一段（Range 原样转发）
class RemoteAttachment implements AttachmentSource {
  RemoteAttachment(this._open, this.id, {required this.size, required this.mime});

  final InstanceClientOpener _open;
  final String id;
  @override
  final int size;
  @override
  final String mime;

  @override
  Stream<Uint8List> read(int start, int end) async* {
    final client = await _open();
    if (client == null) throw const NoSessionException();
    try {
      final response = await client.openFile(id, range: 'bytes=$start-${end - 1}');
      yield* response.data!.stream;
    } finally {
      // 播放器拖动进度条时会放弃旧的请求：流被取消，这里关掉连接
      client.close();
    }
  }
}

/// 缓存里的普通附件：加密存放的按 WebView 要的范围现解（[CachedFile.read]）
class CachedAttachment implements AttachmentSource {
  CachedAttachment(this.file, this.mime) : size = file.size;

  final CachedFile file;
  @override
  final String mime;
  @override
  final int size;

  @override
  Stream<Uint8List> read(int start, int end) => file.read(start, end);
}

/// 回环服务要的附件（docs/11-attachments.md 第 7 节）：本机有就给文件；没有时图片、文件、缩略图下载进缓存再给，
/// 视频、音频按 Range 转发给实例。不认识的、还没传完的（别的设备上传中）、连不上的返回 null，编辑器显示「附件不可用」。
/// [vault] 为真时是私密笔记本里的笔记在要：只给私密附件（[_resolveVault]）；普通笔记只给普通附件
@Riverpod(keepAlive: true)
NoteAttachmentResolver attachmentResolver(Ref ref) => (String id, {bool thumb = false, bool vault = false}) async {
  final db = await ref.read(currentStoreProvider.future);
  final files = await ref.read(attachmentFilesProvider.future);
  if (db == null || files == null || !attachmentIdPattern.hasMatch(id)) return null;
  if (vault) return _resolveVault(ref, db, files, id, thumb: thumb);
  final row = await (db.select(db.attachments)..where((t) => t.id.equals(id))).getSingleOrNull();
  final pending = await (db.select(
    db.uploads,
  )..where((t) => t.id.equals(id) & t.scope.equals(Space.normal.scope))).getSingleOrNull();
  // 缓存里私密附件的文件也在 files/ 下（密文）：普通笔记不给
  if (row == null && pending == null && await isVaultAttachmentId(db, id)) return null;
  final mime = thumb ? 'image/jpeg' : row?.mime ?? pending?.mime ?? 'application/octet-stream';
  try {
    final hit = await files.cached(id, thumb: thumb);
    if (hit != null) return CachedAttachment(hit, mime);
  } on RangeError {
    // 缓存里的文件长度不对（坏了）：当作没有，下面重新下载
    await files.remove(id);
  }
  if (row == null || row.status != 'committed' || (thumb && !row.hasThumb)) return null;
  final open = ref.read(instanceClientProvider);
  if (!thumb && (row.kind == 'video' || row.kind == 'audio')) {
    return RemoteAttachment(open, id, size: row.size, mime: row.mime);
  }
  final client = await open();
  if (client == null) return null;
  try {
    return CachedAttachment(await files.fetch(client, id, thumb: thumb), mime);
  } on ApiException {
    return null;
  } finally {
    client.close();
  }
};

/// [id] 是私密附件（记在 vault_attachments 里，或者排在上传队列里）
Future<bool> isVaultAttachmentId(StoreDatabase db, String id) async =>
    await (db.select(db.vaultAttachments)..where((t) => t.id.equals(id))).getSingleOrNull() != null ||
    await (db.select(
          db.uploads,
        )..where((t) => t.id.equals(id) & t.scope.equals(Space.vault.scope))).getSingleOrNull() !=
        null;

/// 私密笔记要的附件：解开它的 DEK 和元数据（上了锁、解不开的返回 null），缓存里有密文就按范围解密着给；没有时图片、
/// 文件、缩略图把密文下载进缓存，视频、音频边下边解。服务端说上了锁时交给解锁状态处理（续上或者上锁）
Future<AttachmentSource?> _resolveVault(
  Ref ref,
  StoreDatabase db,
  AttachmentFiles files,
  String id, {
  required bool thumb,
}) async {
  final handle = ref.read(vaultSessionProvider).handle;
  if (handle == null) return null;
  final row = await (db.select(db.vaultAttachments)..where((t) => t.id.equals(id))).getSingleOrNull();
  final pending = await (db.select(
    db.uploads,
  )..where((t) => t.id.equals(id) & t.scope.equals(Space.vault.scope))).getSingleOrNull();
  final wrappedDek = row?.wrappedDek ?? pending?.wrappedDek;
  final metaEnc = row?.metaEnc ?? pending?.metaEnc;
  final noncePrefix = row?.noncePrefix ?? pending?.noncePrefix;
  if (wrappedDek == null || metaEnc == null || noncePrefix == null) return null;
  final crypto = await ref.read(snCryptoProvider.future);
  final VaultAttachmentKey key;
  try {
    key = openVaultAttachment(handle, id: id, wrappedDek: wrappedDek, metaEnc: metaEnc, noncePrefix: noncePrefix);
  } on sc.DecryptError {
    return null;
  } on StateError {
    return null;
  }
  bool alive() => !handle.disposed;
  void onVaultLocked() {
    if (ref.mounted) ref.read(vaultSessionProvider.notifier).serverLocked(handle);
  }

  final committed = row != null && row.status == 'committed';
  try {
    if (thumb) {
      if (pending == null && !(committed && row.hasThumb)) return null;
      var file = (await files.cached(id, thumb: true))?.file;
      if (file == null) {
        if (!committed || !row.hasThumb) return null;
        file = await _fetchVault(ref, files, id, thumb: true, onVaultLocked: onVaultLocked);
        if (file == null) return null;
      }
      final plain = handle.keyring.openThumbnail(key.dek, id, await file.readAsBytes());
      return MemoryAttachment(plain, key.meta.thumbMime ?? 'image/jpeg');
    }
    final hit = await files.cached(id);
    if (hit != null) return DecryptingFileAttachment(crypto, key, hit.file, alive: alive);
    if (!committed) return null;
    final kind = attachmentKindOf(key.meta.mime);
    if (kind == 'video' || kind == 'audio') {
      return DecryptingRemoteAttachment(
        ref.read(instanceClientProvider),
        crypto,
        key,
        cipherSize: row.size,
        alive: alive,
        onVaultLocked: onVaultLocked,
      );
    }
    final file = await _fetchVault(ref, files, id, thumb: false, onVaultLocked: onVaultLocked);
    return file == null ? null : DecryptingFileAttachment(crypto, key, file, alive: alive);
  } on sc.DecryptError {
    return null;
  } on StateError {
    // 解的时候上了锁
    return null;
  } on RangeError {
    // 密文的长度不合分块的规则
    return null;
  }
}

/// 把私密附件的密文下载进缓存（原样存放）。连不上、服务端说上了锁时返回 null
Future<File?> _fetchVault(
  Ref ref,
  AttachmentFiles files,
  String id, {
  required bool thumb,
  required void Function() onVaultLocked,
}) async {
  final client = await ref.read(instanceClientProvider)();
  if (client == null) return null;
  try {
    return (await files.fetch(client, id, thumb: thumb, vault: true)).file;
  } on ApiException catch (error) {
    if (error.status == 423 && error.code == 'vault_locked') onVaultLocked();
    return null;
  } finally {
    client.close();
  }
}

/// Wi-Fi 下同步之后预先下载图片，断网时也能看（设置里能关）。新的在前，缓存用到上限的八成就停。
/// 私密笔记本解锁着时接着下载私密的图片（下载的是密文；哪些是图片要解开元数据才知道）
@Riverpod(keepAlive: true)
class ImagePrefetcher extends _$ImagePrefetcher {
  bool _running = false;

  @override
  void build() {
    ref.listen(syncControllerProvider.select((view) => view.lastSyncedAt), (_, _) => unawaited(run()));
  }

  Future<void> run() async {
    if (_running || !ref.read(prefetchImagesProvider)) return;
    _running = true;
    try {
      final platform = ref.read(attachmentPlatformProvider);
      if (!await platform.unmetered()) return;
      final db = await ref.read(currentStoreProvider.future);
      final files = await ref.read(attachmentFilesProvider.future);
      if (db == null || files == null) return;
      final budget = ref.read(attachmentCacheLimitProvider) * 4 ~/ 5;
      var used = await files.usage();
      final images =
          await (db.select(db.attachments)
                ..where((t) => t.kind.equals('image') & t.status.equals('committed'))
                ..orderBy([(t) => OrderingTerm.desc(t.createdAt)]))
              .get();
      ApiClient? client;
      try {
        for (final image in images) {
          if (!ref.mounted) return;
          if (await files.has(image.id)) continue;
          if (used + image.size > budget) break;
          client ??= await ref.read(instanceClientProvider)();
          if (client == null) return;
          try {
            await files.fetch(client, image.id);
            used += image.size;
          } on ApiException catch (error) {
            if (error.kind == ApiFailureKind.network || error.kind == ApiFailureKind.unauthenticated) return;
          }
          // 中途换成了计流量的网络：停下
          if (!await platform.unmetered()) return;
        }
        final handle = ref.read(vaultSessionProvider).handle;
        if (handle == null) return;
        final sealed =
            await (db.select(db.vaultAttachments)
                  ..where((t) => t.status.equals('committed'))
                  ..orderBy([(t) => OrderingTerm.desc(t.createdAt)]))
                .get();
        for (final row in sealed) {
          if (!ref.mounted || handle.disposed) return;
          if (await files.has(row.id)) continue;
          if (used + row.size > budget) break;
          try {
            final key = openVaultAttachment(
              handle,
              id: row.id,
              wrappedDek: row.wrappedDek,
              metaEnc: row.metaEnc,
              noncePrefix: row.noncePrefix,
            );
            if (attachmentKindOf(key.meta.mime) != 'image') continue;
          } on sc.DecryptError {
            continue;
          } on StateError {
            return;
          }
          client ??= await ref.read(instanceClientProvider)();
          if (client == null) return;
          try {
            await files.fetch(client, row.id, vault: true);
            used += row.size;
          } on ApiException catch (error) {
            if (error.kind == ApiFailureKind.network || error.kind == ApiFailureKind.unauthenticated) return;
            // 服务端的解锁态没了：私密的这次不下了（同步会处理）
            if (error.status == 423) return;
          }
          if (!await platform.unmetered()) return;
        }
      } finally {
        client?.close();
      }
    } catch (_) {
      // 库被关掉之类：下次同步之后再来
    } finally {
      _running = false;
    }
  }
}

/// 打开附件时交给别的 App 的副本放在哪（App 缓存目录下的 open/，FileProvider 只放开这里）。部件测试里换掉
@Riverpod(keepAlive: true)
Future<Directory> attachmentOpenDir(Ref ref) async => Directory('${(await getTemporaryDirectory()).path}/open');

/// 私密附件交给别的 App 打开时的明文副本（open/vault/ 下）：上锁时删掉
@Riverpod(keepAlive: true)
HandOffs vaultHandOffs(Ref ref) {
  final handOffs = HandOffs(
    () async => Directory('${(await ref.read(attachmentOpenDirProvider.future)).path}/vault'),
    onDeferred: ref.read(attachmentPlatformProvider).expireHandOffs,
  );
  ref.onDispose(ref.read(vaultLockHooksProvider).add(handOffs.clear));
  ref.onDispose(handOffs.dispose);
  return handOffs;
}

/// 普通附件交给别的 App 打开时的明文副本（open/files/ 下）：手机锁上（息屏）时删掉，刚交出去的等满 15 秒（M12 阶段 5，
/// 缓存里的都是加密的，只有这一份是明文）。App 在后台被冻住、收不到息屏通知时由原生那一侧的闹钟兜底（[HandOffs]）。
/// App 启动时也删（main.dart）
@Riverpod(keepAlive: true)
HandOffs attachmentHandOffs(Ref ref) {
  final handOffs = HandOffs(
    () async => Directory('${(await ref.read(attachmentOpenDirProvider.future)).path}/files'),
    onPrepared: ref.read(attachmentPlatformProvider).watchHandOffs,
  );
  final subscription = ref.read(windowPlatformProvider).screenOff.listen((_) => unawaited(handOffs.clear()));
  ref.onDispose(subscription.cancel);
  ref.onDispose(handOffs.dispose);
  return handOffs;
}

/// 当前实例的附件缓存用了多少（设置里显示，不算还没传完的）
@riverpod
Future<int> attachmentCacheUsage(Ref ref) async =>
    await (await ref.watch(attachmentFilesProvider.future))?.usage() ?? 0;
