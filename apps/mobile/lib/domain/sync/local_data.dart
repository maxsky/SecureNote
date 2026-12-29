// 本地库的密钥只在手机解锁时可用（M12 阶段 4，D44，docs/15-mobile-client.md 第 4.2 节）。
//
// - 息屏：设置里这一项起作用时（开着、设了锁屏密码），开着的编辑页把改动写进库，等私密笔记本照旧上锁，
//   还有没上传的改动就先同步一次（最多 5 秒），停下同步，记下还有几个改动没推上去，关掉本地库的连接
//   （库的密钥随之从内存里去掉）。
// - 手机解锁（解锁的广播、亮屏时已经解锁、回到前台时已经解锁）：先把库密钥换成现在该用的形式（设上或去掉了锁屏密码、
//   改了设置），再打开关着的库，接着同步。包住密钥的那把 Keystore 密钥被系统删掉了（Android 12 到 14 去掉锁屏密码时）：
//   开着的库靠手里的那一份换成明文保住；关着的只能删库重建（store_opener.dart 记一条通知）。
// - 回到前台时也查一次：App 在后台被冻结时，息屏、解锁的广播要等解冻才送到。
// - 锁屏密码去掉了（库密钥因此换成了明文或者丢了）：首页提示一次这一项暂时不起作用（2026-12-06 定的，不提同步：
//   换成明文之后改动都在，真丢了的由本地库重建的通知说明）。
import 'dart:async';

import 'package:flutter/widgets.dart';
import 'package:riverpod_annotation/riverpod_annotation.dart';
import 'package:sn_device/sn_device.dart';
import 'package:sn_store/sn_store.dart';

import '../../core/platform/window_guard.dart';
import '../../data/store/store_keys.dart';
import '../instances/instances_controller.dart';
import '../vault/vault_session.dart';
import 'sync_controller.dart';

part 'local_data.g.dart';

/// 去掉锁屏密码时，系统会不会删掉「只在手机解锁时可用」的密钥（会的话，关着的本地库就再也打不开了）。实测（docs/15-mobile-client.md
/// 第 4.7 节末尾的表）：Android 12、14 会删（Keystore 在 12 换了新的实现）；Android 10、15、17 不删，没有锁屏密码时照样能用。
/// 没测过的 11、13 按会删算（宁可多提醒一句），16 夹在都不删的 15、17 中间，按不删算
bool screenLockRemovalDeletesKey(int sdk) => sdk >= 30 && sdk < 35;

/// Keystore 里包住库密钥的那把密钥、手机锁没锁（sn_device 插件）。部件测试里换成假的
@Riverpod(keepAlive: true)
DeviceKeystore deviceKeystore(Ref ref) => const ChannelDeviceKeystore();

@Riverpod(keepAlive: true)
StoreKeys storeKeys(Ref ref) => StoreKeys(
  store: ref.watch(secretStoreProvider),
  secrets: ref.watch(instanceSecretsProvider),
  keystore: ref.watch(deviceKeystoreProvider),
);

/// 安全存储里「锁屏密码去掉了，这一项暂时不起作用」的提示还没关掉（App 重开后照样显示）
const lockScreenRemovedNoticeKey = 'local_data.lock_removed_notice';

class LocalDataView {
  const LocalDataView({this.setting, this.sdk, this.suspended = false, this.lockScreenRemoved = false});

  /// 设置里这一项现在的情况；还没读到时为 null
  final UnlockedOnlyState? setting;

  /// Android 的 API 级别；还没读到时为 null。设置页的提醒按它说（去掉锁屏密码时，Android 12 到 14 会删掉密钥）
  final int? sdk;

  /// 本地库关着（手机锁着）
  final bool suspended;

  /// 锁屏密码去掉了，库密钥因此换成了明文（或者丢了）：首页提示一次「这一项暂时不起作用」，2026-12-06 定的。
  /// 关掉提示、或者重新设上锁屏密码后为 false
  final bool lockScreenRemoved;

  LocalDataView copyWith({UnlockedOnlyState? setting, int? sdk, bool? suspended, bool? lockScreenRemoved}) =>
      LocalDataView(
        setting: setting ?? this.setting,
        sdk: sdk ?? this.sdk,
        suspended: suspended ?? this.suspended,
        lockScreenRemoved: lockScreenRemoved ?? this.lockScreenRemoved,
      );
}

/// 息屏关库之前，为没上传的改动同步一次最多等多久
const _pushBeforeClose = Duration(seconds: 5);

@Riverpod(keepAlive: true)
class LocalDataGuard extends _$LocalDataGuard {
  AppLifecycleListener? _lifecycle;
  Future<void>? _suspending;
  Future<void>? _resuming;

  @override
  LocalDataView build() {
    final window = ref.read(windowPlatformProvider);
    final subscriptions = [
      window.screenOff.listen((_) => unawaited(_screenOff())),
      window.screenOn.listen((_) => unawaited(_unlocked())),
      window.userPresent.listen((_) => unawaited(_unlocked())),
    ];
    _lifecycle ??= AppLifecycleListener(onResume: () => unawaited(_unlocked()), onHide: () => unawaited(_hidden()));
    ref.onDispose(() {
      for (final subscription in subscriptions) {
        unawaited(subscription.cancel());
      }
      _lifecycle?.dispose();
      _lifecycle = null;
    });
    Future.microtask(_unlocked);
    return const LocalDataView();
  }

  StoreKeys get _keys => ref.read(storeKeysProvider);

  /// 设置里打开、关掉这一项：存下来，马上把各实例的库密钥换成对应的形式
  Future<void> setUnlockedOnly(bool on) async {
    await _keys.saveSetting(on);
    await _reconcile();
    // 关掉了：没有包着的库密钥了，Keystore 里那把也删掉（再打开时重新建）
    if (!on) {
      try {
        await _keys.keystore.deleteKey();
      } on DeviceKeyException {
        // 没有这个插件（Android 以外的平台）
      }
    }
    await _refresh();
  }

  /// 首页上「锁屏密码去掉了」的提示：知道了
  Future<void> dismissLockScreenRemoved() async {
    await ref.read(secretStoreProvider).delete(lockScreenRemovedNoticeKey);
    if (ref.mounted) state = state.copyWith(lockScreenRemoved: false);
  }

  Future<void> _refresh() async {
    try {
      final status = await _keys.keystore.status();
      final setting = await _keys.state();
      final store = ref.read(secretStoreProvider);
      // 重新设上了锁屏密码（或者关掉了这一项）：提示不用再显示
      if (setting != UnlockedOnlyState.noLockScreen) await store.delete(lockScreenRemovedNoticeKey);
      final notice = await store.read(lockScreenRemovedNoticeKey) != null;
      if (ref.mounted) state = state.copyWith(setting: setting, sdk: status.sdk, lockScreenRemoved: notice);
    } catch (_) {
      // 读不到（插件出错）就不显示
    }
  }

  Future<void> _screenOff() {
    final running = _suspending;
    if (running != null) return running;
    return _suspending = _suspend().whenComplete(() => _suspending = null);
  }

  Future<void> _suspend() async {
    try {
      if (!await _keys.shouldWrap()) return;
    } catch (_) {
      return;
    }
    // 从这里起算关着：前台的上传不再开始新的文件
    if (ref.mounted) state = state.copyWith(suspended: true);
    // 同一个息屏通知的其它监听先走：私密笔记本要上锁、把开着的私密笔记存好
    await Future<void>.delayed(Duration.zero);
    if (!ref.mounted) return;
    final sync = ref.read(syncControllerProvider.notifier);
    await sync.flushEditors();
    // 上锁时先把开着的私密笔记存进库，再通知服务端：最多等 5 秒（网络慢时不让库一直开着）
    try {
      await ref.read(vaultSessionProvider.notifier).settled.timeout(const Duration(seconds: 5));
    } catch (_) {}
    // 还有没上传的改动：关库之前先同步一次，最多等 5 秒（断网时很快就失败）。库关着时包它的密钥万一没了
    // （Android 12 到 14 去掉锁屏密码），丢的只是没上传的，这里尽量让它少一些（2026-12-06 定的）
    try {
      final current = ref.read(currentStoreProvider).value;
      if (current != null && !current.suspended && await current.pendingCount() > 0) {
        await sync.syncNow().timeout(_pushBeforeClose);
      }
    } catch (_) {
      // 超时、出错：照常关库，没推上去的解锁后再推
    }
    sync.pause();
    final secrets = ref.read(instanceSecretsProvider);
    await ref
        .read(storeHubProvider)
        .suspendAll(before: (id, db) async => secrets.writeDatabasePending(id, await db.pendingCount()));
  }

  /// 手机可能解锁了（解锁、亮屏、回到前台）：没锁着就换好库密钥的形式、打开关着的库、接着同步
  Future<void> _unlocked() async {
    final running = _resuming;
    if (running != null) return running;
    final resuming = _resuming = _resume();
    try {
      await resuming;
    } finally {
      _resuming = null;
    }
  }

  Future<void> _resume() async {
    await _suspending;
    if (!ref.mounted) return;
    try {
      if ((await _keys.keystore.status()).locked) return;
    } catch (_) {
      // 读不到手机的状态（插件出错）：照旧试着打开，打不开的接着关着
    }
    // 每次等待之后都先看自己还在不在（测试拆掉界面时，等待中的这一步回来就不能再读别的 provider）
    if (!ref.mounted) return;
    final report = await _reconcile();
    if (!ref.mounted) return;
    final changed =
        report != null &&
        (report.wrapped.isNotEmpty ||
            report.unwrapped.isNotEmpty ||
            report.lost.isNotEmpty ||
            report.tokensLost.isNotEmpty);
    // 锁屏密码去掉了：包着的库密钥换成了明文（或者已经丢了，会话令牌丢了的要重新登录），记下要在首页提示一次
    if (report != null && (report.unwrapped.isNotEmpty || report.lost.isNotEmpty || report.tokensLost.isNotEmpty)) {
      try {
        if (await _keys.state() == UnlockedOnlyState.noLockScreen) {
          await ref.read(secretStoreProvider).write(lockScreenRemovedNoticeKey, '1');
        }
      } catch (_) {}
    }
    if (!ref.mounted) return;
    final hub = ref.read(storeHubProvider);
    final lost = await hub.resumeAll();
    // 只记条数（排查各版本、各手机上走了哪条路时看 logcat）
    debugPrint(
      'SecureNote local data: resumed; keys wrapped ${report?.wrapped.length ?? '-'}, '
      'unwrapped ${report?.unwrapped.length ?? '-'}, lost ${report?.lost.length ?? '-'}, '
      'tokens lost ${report?.tokensLost.length ?? '-'}; stores lost ${lost.length}',
    );
    // 包住密钥的那把没了、库也关着：当前实例的库换成重建的那一个（store_opener.dart 删库重建、记通知）
    if (lost.isNotEmpty && ref.mounted) ref.read(storeGenerationProvider.notifier).bump();
    await _refresh();
    if (!ref.mounted) return;
    state = state.copyWith(suspended: false);
    final sync = ref.read(syncControllerProvider.notifier);
    sync.resume();
    // 锁屏密码去掉了（库密钥换成了明文）：马上同步，没推上去的改动早点推上去
    if (changed) unawaited(sync.syncNow());
  }

  /// 各实例的库密钥换成现在该用的形式。出错时为 null
  Future<ReconcileReport?> _reconcile() async {
    try {
      final ids = [for (final record in ref.read(instancesProvider).records) record.id];
      return await _keys.reconcile(ids);
    } catch (_) {
      return null;
    }
  }

  /// 切到后台：记下开着的库还有几个改动没推上去（之后进程可能被系统结束，密钥万一失效时用）
  Future<void> _hidden() async {
    final secrets = ref.read(instanceSecretsProvider);
    try {
      for (final MapEntry(:key, value: db) in (await ref.read(storeHubProvider).opened()).entries) {
        if (!db.suspended) await secrets.writeDatabasePending(key, await db.pendingCount());
      }
    } catch (_) {}
  }
}
