// 后台定时同步（docs/15-mobile-client.md 第 7 节，D37）：workmanager 的周期任务，Android 上最短 15 分钟一次，
// 只同步普通流。登记的每个会话有效的实例都同步一遍：切走的实例里没推上去的改动也能推上去。
// 没传完的附件也在这里接着传（App 被系统回收之后，D37）：先传附件，传完的附件引用它的笔记会再排一次推送，
// 接着的同步就把它推上去。系统给周期任务最多约 10 分钟，到 8 分钟就不再开始新的文件。
// 和前台同时想同步时，本地库里的租约保证同一时刻只有一个在跑，另一个这次跳过。
// 本地库的密钥只在手机解锁时可用（M12 阶段 4，D44）：手机锁着时库密钥解不开，这次什么都不做，解锁后的下一个周期再来。
import 'dart:async';
import 'dart:ui' show DartPluginRegistrant;

import 'package:flutter/widgets.dart';
import 'package:path_provider/path_provider.dart';
import 'package:sn_api/sn_api.dart';
import 'package:sn_crypto/sn_crypto.dart' show SnCrypto;
import 'package:sn_device/sn_device.dart';
import 'package:sn_store/sn_store.dart';
import 'package:workmanager/workmanager.dart';

import '../../core/editor_bundle.dart';
import '../../data/instances/instance_store.dart';
import '../../data/store/store_keys.dart';
import '../../data/store/store_opener.dart';
import '../instances/compatibility.dart';

/// 周期任务的名字
const backgroundSyncTask = 'securenote.sync';

/// 在 main 里调：登记周期任务。已经登记过的不动（keep），不会因为每次启动都重新排而推迟
Future<void> scheduleBackgroundSync() async {
  await Workmanager().initialize(backgroundSyncDispatcher);
  await Workmanager().registerPeriodicTask(
    backgroundSyncTask,
    backgroundSyncTask,
    frequency: const Duration(minutes: 15),
    constraints: Constraints(networkType: NetworkType.connected),
    existingWorkPolicy: ExistingPeriodicWorkPolicy.keep,
  );
}

/// workmanager 在后台起的入口
@pragma('vm:entry-point')
void backgroundSyncDispatcher() {
  Workmanager().executeTask((task, input) async {
    WidgetsFlutterBinding.ensureInitialized();
    DartPluginRegistrant.ensureInitialized();
    try {
      await runBackgroundSync();
      return true;
    } catch (_) {
      // 出错了下个周期再来，不让系统按失败重试（重试会退避，反而更久）
      return true;
    }
  });
}

/// 同步登记的每个会话有效的实例。一个实例出错不影响其他的
Future<void> runBackgroundSync() async {
  final deadline = DateTime.now().add(const Duration(minutes: 8));
  final registry = InstanceRegistry(await getApplicationSupportDirectory());
  final store = SystemSecretStore();
  final secrets = InstanceSecretsStore(store, sealer: KeystoreSecretSealer(store, const ChannelDeviceKeystore()));
  final keys = StoreKeys(store: store, secrets: secrets, keystore: const ChannelDeviceKeystore());
  // 手机锁着、库密钥是包着的：解不开，这次跳过（库密钥是明文的，比如设置里关了这一项，照常同步）
  final locked = (await keys.keystore.status()).locked;
  final snapshot = await registry.load();
  final owner = 'background-${newMutationId().substring(0, 8)}';
  final bundledEditorSchema = await readBundledEditorSchema();
  // 缓存里的普通附件是加密存放的，上传时边解边传（M12 阶段 5）
  final crypto = await SnCrypto.init();
  for (final record in snapshot.records) {
    if (record.needsLogin) continue;
    try {
      await _syncInstance(
        record,
        registry: registry,
        secrets: secrets,
        keys: keys,
        crypto: crypto,
        locked: locked,
        owner: owner,
        deadline: deadline,
        bundledEditorSchema: bundledEditorSchema,
      );
    } on StoreLockedException {
      debugPrint('SecureNote background sync: skipped, the phone is locked');
    } catch (error) {
      // 只记异常的类型，不记内容
      debugPrint('SecureNote background sync: failed (${error.runtimeType})');
    }
  }
}

Future<void> _syncInstance(
  InstanceRecord record, {
  required InstanceRegistry registry,
  required InstanceSecretsStore secrets,
  required StoreKeys keys,
  required SnCrypto crypto,
  required bool locked,
  required String owner,
  required DateTime deadline,
  required int bundledEditorSchema,
}) async {
  final instanceSecrets = await secrets.load(record.id);
  final token = instanceSecrets.sessionToken;
  // 还没开过库的实例（刚登录、前台还没来得及开）不在后台新建库
  if (token == null || !await keys.exists(record.id)) return;
  final stored = StoredKey.parse(await secrets.readDatabaseKey(record.id));
  if (locked && stored is WrappedKey) throw const StoreLockedException();
  final db = await openInstanceStore(registry: registry, secrets: secrets, keys: keys, id: record.id);
  // 打开的这一会儿手机锁上了：库关着，不等
  if (db.suspended) {
    await db.close();
    throw const StoreLockedException();
  }
  final client = ApiClient(baseUrl: record.origin, token: token, accessHeaders: instanceSecrets.accessHeaders);
  // 传附件可能要几分钟：期间手机锁上了（库密钥是包着的时候）就不再开始新的文件，早点关库
  var lockedNow = false;
  final watch = stored is WrappedKey
      ? Timer.periodic(const Duration(seconds: 5), (_) async {
          try {
            lockedNow = (await keys.keystore.status()).locked;
          } catch (_) {}
        })
      : null;
  try {
    if (DateTime.now().isBefore(deadline)) {
      final upload = await AttachmentUploader(
        db: db,
        files: AttachmentFiles(db, registry.instanceDir(record.id), crypto: crypto),
        owner: owner,
      ).run(client, shouldStop: () => lockedNow || DateTime.now().isAfter(deadline));
      debugPrint('SecureNote background upload: ${upload.status.name}, uploaded ${upload.uploaded}');
    }
    // 会话失效等结果留给前台处理：前台下次同步会遇到同样的情况，并更新清单（后台不写清单，免得和前台抢）
    final report = await SyncEngine(
      db: db,
      api: client,
      instanceId: record.id,
      owner: owner,
      language: record.language ?? 'zh-CN',
      compatibility: (meta) => compatibilityOf(meta, bundledEditorSchema: bundledEditorSchema),
    ).sync();
    // 只记结果的种类和条数，不记内容（排查后台任务有没有跑时看 logcat）
    debugPrint('SecureNote background sync: ${report.status.name}, pulled ${report.pulled}, pushed ${report.pushed}');
    await secrets.writeDatabasePending(record.id, await db.pendingCount());
  } finally {
    watch?.cancel();
    client.close();
    await db.close();
  }
}
