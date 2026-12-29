// 当前实例的本地库和前台同步（docs/15-mobile-client.md 第 7 节）。
//
// 同步时机：启动（有当前实例、会话有效）、回到前台、前台期间每隔 sync_poll_interval_sec 秒、本地有改动后（稍等一下合并）、
// 下拉刷新。后台的周期任务见 background_sync.dart；两边用本地库里的租约保证同一时刻只有一个在跑。
import 'dart:async';

import 'package:clock/clock.dart';
import 'package:dio/dio.dart' show HttpClientAdapter;
import 'package:drift/drift.dart' show Value;
import 'package:flutter/widgets.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:riverpod_annotation/riverpod_annotation.dart';
import 'package:sn_api/sn_api.dart';
import 'package:sn_store/sn_store.dart';

import '../../data/instances/instance_store.dart' show InstanceRecord, InstanceSecrets;
import '../../data/store/store_keys.dart';
import '../../data/store/store_opener.dart';
import '../instances/compatibility.dart';
import '../instances/connect_service.dart' show acceptableCanonical, libraryPreferencesOf;
import '../instances/instance_api.dart';
import '../instances/instances_controller.dart';
import '../library/space.dart';
import '../otp/otp_session.dart';
import '../otp/otp_time.dart';
import '../vault/vault_session.dart';
import 'local_data.dart';

part 'sync_controller.g.dart';

/// 打开实例的本地库。main 里用真实的文件和安全存储里的密钥；部件测试里换成内存里的库
typedef StoreOpener = Future<StoreDatabase> Function(String instanceId);

@Riverpod(keepAlive: true)
StoreOpener storeOpener(Ref ref) =>
    (id) => openInstanceStore(
      registry: ref.read(instanceRegistryProvider),
      secrets: ref.read(instanceSecretsProvider),
      keys: ref.read(storeKeysProvider),
      id: id,
      hold: true,
    );

/// 删掉实例的本地库（登出时）：库文件和安全存储里的密钥、文件名。部件测试里换掉（假时钟下真实的文件读写不会完成）
typedef StoreEraser = Future<void> Function(String instanceId);

@Riverpod(keepAlive: true)
StoreEraser storeEraser(Ref ref) =>
    (id) => deleteInstanceStore(
      registry: ref.read(instanceRegistryProvider),
      secrets: ref.read(instanceSecretsProvider),
      id: id,
    );

/// 接口请求的网络层。正式运行时为 null（dio 默认的）；测试里换成假的
@Riverpod(keepAlive: true)
HttpClientAdapter? httpAdapter(Ref ref) => null;

/// 已经打开的本地库，按实例 id。不依赖实例的清单：移除实例时实例控制器要先关掉它的库再删目录，
/// 不能反过来经过依赖清单的 [currentStoreProvider]（那是循环依赖）
class StoreHub {
  StoreHub(this._opener, {this._onClosed});

  final StoreOpener _opener;

  /// 一个库关掉了（不再用它的密钥，store_keys.dart 的 release）
  final void Function(String instanceId)? _onClosed;
  final _open = <String, Future<StoreDatabase>>{};

  /// 打开失败的不留着：下次再开（比如手机解锁之后）
  Future<StoreDatabase> open(String instanceId) => _open[instanceId] ??= _opener(instanceId).catchError((Object error) {
    _open.remove(instanceId);
    throw error;
  });

  Future<void> close(String instanceId) async {
    final db = _open.remove(instanceId);
    try {
      if (db != null) await (await db).close();
    } catch (_) {
      // 本来就没打开
    } finally {
      _onClosed?.call(instanceId);
    }
  }

  Future<void> closeAll() async {
    for (final id in _open.keys.toList()) {
      await close(id);
    }
  }

  /// 已经打开好的库（正在打开的不算）
  Future<Map<String, StoreDatabase>> opened() async {
    final result = <String, StoreDatabase>{};
    for (final MapEntry(:key, :value) in _open.entries.toList()) {
      try {
        result[key] = await value;
      } catch (_) {}
    }
    return result;
  }

  /// 手机锁上了（D44）：关掉所有打开着的库的连接。[before]：关之前对每个库做一件事（记下待推送的条数）
  Future<void> suspendAll({Future<void> Function(String instanceId, StoreDatabase db)? before}) async {
    for (final MapEntry(:key, value: db) in (await opened()).entries) {
      if (db.suspended) continue;
      try {
        await before?.call(key, db);
      } catch (_) {}
      await db.suspend();
      _onClosed?.call(key);
    }
  }

  /// 手机解锁了：重新打开关着的库。还锁着（[StoreLockedException]）的接着关着；返回密钥永久失效、要删库重建的实例
  /// （它们的库对象作废，从这里拿掉，下次 [open] 时走重建）
  Future<List<String>> resumeAll() async {
    final lost = <String>[];
    for (final MapEntry(:key, value: db) in (await opened()).entries) {
      if (!db.suspended) continue;
      try {
        await db.resume();
      } on StoreLockedException {
        // 下次解锁再开
      } on StoreKeyLostException catch (error) {
        db.failSuspended(error);
        _open.remove(key);
        lost.add(key);
      } catch (_) {
        // 别的原因打不开：下次再试
      }
    }
    return lost;
  }
}

@Riverpod(keepAlive: true)
StoreHub storeHub(Ref ref) {
  final keys = ref.watch(storeKeysProvider);
  final hub = StoreHub(ref.watch(storeOpenerProvider), onClosed: keys.release);
  ref.onDispose(hub.closeAll);
  return hub;
}

/// 本地库换过几次（登出时删掉了，要重新开一个空的）。当前实例的库跟着它重开
@Riverpod(keepAlive: true)
class StoreGeneration extends _$StoreGeneration {
  @override
  int build() => 0;

  void bump() => state++;
}

/// 当前实例的本地库。同一时刻只开当前实例的那一个：切换实例时关掉旧的。
/// 会话失效（要重新登录）时照样开着：本地的数据照样能看、能改。
@Riverpod(keepAlive: true)
Future<StoreDatabase?> currentStore(Ref ref) async {
  final id = ref.watch(instancesProvider.select((s) => s.currentId));
  ref.watch(storeGenerationProvider);
  if (id == null) return null;
  final hub = ref.watch(storeHubProvider);
  ref.onDispose(() => hub.close(id));
  return hub.open(id);
}

/// 当前实例的本地写入。每次写入之后安排一次同步
@Riverpod(keepAlive: true)
Future<LocalLibrary?> localLibrary(Ref ref) async {
  final db = await ref.watch(currentStoreProvider.future);
  if (db == null) return null;
  return LocalLibrary(db, onChange: () => ref.read(syncControllerProvider.notifier).localChanged());
}

/// 界面上显示的同步状态
class SyncView {
  const SyncView({this.syncing = false, this.status, this.lastSyncedAt});

  final bool syncing;

  /// 最近一次同步的结果；还没同步过时为 null
  final SyncStatus? status;
  final DateTime? lastSyncedAt;

  SyncView copyWith({bool? syncing, SyncStatus? status, DateTime? lastSyncedAt}) => SyncView(
    syncing: syncing ?? this.syncing,
    status: status ?? this.status,
    lastSyncedAt: lastSyncedAt ?? this.lastSyncedAt,
  );
}

@Riverpod(keepAlive: true)
class SyncController extends _$SyncController {
  /// 租约的持有者：前台这个连接一个
  final _owner = 'foreground-${newMutationId().substring(0, 8)}';
  Timer? _poll;
  Timer? _debounce;
  AppLifecycleListener? _lifecycle;
  Future<void>? _running;
  bool _again = false;
  bool _foreground = true;
  Duration _interval = const Duration(seconds: 60);

  /// 当前实例换了就加 1：换之前开始的同步，结果不再显示
  int _generation = 0;

  /// 正在做 [exclusive] 的操作：这期间不开始新的同步，做完再同步一次
  int _holds = 0;

  /// 本地库关着（手机锁着，D44，local_data.dart）：不开始新的同步
  bool _paused = false;

  /// 服务器上的偏好（排序方式、语言……）上次是什么时候、为哪个实例读的。同步成功后隔一阵读一次；
  /// 回到前台、下拉刷新时马上读（在 Web 里改了排序，回来就跟上）
  DateTime? _preferencesAt;
  String? _preferencesFor;
  bool _forcePreferences = false;
  static const _preferencesInterval = Duration(minutes: 10);

  @override
  SyncView build() {
    final target = ref.watch(
      instancesProvider.select((s) {
        final current = s.current;
        return current == null ? null : (id: current.id, origin: current.origin, needsLogin: current.needsLogin);
      }),
    );
    _generation++;
    _lifecycle ??= AppLifecycleListener(onResume: _resumed, onHide: _hidden);
    ref.onDispose(() {
      _poll?.cancel();
      _debounce?.cancel();
      _lifecycle?.dispose();
      _lifecycle = null;
    });
    if (target != null && !target.needsLogin) Future.microtask(syncNow);
    return const SyncView();
  }

  void _resumed() {
    _foreground = true;
    syncNow(refreshPreferences: true);
  }

  void _hidden() {
    _foreground = false;
    _poll?.cancel();
  }

  /// 开着的编辑页：同步之前先把编辑器里还没存的改动写进本地库，冲突时副本里是最新的（和 Web 登出前先存一样）
  final _flushers = <Future<void> Function()>{};

  /// 登记一个编辑页的「马上存」。返回注销用的函数
  void Function() registerFlush(Future<void> Function() flush) {
    _flushers.add(flush);
    return () => _flushers.remove(flush);
  }

  /// 手机锁上了（local_data.dart）：不再开始新的同步。正在做的那次碰到关着的库会停下等着，解锁后接着做
  void pause() {
    _paused = true;
    _poll?.cancel();
    _debounce?.cancel();
  }

  /// 本地库重新打开了：同步一次
  void resume() {
    if (!_paused) return;
    _paused = false;
    if (ref.mounted) unawaited(syncNow(refreshPreferences: true));
  }

  /// 关库之前：开着的编辑页把还没存的改动写进本地库
  Future<void> flushEditors() => _flushEditors();

  Future<void> _flushEditors() async {
    for (final flush in _flushers.toList()) {
      try {
        await flush().timeout(const Duration(seconds: 3));
      } catch (_) {}
    }
  }

  /// 马上下载一篇笔记的正文（用户点开了还没下载的笔记）。返回本地现在有没有这篇的正文；连不上时 false。
  /// 私密笔记本里的那一篇下载的是密文，服务端要处于解锁态
  Future<bool> fetchContentNow(String noteId, {Space space = Space.normal}) async {
    if (!ref.mounted) return false;
    final record = ref.read(instancesProvider).current;
    if (record == null || record.needsLogin) return false;
    final db = await ref.read(currentStoreProvider.future);
    if (db == null) return false;
    final InstanceSecrets secrets;
    try {
      secrets = await ref.read(instanceSecretsProvider).load(record.id);
    } on StoreLockedException {
      return false;
    }
    final token = secrets.sessionToken;
    if (token == null) return false;
    final client = ApiClient(
      baseUrl: record.origin,
      token: token,
      accessHeaders: secrets.accessHeaders,
      adapter: ref.read(httpAdapterProvider),
    );
    try {
      final engine = _engine(db, client, record);
      return space == Space.vault ? await engine.fetchVaultContentNow(noteId) : await engine.fetchContentNow(noteId);
    } catch (_) {
      return false;
    } finally {
      client.close();
    }
  }

  /// 普通区和私密笔记本之间移动（docs/09-sync-protocol.md 第 9 节）：等正在做的同步做完，期间不开始新的同步，
  /// 占住同步的租约（后台的周期任务正在同步时等它一会儿），把引擎和接口交给 [action]。做完同步一次：别的设备这期间
  /// 的改动、被一并删掉的附件都靠它带回来（和 Web 移完之后各自 poll 一次一样）。
  /// 没有当前实例、要重新登录时抛出 [NoSessionException]；等不到租约时抛出 [SyncBusyException]
  Future<T> exclusive<T>(Future<T> Function(SyncEngine engine, ApiClient client) action) async {
    _holds++;
    try {
      for (var running = _running; running != null; running = _running) {
        await running;
      }
      final record = ref.read(instancesProvider).current;
      final db = await ref.read(currentStoreProvider.future);
      final client = await ref.read(instanceClientProvider)();
      if (record == null || db == null || client == null) {
        client?.close();
        throw const NoSessionException();
      }
      try {
        final engine = _engine(db, client, record);
        return await engine.hold(() => action(engine, client));
      } finally {
        client.close();
      }
    } finally {
      _holds--;
      if (_holds == 0 && ref.mounted) unawaited(syncNow());
    }
  }

  /// 本地有改动：稍等一下（连续的改动合并成一次），再同步
  void localChanged() {
    if (!ref.mounted) return;
    _debounce?.cancel();
    _debounce = Timer(const Duration(seconds: 2), syncNow);
  }

  /// 马上同步一次。正在同步时，等这次完了再来一次。[refreshPreferences]：同步完顺带重读服务器上的偏好
  Future<void> syncNow({bool refreshPreferences = false}) {
    // 页面离开时的最后一次推送可能晚于 App 拆掉（测试里）：那时什么都不做
    if (!ref.mounted) return Future.value();
    if (refreshPreferences) _forcePreferences = true;
    // 本地库关着：解锁后 resume 会同步
    if (_paused) return Future.value();
    // 正在做 exclusive 的操作：做完会再同步一次
    if (_holds > 0) return Future.value();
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
      } while (_again);
    } finally {
      _running = null;
      _schedulePoll();
    }
  }

  void _schedulePoll() {
    _poll?.cancel();
    // 这一轮同步做完时已经拆掉了（切换实例、测试结束）：不再排
    if (!ref.mounted) return;
    final current = ref.read(instancesProvider).current;
    if (!_foreground || _paused || current == null || current.needsLogin) return;
    _poll = Timer(_interval, syncNow);
  }

  Future<void> _refreshPreferences(ApiClient client, String id) async {
    final now = DateTime.now();
    final stale =
        _forcePreferences ||
        _preferencesFor != id ||
        _preferencesAt == null ||
        now.difference(_preferencesAt!) > _preferencesInterval;
    if (!stale) return;
    _forcePreferences = false;
    try {
      final preferences = await client.call((api) => api.instance.getPreferences());
      _preferencesAt = now;
      _preferencesFor = id;
      await ref
          .read(instancesProvider.notifier)
          .updatePreferences(
            id,
            title: preferences.appTitle,
            language: preferences.language.toJson(),
            preferences: libraryPreferencesOf(preferences),
          );
    } catch (_) {
      // 读不到就用上次记下的，下次同步再读
    }
  }

  /// 这个实例的同步引擎。读 meta 时核对实例和 App 能不能一起用（compatibility.dart）
  SyncEngine _engine(StoreDatabase db, ApiClient client, InstanceRecord record) => SyncEngine(
    db: db,
    api: client,
    instanceId: record.id,
    owner: _owner,
    language: record.language ?? 'zh-CN',
    compatibility: (meta) => compatibilityOf(meta, bundledEditorSchema: ref.read(bundledEditorSchemaProvider)),
  );

  Future<void> _once() async {
    final generation = _generation;
    final record = ref.read(instancesProvider).current;
    if (record == null || record.needsLogin) return;
    final db = await ref.read(currentStoreProvider.future);
    if (db == null) return;
    final InstanceSecrets secrets;
    try {
      secrets = await ref.read(instanceSecretsProvider).load(record.id);
    } on StoreLockedException {
      // 正好锁上了：会话令牌和本地库一样要等手机解锁（D44），这一次跳过
      return;
    }
    final token = secrets.sessionToken;
    if (token == null) {
      await ref.read(instancesProvider.notifier).markNeedsLogin(record.id);
      return;
    }
    if (generation == _generation) state = state.copyWith(syncing: true);
    await _flushEditors();
    final client = ApiClient(
      baseUrl: record.origin,
      token: token,
      accessHeaders: secrets.accessHeaders,
      adapter: ref.read(httpAdapterProvider),
    );
    // 私密笔记本解锁着：普通流之后接着同步私密流。后台的周期任务（background_sync.dart）手里没有 Vault Key，
    // 不同步它（docs/15-mobile-client.md 第 7 节）；刚切到后台、还没上锁时这一次推送照样带上它
    final vault = ref.read(vaultSessionProvider).handle;
    // 验证码器解锁着：最后同步它（M13）。和私密流一样只在前台
    final otp = ref.read(otpSessionProvider.notifier).syncCipher;
    SyncReport report;
    // 发出的时间：验证码器的服务端说锁着时，看这次同步是不是在签名解锁之前发出去的
    final sentAt = clock.now();
    try {
      report = await _engine(db, client, record).sync(vault: vault?.cipher, otp: otp);
      // 服务端的解锁态没有了（过期了、在 Web 上点了上锁）：和 Web 一样，先把开着的笔记存进本地库再上锁
      if (vault != null && report.vault == VaultSyncOutcome.locked) {
        ref.read(vaultSessionProvider.notifier).serverLocked(vault);
      }
      // 验证码器：服务端的解锁态过期了就再签一次；服务端停用了、换了一个就上锁重读状态
      switch (report.otp) {
        case OtpSyncOutcome.locked:
          ref.read(otpSessionProvider.notifier).serverLocked(since: sentAt);
        case OtpSyncOutcome.absent || OtpSyncOutcome.replaced:
          ref.read(otpSessionProvider.notifier).serverChanged();
        case OtpSyncOutcome.synced || null:
          break;
      }
      // 这次拉取验证码器时估算的时钟偏差（M13 阶段 7 第 6 步）
      if (report.otpClockOffset case final offset?) ref.read(otpClockOffsetProvider.notifier).measured(offset);
      // 私密笔记本在别处重建过、本地的私密数据清掉了：缓存里那些私密附件的密文也删掉（不用等）
      if (report.vaultCleared case final cleared? when cleared.attachmentIds.isNotEmpty) {
        unawaited(
          AttachmentFiles(
            db,
            ref.read(instanceRegistryProvider).instanceDir(record.id),
          ).removeAll(cleared.attachmentIds).catchError((Object _) {}),
        );
      }
      if (report.status == SyncStatus.ok) await _refreshPreferences(client, record.id);
    } catch (error) {
      // 同步途中库被关掉（切换了实例）之类
      report = SyncReport(SyncStatus.failed, error: error);
    } finally {
      client.close();
    }
    switch (report.status) {
      case SyncStatus.needsLogin:
        await ref.read(instancesProvider.notifier).markNeedsLogin(record.id);
      case SyncStatus.wrongOrigin when report.canonicalOrigin != null:
        // 换到规范地址；下一次同步先核对 meta，确认还是同一个实例。地址不合格（整理不了、从 https 换成 http）就不换，
        // 同步停在「地址不对」
        final target = acceptableCanonical(record.origin, report.canonicalOrigin!);
        if (target != null) {
          await db.writeState(const SyncStateCompanion(metaCheckedAt: Value(null)));
          await ref.read(instancesProvider.notifier).updateOrigin(record.id, target);
        }
      default:
        break;
    }
    if (generation != _generation || !ref.mounted) return;
    SyncStateRow? syncState;
    try {
      syncState = await db.readState();
    } catch (_) {}
    _interval = Duration(seconds: syncState?.pollIntervalSec ?? 60);
    final last = syncState?.lastSyncedAt;
    state = SyncView(
      status: report.status,
      lastSyncedAt: last == null ? null : DateTime.fromMillisecondsSinceEpoch(last),
    );
  }
}
