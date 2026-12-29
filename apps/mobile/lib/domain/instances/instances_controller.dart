// 登记的实例和当前实例（docs/15-mobile-client.md 第 3.2 节）：添加（登录成功之后才算添加）、切换、移除、标记要重新登录。
import 'dart:async';

import 'package:clock/clock.dart';
import 'package:cupertino_ui/cupertino_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:riverpod_annotation/riverpod_annotation.dart';
import 'package:sn_crypto/sn_crypto.dart' as sc;
import 'package:sn_store/sn_store.dart';

import '../../core/platform/device_name.dart';
import '../../core/platform/otp_platform.dart';
import '../../core/platform/vault_key.dart';
import '../../data/instances/instance_store.dart';
import '../../data/store/store_keys.dart';
import '../sync/local_data.dart' show deviceKeystoreProvider;
import '../sync/sync_controller.dart';
import '../auth/master_password_digest.dart';
import '../otp/otp_device.dart';
import '../vault/vault_device.dart';
import 'connect_service.dart';

part 'instances_controller.g.dart';

/// 清单和实例目录所在的地方。main 里按 App 的私有目录覆盖，测试里用临时目录
@Riverpod(keepAlive: true)
InstanceRegistry instanceRegistry(Ref ref) => throw UnimplementedError('override in main');

/// 启动时（runApp 之前）读好的清单：首屏就知道去连接页还是首页，不闪一下
@Riverpod(keepAlive: true)
InstancesSnapshot initialInstances(Ref ref) => const InstancesSnapshot();

/// 系统的安全存储。部件测试里换成内存里的
@Riverpod(keepAlive: true)
SecretStore secretStore(Ref ref) => SystemSecretStore();

@Riverpod(keepAlive: true)
InstanceSecretsStore instanceSecrets(Ref ref) => InstanceSecretsStore(
  ref.watch(secretStoreProvider),
  // 会话令牌这几样和库密钥一样只在手机解锁时解得开（D44，store_keys.dart）
  sealer: KeystoreSecretSealer(ref.watch(secretStoreProvider), ref.watch(deviceKeystoreProvider)),
);

/// App 内置的编辑器 schema 版本（编辑器离线包的清单），main 里读好覆盖
@Riverpod(keepAlive: true)
int bundledEditorSchema(Ref ref) => 0;

@Riverpod(keepAlive: true)
Future<String> deviceName(Ref ref) => readDeviceName();

Future<sc.SnCrypto>? _crypto;

@Riverpod(keepAlive: true)
ConnectService connectService(Ref ref) => ConnectService(
  deriveLoginAuth: (password, salt, kdf) async =>
      (await (_crypto ??= sc.SnCrypto.init())).deriveLoginAuth(password, salt, kdf),
  bundledEditorSchema: ref.watch(bundledEditorSchemaProvider),
);

@Riverpod(keepAlive: true)
class Instances extends _$Instances {
  @override
  InstancesSnapshot build() => ref.watch(initialInstancesProvider);

  InstanceRegistry get _registry => ref.read(instanceRegistryProvider);
  InstanceSecretsStore get _secrets => ref.read(instanceSecretsProvider);
  MasterPasswordMemo get _passwordMemo => ref.read(masterPasswordMemoProvider);

  Future<void> _commit(InstancesSnapshot next) async {
    await _registry.save(next);
    state = next;
  }

  /// 登录成功：记下机密、建好实例目录、写进清单，设为当前实例
  Future<void> saveLogin(LoginOk login, {AccessToken? access}) async {
    final id = login.meta.instanceId!;
    await _secrets.save(
      id,
      InstanceSecrets(sessionToken: login.sessionToken, deviceToken: login.deviceToken, kdf: login.kdf, access: access),
    );
    await _registry.createInstanceDir(id);
    final record =
        (state.byId(id) ??
                InstanceRecord(id: id, origin: login.origin, title: login.meta.title, addedAt: DateTime.now().toUtc()))
            .copyWith(
              origin: login.origin,
              title: login.meta.title,
              language: login.language,
              preferences: login.preferences,
              editorSchema: login.meta.editorSchemaVersion,
              needsLogin: false,
              clearLapsed: true,
            );
    _passwordMemo.remember(id, login.passwordDigest);
    await _commit(state.upsert(record));
  }

  /// 实例的规范地址换了（同步时收到 421）：以后都用新的地址
  Future<void> updateOrigin(String id, String origin) async {
    final record = state.byId(id);
    if (record == null || record.origin == origin) return;
    await _commit(state.replace(record.copyWith(origin: origin)));
  }

  /// 同步时读到了服务器上的偏好（标题、界面语言、排序方式、默认笔记类型）：有变化时记下
  Future<void> updatePreferences(String id, {String? title, String? language, LibraryPreferences? preferences}) async {
    final record = state.byId(id);
    if (record == null) return;
    final next = record.copyWith(
      title: title == null || title.isEmpty ? null : title,
      language: language,
      preferences: preferences,
    );
    if (next.title == record.title && next.language == record.language && next.preferences == record.preferences) {
      return;
    }
    await _commit(state.replace(next));
  }

  /// 切换当前实例。界面先显示它本地的数据，再同步
  Future<void> switchTo(String id) async {
    if (state.byId(id) == null || state.currentId == id) return;
    _passwordMemo.clear();
    await _commit(state.withCurrent(id));
  }

  /// 会话失效（带着令牌的请求收到 401）：删掉会话令牌，本地数据和待推送的改动都留着，等用户重新登录，
  /// 最多留 [lapsedKeep]（D46，过了期限由 [purgeLapsed] 清掉）。
  /// 指纹解锁私密笔记本的凭据登记在这个会话上，跟着作废：数据块和 Keystore 里的密钥一起删掉，重新登录后再打开
  Future<void> markNeedsLogin(String id) async {
    final record = state.byId(id);
    if (record == null || record.needsLogin) return;
    _passwordMemo.drop(id);
    await _secrets.dropSession(id);
    await dropVaultDevice(_secrets, ref.read(vaultKeyPlatformProvider), id);
    await _commit(state.replace(record.copyWith(needsLogin: true, lapsedAt: clock.now().toUtc())));
  }

  /// 会话失效满 [lapsedKeep] 还没重新登录的实例（2026-12-15 定的 B，和 Web 一样 7 天）：删掉它的本地库，
  /// 连同没推上去的改动（私密笔记本的也一样）。实例留在清单里、仍要重新登录，登录后从头同步。
  /// 打开 App、回到前台时查一次（app.dart）
  Future<void> purgeLapsed() => _purging ??= _purgeLapsed().whenComplete(() => _purging = null);

  /// 启动和回到前台可能前后脚各调一次：同一时刻只做一遍
  Future<void>? _purging;

  Future<void> _purgeLapsed() async {
    final now = clock.now();
    for (final id in [for (final record in state.records) record.id]) {
      final record = state.byId(id);
      final since = record?.lapsedAt;
      if (record == null || !record.needsLogin || since == null || now.difference(since) < lapsedKeep) continue;
      // 和登出一样：不等库关完（见 forget），删掉库文件和密钥，再开一个空的
      unawaited(ref.read(storeHubProvider).close(id));
      await ref.read(storeEraserProvider)(id);
      await _commit(state.replace(record.copyWith(clearLapsed: true)));
      if (id == state.currentId) ref.read(storeGenerationProvider.notifier).bump();
    }
  }

  /// 移除实例的第一步：在服务端吊销这台设备的会话。返回成功与否；没有会话令牌（已经失效了）算成功。
  /// 连不上时界面先提示去 Web 的设置里移除这台设备，再调 [forget]
  Future<bool> revokeSession(String id) async {
    final record = state.byId(id);
    if (record == null) return true;
    final secrets = await _secrets.load(id);
    final token = secrets.sessionToken;
    if (token == null) return true;
    return ref.read(connectServiceProvider).logout(origin: record.origin, token: token, access: secrets.access);
  }

  /// 登出或移除这个实例会丢掉几项没上传的改动（笔记和验证码器）。库打不开（手机锁着、密钥失效）时当作 0，不拦着
  Future<int> unsyncedCount(String id) async {
    try {
      return await (await ref.read(storeHubProvider).open(id)).unsyncedCount();
    } catch (error) {
      debugPrint('SecureNote: cannot count unsynced changes: ${error.runtimeType}');
      return 0;
    }
  }

  /// 登出（设置页）：吊销这台设备的会话，删掉本地库（连同没推上去的改动，和 Web 登出时清掉本机草稿一样），
  /// 实例留在清单里、标成要重新登录，重新登录后从头同步。返回服务端那边吊销成功没有：
  /// 连不上时界面提示去 Web 的设置里移除这台设备
  Future<bool> logout(String id) async {
    final record = state.byId(id);
    if (record == null) return true;
    _passwordMemo.drop(id);
    final revoked = await revokeSession(id);
    // 和移除实例一样不等库关完（见 forget）
    unawaited(ref.read(storeHubProvider).close(id));
    await ref.read(storeEraserProvider)(id);
    await _secrets.dropSession(id);
    await dropVaultDevice(_secrets, ref.read(vaultKeyPlatformProvider), id);
    await _commit(state.replace(record.copyWith(needsLogin: true, clearLapsed: true)));
    // 库已经关了、删了：重新打开（新建一个空的）
    ref.read(storeGenerationProvider.notifier).bump();
    return revoked;
  }

  /// 移除实例的第二步：删掉它的机密、本地目录和清单里的那一条。移除的是当前实例时换成剩下的第一个
  Future<void> forget(String id) async {
    if (state.byId(id) == null) return;
    _passwordMemo.drop(id);
    // 关掉它的本地库，但不等关完：drift 关库时要等库上所有的监听收到「结束」，而 Riverpod 会暂停看不见的页面上的监听
    // （实例列表盖住的首页），等下去就卡住了。删掉打开着的库文件没问题（Android 上文件删了，已经打开的连接照样能用到关闭；
    // 后台同步也可能正开着它）
    unawaited(ref.read(storeHubProvider).close(id));
    // 机密里包括指纹解锁的数据块；Keystore 里的密钥另外删
    await _secrets.clear(id);
    await dropVaultDevice(_secrets, ref.read(vaultKeyPlatformProvider), id);
    // 验证码器的设备槽在机密里删掉了，Keystore 里的密钥另外删
    await dropOtpDevice(_secrets, ref.read(otpPlatformProvider), id);
    await _registry.deleteInstanceDir(id);
    await _commit(state.without(id));
  }
}

/// 当前实例在服务器上的界面语言。没有当前实例、或者还不知道时为 null，界面跟系统
@riverpod
Locale? instanceLocale(Ref ref) => switch (ref.watch(instancesProvider.select((s) => s.current?.language))) {
  'zh-CN' => const Locale('zh'),
  'en' => const Locale('en'),
  _ => null,
};
