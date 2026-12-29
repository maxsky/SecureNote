// 打开一个实例的本地库（docs/15-mobile-client.md 第 4 节）：库文件在实例目录里，密钥和文件名在系统安全存储里
// （密钥的两种形式见 store_keys.dart）。前台和后台同步（workmanager）都用这里。
import 'dart:io';

import 'package:flutter/foundation.dart' show debugPrint;

import 'package:sn_store/sn_store.dart';

import '../instances/instance_store.dart';
import 'store_keys.dart';

/// 库文件名的写法：16 位十六进制加 .sn，第一次打开时随机起。不叫 store.db，看不出是数据库；
/// 卸载重装、清除数据之后安全存储清空，名字跟着换。读出来的名字不合这个写法时不用，免得拼出别的路径
final storeFilePattern = RegExp(r'^[0-9a-f]{16}\.sn$');

String _newFileName() => '${newDatabaseKey().substring(0, 16)}.sn';

/// 打开（没有时新建）实例 [id] 的本地库。
///
/// - 还没有密钥（或者文件名）：清掉目录里的旧库，生成随机的密钥和文件名存进安全存储（密钥按现在该用的形式存）。
/// - 手机锁着、密钥暂时解不开（D44）：照样返回这个库，连接先关着，手机解锁后由调用的一方 [StoreDatabase.resume]。不删库。
/// - 包住密钥的 Keystore 密钥永久失效了（Android 12 到 14 去掉锁屏密码时会这样）：删库，换新的密钥和文件名，
///   从服务端重新同步；记一条通知，写明上次关库时还有几个改动没推上去，这些丢了。
/// - 库打不开（密钥对不上、文件坏了）：删掉重建。数据都在服务端，重新同步就回来了；这种情况不该出现
///   （App 的数据不参与系统备份，换机不会带着库走）。
///
/// [hold]：开着的库的密钥记在 [keys] 里（前台：锁屏密码被去掉时靠它保住库，store_keys.dart）。
Future<StoreDatabase> openInstanceStore({
  required InstanceRegistry registry,
  required InstanceSecretsStore secrets,
  required StoreKeys keys,
  required String id,
  bool hold = false,
}) async {
  final dir = registry.instanceDir(id);
  await dir.create(recursive: true);
  var name = await secrets.readDatabaseFile(id);
  if (!await keys.exists(id) || name == null || !storeFilePattern.hasMatch(name)) {
    // 没有密钥（或者名字）就打不开原来的库：清掉目录里的旧库，换新的密钥和名字
    await _deleteStores(dir);
    name = await _renew(secrets, keys, id);
  }
  final db = _open(dir, name, keys, id, hold);
  var lost = false;
  try {
    await db.readState();
    return db;
  } on StoreLockedException {
    await db.suspend();
    return db;
  } on StoreKeyLostException {
    lost = true;
  } catch (_) {
    // 文件坏了、密钥对不上：下面删掉重建
  }
  await db.close();
  keys.release(id);
  // 只记原因（排查用）
  debugPrint('SecureNote local store: rebuilt (${lost ? 'key lost' : 'could not open'})');
  final pending = lost ? await secrets.readDatabasePending(id) : null;
  await _deleteStores(dir);
  final rebuilt = _open(dir, await _renew(secrets, keys, id), keys, id, hold);
  await rebuilt.readState();
  if (lost) {
    await rebuilt.addNotice(
      NoticeKind.storeReset,
      entity: 'library',
      title: '',
      code: pending?.toString(),
      now: DateTime.now().millisecondsSinceEpoch,
    );
  }
  return rebuilt;
}

StoreDatabase _open(Directory dir, String name, StoreKeys keys, String id, bool hold) => StoreDatabase.openWith(
  File('${dir.path}/$name'),
  key: () async => await keys.read(id, hold: hold) ?? (throw StateError('the database key is gone')),
);

/// 删掉实例的本地库（登出时）：库文件和安全存储里的密钥、文件名。下次打开时新建一个空的
Future<void> deleteInstanceStore({
  required InstanceRegistry registry,
  required InstanceSecretsStore secrets,
  required String id,
}) async {
  await secrets.dropDatabase(id);
  await _deleteStores(registry.instanceDir(id));
}

Future<String> _renew(InstanceSecretsStore secrets, StoreKeys keys, String id) async {
  final name = _newFileName();
  await keys.write(id, newDatabaseKey());
  await secrets.writeDatabaseFile(id, name);
  await secrets.writeDatabasePending(id, 0);
  return name;
}

/// 删掉实例目录里的库文件（连同 -wal、-shm）。附件缓存等别的东西不动
Future<void> _deleteStores(Directory dir) async {
  if (!await dir.exists()) return;
  await for (final entity in dir.list()) {
    final base = entity.uri.pathSegments.last;
    final stem = base.replaceFirst(RegExp(r'-(wal|shm|journal)$'), '');
    if (entity is File && storeFilePattern.hasMatch(stem)) await entity.delete();
  }
}
