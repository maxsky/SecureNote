// 私密笔记本的解锁状态（M11，docs/15-mobile-client.md 第 6.1、6.2 节，照 Web 的 vault-controller.ts）。
//
//   unknown ──读状态──▶ absent ──创建──▶ unlocked
//                  └──▶ locked ──解锁──▶ unlocked ──上锁──▶ locked
//
// Vault Key 只在内存里（[VaultHandle]），上锁时清零。解锁要过两道门：服务端的解锁态（POST /vault/unlock），
// 和手里的 Vault Key。用二级密码、恢复密钥解锁要联网；解锁之后断网照样能读能写（本地库里是密文，写的时候先加密）。
//
// 指纹解锁（阶段 5，第 6.1 节，vault_device.dart）：打开时把 Vault Key 和一个随机的设备解锁凭据用 Keystore 里要求指纹的
// 密钥加密存在本机，凭据登记到服务端。解锁时按指纹解开，Vault Key 当场能用，离线也行；凭据只在内存里，用它换服务端的
// 解锁态（POST /vault/unlock/device），服务端的解锁态过期（比如断网超过 15 分钟）之后也用它悄悄续上。服务端不认凭据了
// （在别处关掉了、私密笔记本重建过）就上锁、删掉数据块，改用二级密码。
//
// 上锁的顺序（第 6.2 节）：
//   1. 开着的私密笔记页把编辑器里的改动加密写进本地库，清空编辑器（[registerSettle] 登记的）；
//   2. 显示过私密笔记的编辑页换空白页、清 WebView 的缓存和网页存储，回环服务停掉再起、换令牌；删掉交给别的 App 打开时
//      解密出的文件和加密前的暂存（[VaultLockHooks]，编辑页和附件各自登记的）；
//   3. Vault Key 和 DEK 清零，解密出来的列表、搜索结果随之丢掉（依赖 [VaultHandle] 的都重建成空的）；
//   4. 告诉服务端上锁（尽力而为；服务端已经上锁、会话结束时不用）；
//   5. 私密笔记本的页面回到解锁那一层（路由的重定向看这里的状态）。
//
// 自动上锁（和 Web 不一样，D43）：离开前台超过设定的时长（默认 1 分钟），息屏（阶段 7，平台那边发来通知），
// 解锁满 8 小时。前台闲置不锁。App 自己打开的系统界面（选文件、系统的保存位置）开着时不算离开，但最长也只等 15 分钟。
// 普通区和私密笔记本之间移动的时候（阶段 8，[VaultSession.keepUnlocked]），离开和满 8 小时都等做完再判断。
import 'dart:async';
import 'dart:typed_data';

import 'package:clock/clock.dart';
import 'package:flutter/widgets.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:riverpod_annotation/riverpod_annotation.dart';
import 'package:sn_api/sn_api.dart';
import 'package:sn_crypto/sn_crypto.dart' as sc;
import 'package:sn_crypto/vault_items.dart';
import 'package:sn_store/sn_store.dart';

import '../../core/platform/vault_key.dart';
import '../../core/platform/window_guard.dart';
import '../../core/theme/theme_providers.dart';
import '../auth/master_password_digest.dart';
import '../auth/reauth.dart';
import '../instances/instance_api.dart';
import '../instances/instances_controller.dart';
import '../lock/app_lock.dart';
import '../sync/sync_controller.dart';
import 'vault_device.dart';
import 'vault_setup.dart';

part 'vault_session.g.dart';

enum VaultPhase {
  /// 还没读过状态（或者读不到，也不知道有没有）
  unknown,

  /// 还没有创建
  absent,

  /// 创建了，手里没有 Vault Key
  locked,

  /// 手里有 Vault Key
  unlocked,
}

/// 为什么上了锁。解锁页上写出来
enum VaultLockReason {
  /// 按了「上锁」
  manual,

  /// 离开 App 超过设定的时长
  background,

  /// 息屏了（第 6.2 节：息屏立即上锁）
  screenOff,

  /// 解锁满 8 小时
  expired,

  /// 服务端的解锁态没有了（过期、在别处上了锁）
  server,

  /// 会话结束了（要重新登录、切换了实例）
  session,
}

/// 解锁进行到哪一步，按钮上显示
enum UnlockStage { deriving, verifying, decrypting }

/// 本机发现的问题（不是接口返回的错误）
enum VaultFailure {
  /// 私密笔记本还没有创建（或者刚在别处删了）
  absent,

  /// 服务端认了认证值，给的密钥槽却解不开：坏了，或者被换过
  keyslotUnreadable,

  /// 服务端给的派生参数低于下限（可能被篡改过），没有派生
  weakKdf,

  /// 这个版本算不了服务端给的派生参数
  unsupportedKdf,

  /// 要先解锁（或者算到一半上了锁）
  locked,

  /// 私密笔记本在别处重建过，手里的钥匙不是现在这一把了
  rebuilt,

  /// 新的二级密码和主密码相同
  sameAsMaster,
}

class VaultException implements Exception {
  const VaultException(this.failure);

  final VaultFailure failure;

  @override
  String toString() => 'VaultException(${failure.name})';
}

/// 解锁期间的一套东西：Vault Key、解开过的 DEK、读和写，用指纹解锁时还有设备解锁凭据。上锁时 [dispose]
class VaultHandle {
  VaultHandle({
    required this.db,
    required this.keyring,
    required this.cipher,
    required this.reader,
    required this.library,
    Uint8List? credential,
  }) : unlockedAt = clock.now(),
       _credential = credential == null ? null : Uint8List.fromList(credential);

  final StoreDatabase db;
  final VaultKeyring keyring;
  final VaultCipher cipher;
  final VaultReader reader;
  final VaultLibrary library;
  final DateTime unlockedAt;
  Uint8List? _credential;

  /// 设备解锁凭据：用指纹解锁的、解锁之后打开了指纹解锁的才有。只在内存里，服务端的解锁态没了时用它续上
  Uint8List? get credential => _credential;

  bool get disposed => keyring.disposed;

  void attachCredential(Uint8List credential) {
    forgetCredential();
    _credential = Uint8List.fromList(credential);
  }

  void forgetCredential() {
    final credential = _credential;
    if (credential != null) credential.fillRange(0, credential.length, 0);
    _credential = null;
  }

  void dispose() {
    cipher.dispose();
    keyring.dispose();
    forgetCredential();
  }
}

@immutable
class VaultSessionState {
  const VaultSessionState({
    this.phase = VaultPhase.unknown,
    this.status,
    this.lockReason,
    this.loadError,
    this.handle,
    this.deviceUnlock,
    this.deviceProblem,
  });

  final VaultPhase phase;

  /// 服务端最近一次给的状态（盐、派生参数、创建时间）。离线、还没读到时为 null
  final VaultStatus? status;

  /// 最近一次上锁的原因。解锁之后清掉
  final VaultLockReason? lockReason;

  /// 读不到状态、也不知道有没有创建时的原因（[phase] 是 unknown）
  final Object? loadError;

  /// 解锁期间的一套东西，只在 [VaultPhase.unlocked] 时有
  final VaultHandle? handle;

  /// 这台手机上打开了指纹解锁（有当前实例的数据块）。还没读到时为 null
  final bool? deviceUnlock;

  /// 指纹解锁出了要告诉用户的问题（密钥失效了、服务端不认凭据了，数据块已经删掉）。解锁之后清掉
  final VaultDeviceProblem? deviceProblem;

  VaultSessionState copyWith({
    VaultPhase? phase,
    VaultStatus? status,
    VaultLockReason? lockReason,
    bool clearLockReason = false,
    Object? loadError,
    bool clearLoadError = false,
    VaultHandle? handle,
    bool clearHandle = false,
    bool? deviceUnlock,
    VaultDeviceProblem? deviceProblem,
    bool clearDeviceProblem = false,
  }) => VaultSessionState(
    phase: phase ?? this.phase,
    status: status ?? this.status,
    lockReason: clearLockReason ? null : lockReason ?? this.lockReason,
    loadError: clearLoadError ? null : loadError ?? this.loadError,
    handle: clearHandle ? null : handle ?? this.handle,
    deviceUnlock: deviceUnlock ?? this.deviceUnlock,
    deviceProblem: clearDeviceProblem ? null : deviceProblem ?? this.deviceProblem,
  );
}

/// libsodium。第一次用时加载
@Riverpod(keepAlive: true)
Future<sc.SnCrypto> snCrypto(Ref ref) => sc.SnCrypto.init();

/// 上锁时、钥匙清零之前要做的清理（第 6.2 节）：编辑页的 WebView 和回环服务（editor_providers.dart）、交给别的 App
/// 打开时解密出的文件和加密前的暂存（vault_attachments.dart）。由它们各自登记，这里不认识它们
class VaultLockHooks {
  final _hooks = <Future<void> Function()>{};

  /// 登记一项。返回注销用的函数
  void Function() add(Future<void> Function() hook) {
    _hooks.add(hook);
    return () => _hooks.remove(hook);
  }

  /// 按登记的顺序做一遍。出错、超时的不影响后面的
  Future<void> run() async {
    for (final hook in _hooks.toList()) {
      try {
        await hook().timeout(const Duration(seconds: 5));
      } catch (_) {}
    }
  }
}

@Riverpod(keepAlive: true)
VaultLockHooks vaultLockHooks(Ref ref) => VaultLockHooks();

/// 二级密码的派生（Argon2id，在另一个 isolate 里）。部件测试里换成快的
@Riverpod(keepAlive: true)
VaultPasswordDeriver vaultPasswordDeriver(Ref ref) =>
    (password, salt, kdf) async =>
        (await ref.read(snCryptoProvider.future)).deriveVaultPasswordKeys(password, salt, kdf);

/// 离开 App 多久（秒）私密笔记本就上锁：立即、1、5、15 分钟，默认 1 分钟。设置 · 私密笔记本里改，存在这台手机上
@Riverpod(keepAlive: true)
class VaultLockAfter extends _$VaultLockAfter {
  @override
  int build() => ref.watch(initialAppSettingsProvider).vaultLockAfter;

  Future<void> set(int seconds) async {
    state = seconds;
    final store = ref.read(appSettingsStoreProvider);
    if (store == null) return;
    await store.save((await store.load()).copyWith(vaultLockAfter: seconds));
  }
}

/// 这台手机能不能用指纹解锁（设置页看）。回到 App 时重新查：可能刚去系统设置里录了指纹
@riverpod
Future<BiometricAvailability> biometricAvailability(Ref ref) async {
  try {
    return await ref.read(vaultKeyPlatformProvider).availability();
  } catch (_) {
    return BiometricAvailability.unavailable;
  }
}

/// 解不开的文件夹显示的名称（按界面语言；App 的界面语言跟实例在服务器上的偏好）
String brokenFolderNameFor(String? language) => language == 'en' ? '(undecryptable folder)' : '（无法解密的文件夹）';

@Riverpod(keepAlive: true)
class VaultSession extends _$VaultSession {
  /// 解锁满这么久就上锁，和服务端的上限一样
  static const maxUnlocked = Duration(hours: 8);

  /// App 自己打开的系统界面开着时，最长等这么久
  static const flowLimit = Duration(minutes: 15);

  final _settles = <Future<void> Function()>{};

  /// 和 state.handle 一样；销毁时（切换实例）不能再读 state，用它
  VaultHandle? _live;
  Future<void>? _locking;
  Timer? _away;
  Timer? _expiry;
  DateTime? _hiddenAt;
  AppLifecycleListener? _lifecycle;

  /// 正在用指纹解锁（指纹框开着）
  Future<void>? _deviceUnlocking;

  /// 正在用凭据续服务端的解锁态
  Future<void>? _renewing;

  /// 上一次续上的时间：刚续过服务端又说没有解锁态，就不再续，上锁
  DateTime? _renewedAt;

  /// 正在打开指纹解锁：这期间服务端的 device_unlock 可能还没变，不拿它判断数据块有没有用
  bool _enablingDevice = false;

  /// 正在做的、要一直用到钥匙的操作（[keepUnlocked]）
  int _holds = 0;

  /// 息屏的次数；解锁开始时的次数。解锁的这一会儿（派生密钥、等服务端）息屏了，解开之后马上锁上
  int _screenOffs = 0;
  int? _unlockFrom;

  /// 该自动弹一次指纹框了（解锁页看得见时取走，[takeDevicePrompt]）：刚启动、上了锁（手动的除外：人刚锁上）、
  /// 从首页点进私密笔记本、切回开着它的「笔记」标签、点了「去解锁」、从后台回到 App
  bool _promptPending = true;

  /// 刚用恢复密钥解锁，该问一次要不要设新的二级密码（私密页取走，[takePasswordResetOffer]）
  bool _resetOffer = false;

  @override
  VaultSessionState build() {
    final currentId = ref.watch(instancesProvider.select((s) => s.currentId));
    // 会话失效（要重新登录）：和 Web 一样上锁，先把开着的笔记存好。指纹解锁的数据块跟着会话（标记要重新登录、登出时
    // 删掉了），重新读一次
    ref.listen(instancesProvider.select((s) => s.current?.needsLogin ?? false), (_, needsLogin) {
      if (needsLogin) unawaited(lock(VaultLockReason.session));
      unawaited(_loadDevice());
    });
    _lifecycle ??= AppLifecycleListener(onHide: _hidden, onShow: _shown);
    // 息屏立即上锁（第 6.2 节）
    final screenOff = ref.read(windowPlatformProvider).screenOff.listen((_) {
      _screenOffs++;
      if (state.handle != null) unawaited(lock(VaultLockReason.screenOff));
    });
    ref.onDispose(() {
      unawaited(screenOff.cancel());
      // 切换了实例：上一个实例的钥匙不留着（这时没有开着的私密笔记页：笔记页盖在标签上面，切换实例要先离开它）
      _stopTimers();
      _live?.dispose();
      _live = null;
      _lifecycle?.dispose();
      _lifecycle = null;
    });
    if (currentId != null) Future.microtask(_loadDevice);
    _promptPending = true;
    _resetOffer = false;
    return const VaultSessionState();
  }

  VaultHandle? get handle => state.handle;

  /// 正在上锁就等它做完（回到前台时私密页面的遮罩等上锁的判断做完再揭开）
  Future<void> get settled => _locking ?? Future<void>.value();

  /// 登记开着的私密笔记页的「上锁前存好、清空编辑器」。返回注销用的函数
  void Function() registerSettle(Future<void> Function() settle) {
    _settles.add(settle);
    return () => _settles.remove(settle);
  }

  InstanceApiCall get _api => ref.read(instanceApiProvider);

  /// [handle] 还是现在这一套（没有上锁、没有换实例）
  bool _current(VaultHandle handle) => ref.mounted && identical(state.handle, handle);

  /// 清零。只读的（平台通道交回来的缓冲区）清不了，跳过
  static void _wipe(Uint8List bytes) {
    try {
      bytes.fillRange(0, bytes.length, 0);
    } on UnsupportedError {
      // 只读
    }
  }

  /// Vault Key 的一份副本：接下来要算好几秒（派生、按指纹），其间上锁的话原件会被清零。用完清零
  Uint8List _borrowVaultKey(VaultHandle handle) {
    try {
      return handle.keyring.exportVaultKey();
    } on StateError {
      throw const VaultException(VaultFailure.locked);
    }
  }

  // ---------------------------------------------------------------- 状态

  /// 向服务端读一次状态：有没有创建、盐和派生参数。连不上时看本地：本地有私密笔记本的数据就是上着锁
  Future<void> refresh() async {
    try {
      _apply(await _api((api) => api.vault.getVault()));
    } catch (error) {
      if (state.phase != VaultPhase.unknown) return;
      final db = await ref.read(currentStoreProvider.future);
      final known = db != null && (await db.readState()).vaultVkId != null;
      state = known ? state.copyWith(phase: VaultPhase.locked, clearLoadError: true) : state.copyWith(loadError: error);
    }
  }

  void _apply(VaultStatus status) {
    if (!status.exists || status.params == null) {
      // 手里有钥匙而服务端说不存在（刚在别处删了）：不留着一把对不上的钥匙
      _discard();
      state = VaultSessionState(phase: VaultPhase.absent, status: status, deviceUnlock: state.deviceUnlock);
    } else {
      state = state.copyWith(
        phase: state.handle != null ? VaultPhase.unlocked : VaultPhase.locked,
        status: status,
        clearLoadError: true,
      );
    }
    unawaited(_reconcileDevice(status));
  }

  Future<VaultParams> _currentParams() async {
    final status = await _api((api) => api.vault.getVault());
    _apply(status);
    final params = status.params;
    if (!status.exists || params == null) throw const VaultException(VaultFailure.absent);
    return params;
  }

  static sc.KdfParams _kdfOf(KdfParams kdf) {
    final params = sc.KdfParams.fromJson(kdf.toJson());
    try {
      params.check();
    } on sc.KdfError catch (error) {
      throw VaultException(error.weak ? VaultFailure.weakKdf : VaultFailure.unsupportedKdf);
    }
    return params;
  }

  // ---------------------------------------------------------------- 解锁

  /// 用二级密码解锁（要联网）。密码不对时接口返回 401，被锁定时 423 locked_out，都原样抛出
  Future<void> unlockWithPassword(String password, {void Function(UnlockStage stage)? onStage}) async {
    _unlockFrom = _screenOffs;
    final params = await _currentParams();
    // 参数来自服务端。低于下限时拒绝：恶意的服务端可以用弱参数换取容易离线破解的认证值
    final kdf = _kdfOf(params.kdf);
    onStage?.call(UnlockStage.deriving);
    final keys = await ref.read(vaultPasswordDeriverProvider)(password, params.kdfSalt, kdf);
    try {
      onStage?.call(UnlockStage.verifying);
      final grant = await _api(
        (api) => api.vault.unlockVault(
          body: VaultUnlockRequest(method: VaultUnlockRequestMethod.password, auth: keys.auth),
        ),
      );
      onStage?.call(UnlockStage.decrypting);
      await _openWith(keys.kek, grant);
    } finally {
      keys.kek.fillRange(0, keys.kek.length, 0);
    }
  }

  /// 用恢复密钥解锁（要联网）。写错了（字符、长度、校验和）时抛出 InvalidRecoveryKeyError，不发请求
  Future<void> unlockWithRecoveryKey(String text, {void Function(UnlockStage stage)? onStage}) async {
    _unlockFrom = _screenOffs;
    final secret = sc.parseRecoveryKey(text);
    try {
      await _currentParams();
      final crypto = await ref.read(snCryptoProvider.future);
      final keys = crypto.deriveRecoveryKeys(secret);
      try {
        onStage?.call(UnlockStage.verifying);
        final grant = await _api(
          (api) => api.vault.unlockVault(
            body: VaultUnlockRequest(method: VaultUnlockRequestMethod.recovery, auth: keys.auth),
          ),
        );
        onStage?.call(UnlockStage.decrypting);
        await _openWith(keys.kek, grant);
        // 解开之后马上又锁上了（解锁途中息屏）的不问
        _resetOffer = _locking == null && state.handle != null;
      } finally {
        keys.kek.fillRange(0, keys.kek.length, 0);
      }
    } finally {
      secret.fillRange(0, secret.length, 0);
    }
  }

  /// 刚用恢复密钥解锁：该问一次要不要设新的二级密码（取走这个标记，只问一次）
  bool takePasswordResetOffer() {
    final offer = _resetOffer;
    _resetOffer = false;
    return offer && state.handle != null;
  }

  /// 服务端说的 vk_id 和手里的钥匙不一样：私密笔记本在别处重建过，手里这把没用了，上锁
  void _checkSameVault(VaultHandle handle, VaultParams params) {
    if (params.vkId == handle.keyring.vkId) return;
    unawaited(lock(VaultLockReason.server));
    throw const VaultException(VaultFailure.rebuilt);
  }

  /// 用 KEK 解开服务端给的密钥槽，得到 Vault Key，进入解锁态
  Future<void> _openWith(Uint8List kek, VaultUnlock grant) async {
    final record = ref.read(instancesProvider).current;
    if (record == null) throw const NoSessionException();
    final crypto = await ref.read(snCryptoProvider.future);
    final Uint8List vaultKey;
    try {
      vaultKey = crypto.unwrapVaultKey(
        kek,
        sc.fromBase64Url(grant.keyslot.wrappedVk),
        instanceId: record.id,
        vkId: grant.vkId,
        slotId: grant.keyslot.id,
      );
    } on Object catch (error) {
      if (error is! sc.DecryptError && error is! FormatException) rethrow;
      // 服务端那边的解锁态不留着
      unawaited(_api((api) => api.vault.lockVault()).then((_) {}, onError: (_) {}));
      throw const VaultException(VaultFailure.keyslotUnreadable);
    }
    try {
      await _enter(vaultKey, grant.vkId);
    } finally {
      vaultKey.fillRange(0, vaultKey.length, 0);
    }
  }

  /// 手里有了 Vault Key：本地的私密数据对上这把钥匙（别处重建过就清掉），搭起读写，算解锁。
  /// [credential]：用指纹解锁时的设备解锁凭据；[syncNow] 为 false 时先不同步（指纹解锁要先换到服务端的解锁态）
  Future<VaultHandle> _enter(Uint8List vaultKey, String vkId, {Uint8List? credential, bool syncNow = true}) async {
    final record = ref.read(instancesProvider).current;
    final db = await ref.read(currentStoreProvider.future);
    if (record == null || db == null) throw const NoSessionException();
    final crypto = await ref.read(snCryptoProvider.future);
    // 解锁的这一会儿又解锁了一次（连点两下）：前一次的作废
    _discard();
    final keyring = VaultKeyring(crypto, instanceId: record.id, vkId: vkId, vaultKey: vaultKey);
    final cipher = VaultCipher(keyring);
    final sync = ref.read(syncControllerProvider.notifier);
    final cleared = await db.write(() => db.switchVaultKey(vkId, now: clock.now().millisecondsSinceEpoch));
    // 别处重建过、本地的私密数据清掉了：缓存里那些私密附件的密文也删掉（不用等）
    if (cleared != null && cleared.attachmentIds.isNotEmpty) {
      unawaited(
        AttachmentFiles(
          db,
          ref.read(instanceRegistryProvider).instanceDir(record.id),
        ).removeAll(cleared.attachmentIds).catchError((Object _) {}),
      );
    }
    final handle = VaultHandle(
      db: db,
      keyring: keyring,
      cipher: cipher,
      reader: VaultReader(db, cipher, brokenFolderName: brokenFolderNameFor(record.language)),
      library: VaultLibrary(db, cipher, onChange: sync.localChanged),
      credential: credential,
    );
    _live = handle;
    _renewedAt = null;
    state = state.copyWith(
      phase: VaultPhase.unlocked,
      handle: handle,
      clearLockReason: true,
      clearLoadError: true,
      clearDeviceProblem: true,
    );
    _expiry?.cancel();
    _expiry = Timer(maxUnlocked, () {
      // 正在移动（[keepUnlocked]）：做完再判断
      if (_holds == 0) unawaited(lock(VaultLockReason.expired));
    });
    // 解锁的这一会儿息屏了（第 6.2 节：息屏立即上锁）：解开之后马上锁上
    final from = _unlockFrom;
    _unlockFrom = null;
    if (from != null && from != _screenOffs) {
      unawaited(lock(VaultLockReason.screenOff));
      return handle;
    }
    // 用二级密码、恢复密钥解开的是另一把钥匙（别处重建过）：指纹解锁的数据块是旧的那把，没用了
    if (credential == null) unawaited(_dropStaleDevice(record.id, vkId));
    // 解锁之后马上同步一次私密流
    if (syncNow) unawaited(sync.syncNow());
    return handle;
  }

  // ---------------------------------------------------------------- 指纹解锁

  /// 读一下这台手机上有没有当前实例的指纹数据块
  Future<void> _loadDevice() async {
    if (!ref.mounted) return;
    final id = ref.read(instancesProvider).currentId;
    if (id == null) return;
    final blob = DeviceBlob.tryParse(await ref.read(instanceSecretsProvider).readVaultDevice(id));
    if (!ref.mounted || ref.read(instancesProvider).currentId != id) return;
    if (state.deviceUnlock != (blob != null)) state = state.copyWith(deviceUnlock: blob != null);
  }

  /// 服务端的状态和本机的数据块对一下：私密笔记本没了、重建过（vk_id 不一样）、服务端不认这个会话的凭据了
  /// （device_unlock 为 false），数据块就没用了，删掉。正在打开指纹解锁、指纹框开着时不动（那边自己会发现）
  Future<void> _reconcileDevice(VaultStatus status) async {
    if (!ref.mounted || _enablingDevice || _deviceUnlocking != null) return;
    final id = ref.read(instancesProvider).currentId;
    if (id == null) return;
    final blob = DeviceBlob.tryParse(await ref.read(instanceSecretsProvider).readVaultDevice(id));
    if (!ref.mounted || ref.read(instancesProvider).currentId != id || _enablingDevice || _deviceUnlocking != null) {
      return;
    }
    if (blob == null) {
      if (state.deviceUnlock != false) state = state.copyWith(deviceUnlock: false);
      return;
    }
    final params = status.params;
    final gone = !status.exists || params == null;
    final rebuilt = params != null && params.vkId != blob.vkId;
    // 解锁着的时候不看 device_unlock：可能正好在打开指纹解锁
    final forgotten = !status.deviceUnlock && state.handle == null;
    if (gone || rebuilt || forgotten) {
      await _forgetDevice(id, gone ? null : VaultDeviceProblem.revoked);
    } else if (state.deviceUnlock != true) {
      state = state.copyWith(deviceUnlock: true);
    }
  }

  Future<void> _dropStaleDevice(String id, String vkId) async {
    final blob = DeviceBlob.tryParse(await ref.read(instanceSecretsProvider).readVaultDevice(id));
    if (blob != null && blob.vkId != vkId) await _forgetDevice(id, null);
  }

  /// 删掉这台手机上的指纹解锁（数据块和密钥），记下要告诉用户的原因。[server]：顺带让服务端那份凭据作废（尽力而为）
  Future<void> _forgetDevice(String id, VaultDeviceProblem? problem, {bool server = false}) async {
    await dropVaultDevice(ref.read(instanceSecretsProvider), ref.read(vaultKeyPlatformProvider), id);
    if (server) unawaited(_api((api) => api.vault.forgetVaultDevice()).then((_) {}, onError: (_) {}));
    if (!ref.mounted || ref.read(instancesProvider).currentId != id) return;
    state.handle?.forgetCredential();
    state = state.copyWith(deviceUnlock: false, deviceProblem: problem, clearDeviceProblem: problem == null);
  }

  /// 从首页点进私密笔记本、切回开着它的「笔记」标签、点了「去解锁」：解锁页看得见时自动弹一次指纹框
  void requestDevicePrompt() => _promptPending = true;

  /// 解锁页看得见时问一下：该不该自动弹指纹框（取走这个标记）。开了指纹解锁、上着锁才弹
  bool takeDevicePrompt() {
    if (!_promptPending || _deviceUnlocking != null) return false;
    if (state.phase != VaultPhase.locked || state.deviceUnlock != true) return false;
    _promptPending = false;
    return true;
  }

  /// 用指纹解锁（不用联网）：弹系统的指纹框，Keystore 解开数据块，拿到 Vault Key 就进入解锁态；有网时再用凭据
  /// 换服务端的解锁态，换到了才同步私密流。出了问题抛 [VaultDeviceException]
  Future<void> unlockWithDevice(BiometricPromptText prompt) =>
      _deviceUnlocking ??= _unlockWithDevice(prompt).whenComplete(() => _deviceUnlocking = null);

  Future<void> _unlockWithDevice(BiometricPromptText prompt) async {
    _unlockFrom = _screenOffs;
    final record = ref.read(instancesProvider).current;
    if (record == null || record.needsLogin) throw const NoSessionException();
    final blob = DeviceBlob.tryParse(await ref.read(instanceSecretsProvider).readVaultDevice(record.id));
    if (blob == null) {
      state = state.copyWith(deviceUnlock: false);
      throw const VaultDeviceException(VaultDeviceProblem.notSetUp);
    }
    // 联网时读到的服务端的 vk_id 和数据块里的对不上：私密笔记本在别处重建过，这个数据块没用了
    final serverVkId = state.status?.params?.vkId;
    if (serverVkId != null && serverVkId != blob.vkId) {
      await _forgetDevice(record.id, VaultDeviceProblem.revoked);
      throw const VaultDeviceException(VaultDeviceProblem.revoked);
    }
    final platform = ref.read(vaultKeyPlatformProvider);
    final Uint8List opened;
    try {
      // 指纹框开着时不算离开 App
      opened = await ref
          .read(appLockProvider.notifier)
          .whileAway(() => platform.open(vaultKeyAlias(record.id), blob.sealed, prompt));
    } on VaultKeyException catch (error) {
      final problem = problemOf(error.error);
      // 密钥失效了（新增了指纹、去掉了锁屏密码）：数据块再也解不开，删掉；服务端那份凭据也没用了
      if (problem == VaultDeviceProblem.invalidated) await _forgetDevice(record.id, problem, server: true);
      throw VaultDeviceException(problem);
    }
    // 平台通道交回来的是消息的缓冲区，是只读的：复制一份来用，原来那份能清零就清零
    final plain = Uint8List.fromList(opened);
    _wipe(opened);
    final ({Uint8List vaultKey, Uint8List credential, String vkId}) secret;
    try {
      secret = DeviceSecret.decode(plain);
    } on FormatException {
      await _forgetDevice(record.id, VaultDeviceProblem.failed, server: true);
      throw const VaultDeviceException(VaultDeviceProblem.failed);
    } finally {
      plain.fillRange(0, plain.length, 0);
    }
    try {
      if (secret.vkId != blob.vkId) {
        await _forgetDevice(record.id, VaultDeviceProblem.failed, server: true);
        throw const VaultDeviceException(VaultDeviceProblem.failed);
      }
      // 指纹框开着的时候换了实例、会话失效了
      final now = ref.read(instancesProvider).current;
      if (now == null || now.id != record.id || now.needsLogin) throw const NoSessionException();
      final handle = await _enter(secret.vaultKey, secret.vkId, credential: secret.credential, syncNow: false);
      unawaited(_renew(handle));
    } finally {
      secret.vaultKey.fillRange(0, secret.vaultKey.length, 0);
      secret.credential.fillRange(0, secret.credential.length, 0);
    }
  }

  /// 用凭据换服务端的解锁态（指纹解锁之后、服务端的解锁态过期之后）。换到了就同步私密流；服务端不认凭据就上锁；
  /// 连不上时先离线用着，下次同步发现服务端没有解锁态时再续
  Future<void> _renew(VaultHandle handle) {
    if (_renewing case final renewing?) return renewing;
    final run = () async {
      final credential = handle.credential;
      if (credential == null || handle.disposed) return;
      try {
        final grant = await _api(
          (api) => api.vault.unlockVaultWithDevice(body: VaultDeviceRequest(credential: sc.toBase64Url(credential))),
        );
        if (!_current(handle)) return;
        if (grant.vkId != handle.keyring.vkId) {
          await _revoke(handle);
          return;
        }
        _renewedAt = clock.now();
        unawaited(ref.read(syncControllerProvider.notifier).syncNow());
      } on ApiException catch (error) {
        if (!_current(handle)) return;
        switch (error.code) {
          case 'invalid_credentials':
            await _revoke(handle);
          case 'not_found':
            // 私密笔记本被删了：读一次状态，丢掉钥匙
            await refresh();
        }
      } on NoSessionException {
        // 要重新登录：会话那边会上锁
      }
    }();
    _renewing = run.whenComplete(() => _renewing = null);
    return _renewing!;
  }

  /// 服务端不认这台手机的凭据了：删掉数据块，上锁，解锁页上说明
  Future<void> _revoke(VaultHandle handle) async {
    await _forgetDevice(handle.keyring.instanceId, VaultDeviceProblem.revoked);
    if (_current(handle)) await lock(VaultLockReason.server);
  }

  /// 要求服务端解锁态的请求：收到 423 时，有凭据的先续上再试一次；用二级密码解锁的照 Web 上锁
  Future<T> _whileServerUnlocked<T>(VaultHandle handle, Future<T> Function() call) async {
    try {
      return await call();
    } on ApiException catch (error) {
      if (error.code != 'vault_locked') rethrow;
      if (handle.credential != null && _current(handle)) {
        await _renew(handle);
        if (_current(handle)) return call();
      } else {
        serverLocked(handle);
      }
      rethrow;
    }
  }

  /// 打开指纹解锁（要解锁着）：生成凭据，先登记到服务端（服务端要求最近再次验证过主密码，要求时调 [reauth] 弹主密码框，
  /// 取消时抛 [ReauthCancelled]；2026-12-08 安全自查），再和 Vault Key 一起用要求指纹的密钥加密（按一次指纹），
  /// 最后存下数据块。先登记：问主密码在按指纹之前，不会按完指纹又被要求输密码。中途失败就整个作废。
  /// 出了问题抛 [VaultDeviceException]
  Future<void> enableDevice(BiometricPromptText prompt, {required Future<bool> Function() reauth}) async {
    final handle = state.handle;
    final record = ref.read(instancesProvider).current;
    if (handle == null || record == null) throw const VaultException(VaultFailure.locked);
    final platform = ref.read(vaultKeyPlatformProvider);
    switch (await platform.availability()) {
      case BiometricAvailability.unsupported:
        throw const VaultDeviceException(VaultDeviceProblem.unsupported);
      case BiometricAvailability.noneEnrolled:
        throw const VaultDeviceException(VaultDeviceProblem.noBiometrics);
      case BiometricAvailability.noHardware || BiometricAvailability.unavailable:
        throw const VaultDeviceException(VaultDeviceProblem.unavailable);
      case BiometricAvailability.ready:
        break;
    }
    final crypto = await ref.read(snCryptoProvider.future);
    final alias = vaultKeyAlias(record.id);
    final vkId = handle.keyring.vkId;
    final credential = crypto.generateKey();
    final vaultKey = _borrowVaultKey(handle);
    final Uint8List plain;
    try {
      plain = DeviceSecret.encode(vaultKey: vaultKey, credential: credential, vkId: vkId);
    } finally {
      vaultKey.fillRange(0, vaultKey.length, 0);
    }
    final secrets = ref.read(instanceSecretsProvider);
    var registered = false;
    _enablingDevice = true;
    try {
      await platform.create(alias);
      await _whileServerUnlocked(
        handle,
        () => withReauth(
          () => _api(
            (api) => api.vault.registerVaultDevice(body: VaultDeviceRequest(credential: sc.toBase64Url(credential))),
          ),
          reauth,
        ),
      );
      registered = true;
      // 输主密码的时候上了锁
      if (!_current(handle)) throw const VaultException(VaultFailure.locked);
      final sealed = await ref.read(appLockProvider.notifier).whileAway(() => platform.seal(alias, plain, prompt));
      // 按指纹的时候上了锁
      if (!_current(handle)) throw const VaultException(VaultFailure.locked);
      await secrets.writeVaultDevice(record.id, DeviceBlob(vkId: vkId, sealed: sealed).encode());
      if (!_current(handle)) throw const VaultException(VaultFailure.locked);
      handle.attachCredential(credential);
      state = state.copyWith(deviceUnlock: true, clearDeviceProblem: true);
    } catch (error) {
      // 中途失败：密钥、数据块、服务端登记的凭据都不留
      await dropVaultDevice(secrets, platform, record.id);
      if (registered) unawaited(_api((api) => api.vault.forgetVaultDevice()).then((_) {}, onError: (_) {}));
      if (error is VaultKeyException) throw VaultDeviceException(problemOf(error.error));
      rethrow;
    } finally {
      _enablingDevice = false;
      plain.fillRange(0, plain.length, 0);
      credential.fillRange(0, credential.length, 0);
    }
  }

  /// 关掉指纹解锁：删掉数据块和密钥，服务端的凭据作废（尽力而为：连不上时服务端那份没人拿得出凭据，也就用不了）
  Future<void> disableDevice() async {
    final record = ref.read(instancesProvider).current;
    if (record == null) return;
    await _forgetDevice(record.id, null);
    try {
      await _api((api) => api.vault.forgetVaultDevice());
    } catch (_) {}
  }

  // ---------------------------------------------------------------- 创建

  /// 新的二级密码不能和主密码相同：和主密码的摘要比。没有摘要（重启过）时不检查
  Future<void> _rejectMasterPassword(String instanceId, String password) async {
    final digest = ref.read(masterPasswordMemoProvider).of(instanceId);
    if (digest == null) return;
    if (await digest.matches(password, ref.read(connectServiceProvider).deriveLoginAuth)) {
      throw const VaultException(VaultFailure.sameAsMaster);
    }
  }

  /// 创建的第一步：在本机生成 Vault Key 和恢复密钥，派生认证值，加密两个密钥槽。什么都不提交。
  /// 和主密码相同时抛 [VaultFailure.sameAsMaster]
  Future<PreparedVault> prepareCreation(String password) async {
    final record = ref.read(instancesProvider).current;
    if (record == null) throw const NoSessionException();
    await _rejectMasterPassword(record.id, password);
    return prepareVault(
      crypto: await ref.read(snCryptoProvider.future),
      derive: ref.read(vaultPasswordDeriverProvider),
      instanceId: record.id,
      password: password,
    );
  }

  /// 创建的第二步：提交。服务端要求最近再次验证过主密码，[reauth] 弹主密码框。成功后直接是解锁态。
  /// 已经在别处创建过时服务端回 409 conflict，原样抛出
  Future<void> commitCreation(PreparedVault prepared, {required Future<bool> Function() reauth}) async {
    _unlockFrom = _screenOffs;
    final status = await withReauth(() => _api((api) => api.vault.createVault(body: prepared.request)), reauth);
    state = state.copyWith(status: status);
    await _enter(prepared.vaultKey, prepared.request.vkId);
  }

  // ---------------------------------------------------------------- 修改二级密码、重新生成恢复密钥

  /// 修改二级密码（要解锁着、联网）：重新输入当前的二级密码（[recovery]：忘了的，改输恢复密钥），用新密码重新加密
  /// Vault Key。Vault Key 和数据都不变，恢复密钥、指纹解锁也不受影响。当前的那一样不对时接口返回 401（同样计入解锁的
  /// 失败锁定）；恢复密钥写错了时抛 InvalidRecoveryKeyError，新的和主密码相同时抛 [VaultFailure.sameAsMaster]，都不提交
  Future<void> changePassword(
    String currentSecret,
    String newPassword, {
    bool recovery = false,
    void Function(UnlockStage stage)? onStage,
  }) async {
    final handle = state.handle;
    final record = ref.read(instancesProvider).current;
    if (handle == null || record == null) throw const VaultException(VaultFailure.locked);
    final crypto = await ref.read(snCryptoProvider.future);
    final recoveryAuth = recovery ? _recoveryAuthOf(crypto, currentSecret) : null;
    final params = await _currentParams();
    _checkSameVault(handle, params);
    final kdf = _kdfOf(params.kdf);
    final derive = ref.read(vaultPasswordDeriverProvider);
    onStage?.call(UnlockStage.deriving);
    await _rejectMasterPassword(record.id, newPassword);
    final String currentAuth;
    if (recoveryAuth != null) {
      currentAuth = recoveryAuth;
    } else {
      final current = await derive(currentSecret, params.kdfSalt, kdf);
      current.kek.fillRange(0, current.kek.length, 0);
      currentAuth = current.auth;
    }
    final vaultKey = _borrowVaultKey(handle);
    try {
      final request = await preparePasswordChange(
        crypto: crypto,
        derive: derive,
        vaultKey: vaultKey,
        instanceId: record.id,
        vkId: handle.keyring.vkId,
        currentAuth: currentAuth,
        recovery: recovery,
        newPassword: newPassword,
      );
      // 算的这几秒里上锁了：不提交
      if (!_current(handle)) throw const VaultException(VaultFailure.locked);
      onStage?.call(UnlockStage.verifying);
      await _whileServerUnlocked(handle, () => _api((api) => api.vault.changeVaultPassword(body: request)));
    } finally {
      vaultKey.fillRange(0, vaultKey.length, 0);
    }
    // 盐换了，下次解锁要用新的
    unawaited(refresh());
  }

  /// 恢复密钥派生的认证值（和用它解锁时提交的一样）
  static String _recoveryAuthOf(sc.SnCrypto crypto, String text) {
    final secret = sc.parseRecoveryKey(text);
    try {
      final keys = crypto.deriveRecoveryKeys(secret);
      keys.kek.fillRange(0, keys.kek.length, 0);
      return keys.auth;
    } finally {
      secret.fillRange(0, secret.length, 0);
    }
  }

  /// 重新生成恢复密钥的第一步：核对当前的二级密码，返回它派生的认证值。用的是解锁接口（服务端没有单独的核对接口，
  /// 同样计入失败锁定），和 Web 一样
  Future<String> verifyPassword(String password, {void Function(UnlockStage stage)? onStage}) async {
    final handle = state.handle;
    if (handle == null) throw const VaultException(VaultFailure.locked);
    final params = await _currentParams();
    _checkSameVault(handle, params);
    final kdf = _kdfOf(params.kdf);
    onStage?.call(UnlockStage.deriving);
    final keys = await ref.read(vaultPasswordDeriverProvider)(password, params.kdfSalt, kdf);
    keys.kek.fillRange(0, keys.kek.length, 0);
    if (!_current(handle)) throw const VaultException(VaultFailure.locked);
    onStage?.call(UnlockStage.verifying);
    await _api(
      (api) => api.vault.unlockVault(
        body: VaultUnlockRequest(method: VaultUnlockRequestMethod.password, auth: keys.auth),
      ),
    );
    return keys.auth;
  }

  /// 第二步：在本机生成新的恢复密钥和它的密钥槽。什么都不提交，旧的仍然有效
  Future<PreparedRecovery> prepareRecoveryChange() async {
    final handle = state.handle;
    final record = ref.read(instancesProvider).current;
    if (handle == null || record == null) throw const VaultException(VaultFailure.locked);
    final crypto = await ref.read(snCryptoProvider.future);
    final vaultKey = _borrowVaultKey(handle);
    try {
      return prepareRecovery(crypto: crypto, vaultKey: vaultKey, instanceId: record.id, vkId: handle.keyring.vkId);
    } finally {
      vaultKey.fillRange(0, vaultKey.length, 0);
    }
  }

  /// 第三步：提交，旧的恢复密钥从此作废。[currentAuth] 是 [verifyPassword] 返回的
  Future<void> commitRecoveryChange(String currentAuth, PreparedRecovery prepared) async {
    final handle = state.handle;
    if (handle == null) throw const VaultException(VaultFailure.locked);
    await _whileServerUnlocked(
      handle,
      () => _api(
        (api) => api.vault.regenerateVaultRecovery(
          body: VaultRecoveryRequest(
            currentAuth: currentAuth,
            recoveryAuth: prepared.recoveryAuth,
            recoverySlot: prepared.recoverySlot,
          ),
        ),
      ),
    );
  }

  // ---------------------------------------------------------------- 上锁

  /// 上锁。没有解锁时什么都不做；正在上锁时等它结束
  Future<void> lock(VaultLockReason reason) {
    if (_locking case final locking?) return locking;
    final handle = state.handle;
    if (handle == null) return Future.value();
    final run = () async {
      // 1. 开着的私密笔记：改动加密写进本地库，清空编辑器（钥匙还在）
      for (final settle in _settles.toList()) {
        try {
          await settle().timeout(const Duration(seconds: 3));
        } catch (_) {}
      }
      // 2. 编辑页的 WebView 和回环服务、交给别的 App 的明文副本、加密前的暂存
      await ref.read(vaultLockHooksProvider).run();
      // 3. 钥匙清零，解密出来的内容随之丢掉；页面回到解锁那一层。手动上锁的不自动弹指纹框（人刚锁上）
      _promptPending = reason != VaultLockReason.manual;
      _resetOffer = false;
      state = state.copyWith(
        phase: state.status?.exists == false ? VaultPhase.absent : VaultPhase.locked,
        lockReason: reason,
        clearHandle: true,
      );
      _stopTimers();
      _live = null;
      handle.dispose();
      // 4. 服务端的解锁态是整个会话共用的：主动上锁时也清掉。服务端已经上锁、会话已经结束时不用
      if (reason != VaultLockReason.server && reason != VaultLockReason.session) {
        try {
          await _api((api) => api.vault.lockVault());
        } catch (_) {}
      }
    }();
    _locking = run.whenComplete(() => _locking = null);
    return _locking!;
  }

  /// 同步发现服务端的解锁态没有了（过期了，比如断网超过 15 分钟）。用指纹解锁的（或者解锁之后打开了指纹解锁的）
  /// 用凭据悄悄续上；用二级密码解锁的和 Web 一样，先把开着的笔记存好再上锁。刚续过服务端又说没有，就不再续，上锁
  void serverLocked(VaultHandle handle) {
    if (!_current(handle)) return;
    final renewedAt = _renewedAt;
    final justRenewed = renewedAt != null && clock.now().difference(renewedAt) < const Duration(seconds: 30);
    if (handle.credential != null && !justRenewed) {
      unawaited(_renew(handle));
      return;
    }
    unawaited(lock(VaultLockReason.server));
  }

  /// 不经过上锁的顺序直接丢掉钥匙（服务端说私密笔记本不存在了、又解锁了一次）
  void _discard() {
    final handle = _live;
    _stopTimers();
    if (handle == null) return;
    _live = null;
    handle.dispose();
    state = state.copyWith(phase: VaultPhase.locked, clearHandle: true);
  }

  void _stopTimers() {
    _away?.cancel();
    _away = null;
    _expiry?.cancel();
    _expiry = null;
  }

  // ---------------------------------------------------------------- 一直要用钥匙的操作

  /// 做 [action] 的这段时间不因离开 App、解锁满 8 小时上锁，做完再按那时的情况判断（普通区和私密笔记本之间移动：
  /// 附件要逐个下载、加密、上传，可能要好几分钟。和 Web 的 keepVaultUnlocked 一样）。息屏、手动上锁照样马上锁：
  /// 做到一半的发现钥匙没了，由它自己收场
  Future<T> keepUnlocked<T>(Future<T> Function() action) async {
    _holds++;
    try {
      return await action();
    } finally {
      _holds--;
      if (_holds == 0) _judgeAfterHold();
    }
  }

  void _judgeAfterHold() {
    if (!ref.mounted) return;
    final handle = state.handle;
    if (handle == null) return;
    final now = clock.now();
    if (now.difference(handle.unlockedAt) >= maxUnlocked) {
      unawaited(lock(VaultLockReason.expired));
      return;
    }
    // 还在后台：按已经离开了多久判断，没到时候的接着计时
    final hiddenAt = _hiddenAt;
    if (hiddenAt == null) return;
    final left = _awayLimit - now.difference(hiddenAt);
    if (left <= Duration.zero) {
      unawaited(lock(VaultLockReason.background));
      return;
    }
    _away?.cancel();
    _away = Timer(left, () => unawaited(lock(VaultLockReason.background)));
  }

  // ---------------------------------------------------------------- 离开 App

  Duration get _awayLimit {
    if (ref.read(appLockProvider.notifier).inSystemFlow) return flowLimit;
    return Duration(seconds: ref.read(vaultLockAfterProvider));
  }

  void _hidden() {
    if (state.handle == null) return;
    _hiddenAt = clock.now();
    final limit = _awayLimit;
    _away?.cancel();
    // 正在移动：做完再判断（[_judgeAfterHold]）
    if (_holds > 0) return;
    if (limit == Duration.zero) {
      unawaited(lock(VaultLockReason.background));
      return;
    }
    // 后台的定时器不一定准时走：回到前台时再按离开了多久判断
    _away = Timer(limit, () => unawaited(lock(VaultLockReason.background)));
  }

  void _shown() {
    _away?.cancel();
    _away = null;
    final hiddenAt = _hiddenAt;
    _hiddenAt = null;
    final handle = state.handle;
    if (handle == null) {
      // 上着锁回到 App：解锁页看得见的话自动弹一次指纹框（指纹框本身、App 自己打开的系统界面不算离开）
      if (!ref.read(appLockProvider.notifier).inSystemFlow) _promptPending = true;
      return;
    }
    // 正在移动：人回来了，做完时不再按离开的时长锁
    if (_holds > 0) return;
    final now = clock.now();
    if (now.difference(handle.unlockedAt) >= maxUnlocked) {
      unawaited(lock(VaultLockReason.expired));
    } else if (hiddenAt != null && now.difference(hiddenAt) >= _awayLimit) {
      unawaited(lock(VaultLockReason.background));
    }
  }
}

/// 私密笔记本现在解锁着
@Riverpod(keepAlive: true)
bool vaultUnlocked(Ref ref) => ref.watch(vaultSessionProvider.select((s) => s.handle != null));

/// 解锁期间的私密笔记本在内存里的样子：全部文件夹名称、笔记标题和摘要，库里有变化就重新解（只解变了的）。
/// 上锁时是空的
@Riverpod(keepAlive: true)
Stream<VaultIndex> vaultIndexStream(Ref ref) async* {
  final handle = ref.watch(vaultSessionProvider.select((s) => s.handle));
  if (handle == null) {
    yield VaultIndex.empty;
    return;
  }
  Future<VaultIndex?> read() async {
    if (handle.disposed) return null;
    try {
      return await handle.reader.read();
    } on StateError {
      // 读的时候上了锁
      return null;
    }
  }

  if (await read() case final index?) yield index;
  await for (final _ in handle.db.vaultChanges()) {
    final index = await read();
    if (index == null) return;
    yield index;
  }
}

/// [vaultIndexStreamProvider] 最近的一份；还没解完时为 null
@Riverpod(keepAlive: true)
VaultIndex? vaultIndex(Ref ref) => ref.watch(vaultIndexStreamProvider).value;
