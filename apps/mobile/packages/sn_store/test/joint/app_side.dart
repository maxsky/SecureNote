// 双端联合测试里的 App 一侧：真的本地库（整库加密）、本地写入（LocalLibrary、VaultLibrary）和同步引擎，
// 用 App 的会话连同一个实例。「断网」就是不同步；「响应丢了」由 [LossyAdapter] 做。
import 'dart:io';
import 'dart:typed_data';

import 'package:dio/dio.dart';
import 'package:sn_api/sn_api.dart';
import 'package:sn_crypto/sn_crypto.dart' as sc;
import 'package:sn_crypto/vault_items.dart' show VaultKeyring;
import 'package:sn_store/sn_store.dart';
import 'package:test/test.dart';

import '../support/real_instance.dart';
import 'web_side.dart';

/// 「响应丢了」：请求照常到了服务端、服务端也处理了，回来的响应却丢了（断网的那一刻）。
/// 推送丢了响应之后，同步引擎下次原样重推（同一个变更 id），服务端按幂等处理
class LossyAdapter implements HttpClientAdapter {
  LossyAdapter() : _inner = HttpClientAdapter();

  final HttpClientAdapter _inner;

  /// 接下来这么多次推送的响应丢掉
  int dropPushes = 0;

  @override
  Future<ResponseBody> fetch(
    RequestOptions options,
    Stream<Uint8List>? requestStream,
    Future<void>? cancelFuture,
  ) async {
    final response = await _inner.fetch(options, requestStream, cancelFuture);
    if (dropPushes > 0 && options.method == 'POST' && options.uri.path.endsWith('/sync/push')) {
      dropPushes--;
      await response.stream.drain<void>();
      throw DioException(
        requestOptions: options,
        type: DioExceptionType.connectionError,
        error: const SocketException('response lost'),
      );
    }
    return response;
  }

  @override
  void close({bool force = false}) => _inner.close(force: force);
}

class AppSide {
  AppSide._(this.name, this.db, this.api, this.adapter, this.instanceId)
    : library = LocalLibrary(db),
      engine = SyncEngine(db: db, api: api, instanceId: instanceId, owner: name);

  /// 一台新手机：本地库是 [dir] 里的一个新文件。会话用 [session] 这个名字的（App 的会话，令牌跨测试复用，见 login）
  static Future<AppSide> open(String name, Directory dir, String instanceId, {String? session}) async {
    final adapter = LossyAdapter();
    final api = ApiClient(baseUrl: baseUrl!, token: await login('joint test (${session ?? name})'), adapter: adapter);
    final db = StoreDatabase.open(File('${dir.path}/$name.db'), key: newDatabaseKey());
    return AppSide._(name, db, api, adapter, instanceId);
  }

  final String name;
  final StoreDatabase db;
  final ApiClient api;
  final LossyAdapter adapter;
  final String instanceId;
  final LocalLibrary library;
  final SyncEngine engine;
  VaultKeyring? _keyring;
  VaultCipher? cipher;
  VaultLibrary? vault;

  /// 这一区的本地写入：私密笔记本的写进去时就加密
  LibraryWriter writer(Zone zone) => zone == Zone.vault ? vault! : library;

  /// 用二级密码解锁（服务端进入解锁态，交出密钥槽）
  Future<void> unlock(sc.SnCrypto crypto) async {
    _keyring = await unlockVault(api, crypto, instanceId);
    cipher = VaultCipher(_keyring!);
    vault = VaultLibrary(db, cipher!);
  }

  /// 同步一次（解锁着时私密流也同步），并要求成功
  Future<SyncReport> sync() async {
    final report = await engine.sync(vault: cipher);
    expect(report.status, SyncStatus.ok, reason: '$name: $report');
    if (cipher != null) expect(report.vault, VaultSyncOutcome.synced, reason: '$name: $report');
    return report;
  }

  /// 同步一次，不管结果（「响应丢了」那一次会是 offline）
  Future<SyncReport> trySync() => engine.sync(vault: cipher);

  Future<List<PendingRow>> pending() => db.select(db.pendingMutations).get();
  Future<List<SyncNoticeRow>> notices() => db.select(db.syncNotices).get();

  Future<void> close() async {
    cipher?.dispose();
    _keyring?.dispose();
    await db.close();
    api.close();
  }

  /// 排在 [parentId] 这一层最后用的排序键（和 App 的「移动到」一样）
  Future<String> sortKeyAtEnd(Zone zone, String? parentId) async {
    final rows = zone == Zone.vault
        ? [for (final row in await db.select(db.vaultFolders).get()) (row.parentId, row.sortKey, row.deletedAt)]
        : [for (final row in await db.select(db.folders).get()) (row.parentId, row.sortKey, row.deletedAt)];
    String? last;
    for (final (parent, key, deleted) in rows) {
      if (parent != parentId || deleted != null) continue;
      if (last == null || key.compareTo(last) > 0) last = key;
    }
    return keyBetween(last, null);
  }

  /// 本机看到的全部内容，形状和 Web 一侧的 snapshot 一样（私密笔记本的在本机解密）
  Future<Map<String, Object?>> view(Zone zone) async {
    final folders = <String, Object?>{};
    final notes = <String, Object?>{};
    if (zone == Zone.normal) {
      for (final row in await db.select(db.folders).get()) {
        folders[row.id] = {'name': row.name, 'parent_id': row.parentId, 'trashed': row.deletedAt != null};
      }
      for (final row in await db.select(db.notes).get()) {
        final content = await db.contentById(row.id);
        notes[row.id] = {
          'title': row.title,
          'folder_id': row.folderId,
          'pinned': row.pinned,
          'trashed': row.deletedAt != null,
          'content_version': row.contentVersion,
          'markdown': content?.markdown,
        };
      }
    } else {
      final cipher = this.cipher!;
      for (final row in await db.select(db.vaultFolders).get()) {
        folders[row.id] = {
          'name': cipher.folderMeta(row).name,
          'parent_id': row.parentId,
          'trashed': row.deletedAt != null,
        };
      }
      for (final row in await db.select(db.vaultNotes).get()) {
        final content = await db.vaultContentById(row.id);
        notes[row.id] = {
          'title': cipher.noteMeta(row).title,
          'folder_id': row.folderId,
          'pinned': row.pinned,
          'trashed': row.deletedAt != null,
          'content_version': row.contentVersion,
          'markdown': content == null ? null : cipher.content(row, content).markdown,
        };
      }
    }
    return {'folders': folders, 'notes': notes};
  }
}

/// App 写正文用的：Markdown（schema 版本固定为 0）
NoteBody markdown(String text) => NoteBody(format: 'markdown', markdown: text, excerpt: text, schemaVersion: 0);
