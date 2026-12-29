// 本地库的密钥怎么存（M12 阶段 4，D44，docs/15-mobile-client.md 第 4.2 节）。
//
// 每个实例的库密钥（32 字节随机数的十六进制）存在系统安全存储里，有两种形式：
// - 明文：`instance.<id>.db_key` 就是那 64 个十六进制字符。
// - 包好的：`k1:<iv>:<密文>`（base64）。包它的是 Keystore 里一把「只在手机解锁着时能用」的密钥（sn_device 插件），
//   手机锁着时解不开，本地库也就打不开。
//
// 该用哪种：设置里「只在手机解锁时打开本地数据」开着（默认开）、手机设了锁屏密码时包起来，否则明文
// （没有锁屏密码时包了也挡不住什么，Android 12 到 14 上还包不上）。条件变了（改了设置、设上或去掉了锁屏密码）
// 由 [StoreKeys.reconcile] 把各实例的密钥换成该用的形式。
import 'dart:convert';
import 'dart:typed_data';

import 'package:sn_device/sn_device.dart';

import '../instances/instance_store.dart';

/// 安全存储里「只在手机解锁时打开本地数据」这一项：`on`、`off`，没有时算开着。后台同步也读它，所以不放在 App 的设置文件里
const unlockedOnlySettingKey = 'local_data.unlocked_only';

/// 手机锁着，库密钥暂时解不开：等解锁，不删库
class StoreLockedException implements Exception {
  const StoreLockedException();

  @override
  String toString() => 'StoreLockedException';
}

/// 包住库密钥的那把 Keystore 密钥永久失效了（[reason]）：本地库再也打不开，只能删掉重新同步
class StoreKeyLostException implements Exception {
  const StoreKeyLostException(this.reason);

  final DeviceKeyError reason;

  @override
  String toString() => 'StoreKeyLostException(${reason.name})';
}

/// 安全存储里的库密钥
sealed class StoredKey {
  const StoredKey();

  static final _hex = RegExp(r'^[0-9a-f]{64}$');

  /// 认不出来的当作没有（照旧删库、新建）
  static StoredKey? parse(String? raw) {
    if (raw == null) return null;
    if (_hex.hasMatch(raw)) return PlainKey(raw);
    final parts = raw.split(':');
    if (parts.length == 3 && parts[0] == 'k1') {
      try {
        return WrappedKey(SealedKey(base64.decode(parts[1]), base64.decode(parts[2])));
      } on FormatException {
        return null;
      }
    }
    return null;
  }
}

final class PlainKey extends StoredKey {
  const PlainKey(this.hex);

  final String hex;
}

final class WrappedKey extends StoredKey {
  const WrappedKey(this.sealed);

  final SealedKey sealed;

  String encode() => 'k1:${base64.encode(sealed.iv)}:${base64.encode(sealed.ciphertext)}';
}

/// 设置里这一项现在的情况
enum UnlockedOnlyState {
  /// 开着，起作用
  on,

  /// 关了
  off,

  /// 开着，但手机没设锁屏密码：不起作用
  noLockScreen,
}

/// 会话令牌这几样机密的包法（instance_store.dart 的 [SecretSealer]）：和库密钥同一把 Keystore 密钥、同一个开关，
/// 同样的「锁着」「永久没了」的判断。不依赖 [StoreKeys]，建安全存储的时候就能带上
class KeystoreSecretSealer implements SecretSealer {
  KeystoreSecretSealer(this._store, this._keystore);

  final SecretStore _store;
  final DeviceKeystore _keystore;

  @override
  Future<bool> shouldSeal() async =>
      await _store.read(unlockedOnlySettingKey) != 'off' && (await _keystore.status()).secure;

  @override
  Future<String> seal(String value) async =>
      WrappedKey(await _keystore.wrap(Uint8List.fromList(utf8.encode(value)))).encode();

  @override
  Future<String?> open(String sealed) async {
    final stored = StoredKey.parse(sealed);
    if (stored is! WrappedKey) return null;
    try {
      return utf8.decode(await _keystore.unwrap(stored.sealed));
    } on DeviceKeyException catch (error) {
      if (error.error.isPermanent) return null;
      final secure = (await _keystore.status()).secure;
      if (error.error == DeviceKeyError.locked && secure) throw const StoreLockedException();
      // 没有锁屏密码了还解不开：不会有解锁的那一刻（同 StoreKeys._unwrap）
      if (!secure) return null;
      rethrow;
    }
  }
}

/// [StoreKeys.reconcile] 的结果
class ReconcileReport {
  const ReconcileReport({
    this.wrapped = const [],
    this.unwrapped = const [],
    this.lost = const [],
    this.tokensLost = const [],
  });

  /// 换成了包好的
  final List<String> wrapped;

  /// 换成了明文的
  final List<String> unwrapped;

  /// 包它的密钥没了、手里也没有开着的那一份：本地库下次打开时删掉重建
  final List<String> lost;

  /// 会话令牌这几样丢了（同样的原因）：删掉了，要重新登录
  final List<String> tokensLost;
}

class StoreKeys {
  StoreKeys({required this._store, required this._secrets, required this._keystore});

  final SecretStore _store;
  final InstanceSecretsStore _secrets;
  final DeviceKeystore _keystore;

  /// 开着的库正在用的密钥（[read] 带 hold 时记下，[release] 时丢掉）。包它的 Keystore 密钥被系统删掉了
  /// （Android 12 到 14 去掉锁屏密码时），开着的库还能靠这一份换成明文保住
  final _held = <String, String>{};

  DeviceKeystore get keystore => _keystore;

  /// 设置里这一项开没开（没设过算开着）
  Future<bool> setting() async => await _store.read(unlockedOnlySettingKey) != 'off';

  Future<void> saveSetting(bool on) => _store.write(unlockedOnlySettingKey, on ? 'on' : 'off');

  Future<UnlockedOnlyState> state() async {
    if (!await setting()) return UnlockedOnlyState.off;
    return (await _keystore.status()).secure ? UnlockedOnlyState.on : UnlockedOnlyState.noLockScreen;
  }

  /// 库密钥现在该不该包起来
  Future<bool> shouldWrap() async => await state() == UnlockedOnlyState.on;

  /// 安全存储里有没有实例 [id] 的库密钥（不管能不能解开）
  Future<bool> exists(String id) async => StoredKey.parse(await _secrets.readDatabaseKey(id)) != null;

  /// 读出实例 [id] 的库密钥（十六进制）。没有时为 null。手机锁着抛 [StoreLockedException]；
  /// 包它的密钥永久失效了抛 [StoreKeyLostException]。[hold]：记下给开着的库用（见 [_held]）
  Future<String?> read(String id, {bool hold = false}) async {
    final hex = switch (StoredKey.parse(await _secrets.readDatabaseKey(id))) {
      null => null,
      PlainKey(:final hex) => hex,
      WrappedKey(:final sealed) => await _unwrap(sealed),
    };
    if (hold && hex != null) _held[id] = hex;
    return hex;
  }

  /// 库关了：不再留着它的密钥
  void release(String id) => _held.remove(id);

  Future<String> _unwrap(SealedKey sealed) async {
    try {
      // 平台通道送回来的字节是只读的视图，清不了零（插件那边的那份已经清了）
      return _toHex(await _keystore.unwrap(sealed));
    } on DeviceKeyException catch (error) {
      if (error.error.isPermanent) throw StoreKeyLostException(error.error);
      // 「锁着」只在设了锁屏密码时才可能：没有锁屏密码时系统也这样报（Android 12 实测，包它的那把已经换了），
      // 等下去不会有解锁的那一刻，和下面一样按失效处理
      if (error.error == DeviceKeyError.locked && (await _keystore.status()).secure) throw const StoreLockedException();
      // 手机已经没有锁屏密码、却还是解不开：不会有「解锁了就好」的那一刻，等下去本地库永远打不开，按失效处理。
      // Android 10 上锁着屏时去掉锁屏密码（比如设备管理）会这样：密钥还在，但再也用不了（15 第 4.7 节末尾的表）
      if (!(await _keystore.status()).secure) throw StoreKeyLostException(error.error);
      rethrow;
    }
  }

  /// 存实例 [id] 的新库密钥，用现在该用的形式。包不上（手机正好锁上了之类）时先存明文，下次 [reconcile] 再包
  Future<void> write(String id, String hex) async {
    if (await shouldWrap()) {
      try {
        await _secrets.writeDatabaseKey(id, await _wrap(hex));
        return;
      } on DeviceKeyException {
        // 落到下面存明文
      }
    }
    await _secrets.writeDatabaseKey(id, hex);
  }

  Future<String> _wrap(String hex) async => WrappedKey(await _keystore.wrap(_fromHex(hex))).encode();

  /// 把实例 [ids] 的库密钥都换成现在该用的形式（启动、回到前台、改了设置时）。手机锁着时什么都不做。
  /// 包它的密钥没了的：开着的库用记下的那一份换成明文，别的记进 [ReconcileReport.lost]
  Future<ReconcileReport> reconcile(Iterable<String> ids) async {
    final status = await _keystore.status();
    if (status.locked) return const ReconcileReport();
    final wrap = await shouldWrap();
    final wrapped = <String>[];
    final unwrapped = <String>[];
    final lost = <String>[];
    final tokensLost = <String>[];
    ReconcileReport report() =>
        ReconcileReport(wrapped: wrapped, unwrapped: unwrapped, lost: lost, tokensLost: tokensLost);
    for (final id in ids) {
      // 会话令牌这几样跟着库密钥一起换（2026-12-08 安全自查）
      try {
        if (await _secrets.reconcileSecrets(id, seal: wrap)) tokensLost.add(id);
      } on StoreLockedException {
        return report();
      } on DeviceKeyException {
        // 这一个换不了，下次再试
      }
      final stored = StoredKey.parse(await _secrets.readDatabaseKey(id));
      try {
        switch (stored) {
          case PlainKey(:final hex) when wrap:
            await _secrets.writeDatabaseKey(id, await _wrap(hex));
            wrapped.add(id);
          case WrappedKey(:final sealed) when !wrap:
            String hex;
            try {
              hex = await _unwrap(sealed);
            } on StoreKeyLostException {
              final held = _held[id];
              if (held == null) {
                lost.add(id);
                continue;
              }
              hex = held;
            }
            await _secrets.writeDatabaseKey(id, hex);
            unwrapped.add(id);
          case WrappedKey(:final sealed) when wrap && _held.containsKey(id):
            // 开着的库：包它的密钥还在不在（Android 12 到 14 去掉、再设上锁屏密码之后就不在了），不在就用记下的那一份重新包
            try {
              await _unwrap(sealed);
            } on StoreKeyLostException {
              await _secrets.writeDatabaseKey(id, await _wrap(_held[id]!));
              wrapped.add(id);
            }
          default:
            break;
        }
      } on StoreLockedException {
        // 正好锁上了：下次再换
        return report();
      } on DeviceKeyException {
        // 这一个换不了（Keystore 出错），下次再试
      }
    }
    return report();
  }

  static String _toHex(List<int> bytes) => [for (final b in bytes) b.toRadixString(16).padLeft(2, '0')].join();

  static Uint8List _fromHex(String hex) =>
      Uint8List.fromList([for (var i = 0; i < hex.length; i += 2) int.parse(hex.substring(i, i + 2), radix: 16)]);
}
