// 换恢复密钥（M13 阶段 8，docs/06-crypto-spec.md 第 9.10 节，docs/20-otp-authenticator-plan.md 第 4.4 节）：
// 恢复密钥和根密钥等价，旧的恢复密钥槽会留在实例备份、导出的文件和 D1 的历史里，所以根密钥一起换。
//
//   1. 先同步一次：本机没推上去的推上去、别处的拉下来；还有没推上去的（被拒绝了）、服务端彻底删除了本机留着的，先处理
//   2. OTPWard 生成新的根密钥和恢复密钥（旧的根密钥还在用）；界面显示新的恢复密钥、用 App 自带的键盘核对 3 组
//   3. 全部条目（含最近删除的）用新密钥重新加密，版本各加 1，分批暂存到服务端，三个签名一次换上。这一段在同步的
//      独占里做，前后只有几秒；别的手机正好改了（409 items_changed）就拉回变化、用同一套新密钥再来，不用换恢复密钥
//   4. 本机换成新的根密钥，本地库换成新的密文；用 Keystore 重新包好（验证框）
//   5. 选了的话，删掉实例的全部备份（再次验证主密码；笔记的备份一起删）
// 在 3 之前离开就放弃：新的两把密钥清零，什么都没换。
// 提交时连不上、服务端出错（响应丢了）：不知道换没换，记下那一次暂存的条目；当场和下一次提交前都先问服务端登记的
// 根签名公钥，已经是新的就当作换好了，本机换上那一份（安全审查 A-16）。
import 'dart:async';
import 'dart:typed_data';

import 'package:riverpod_annotation/riverpod_annotation.dart';
import 'package:sn_api/sn_api.dart';
import 'package:sn_crypto/sn_crypto.dart' show fromBase64Url, toBase64Url;
import 'package:sn_store/sn_store.dart';

import '../../core/platform/otp_platform.dart';
import '../auth/reauth.dart';
import '../instances/instance_api.dart';
import '../sync/sync_controller.dart';
import 'otp_session.dart';
import 'otp_time.dart';
import 'otp_ward.dart';

part 'otp_rekey.g.dart';

enum OtpRekeyStep {
  /// 还没开始（选两个选项）
  options,

  /// 正在同步、生成新的密钥
  preparing,

  /// 新的恢复密钥等着显示、核对
  key,

  /// 正在服务端换
  committing,

  /// 服务端换好了，等验证框在这台手机上存好新的根密钥（取消过的可以再来）
  sealing,

  /// 全部好了
  done,
}

enum OtpRekeyError {
  /// 连接服务器失败
  offline,

  /// 本机还有没推上去的改动（被服务端拒绝了）、服务端彻底删除了本机还留着的：先处理
  pending,

  /// 别的手机一直在改，几次都没对上
  changed,

  /// 别处换过密钥、重置过
  keyChanged,

  /// 暂存时条目数超过了实例的上限（409 too_many_items）
  tooMany,

  /// 暂存时实例的数据库满了（507 database_full）
  databaseFull,

  /// 验证框取消了（服务端已经换好了，这台手机还没存）
  sealCanceled,

  /// 实例备份没删掉（取消了再次验证、连不上）；密钥已经换好了
  backupsKept,

  /// 别的错误
  failed,
}

class OtpRekeyState {
  const OtpRekeyState({this.step = OtpRekeyStep.options, this.error, this.backupsDeleted = 0});

  final OtpRekeyStep step;
  final OtpRekeyError? error;

  /// 删掉的实例备份份数（选了删除时）
  final int backupsDeleted;
}

class OtpRekeyException implements Exception {
  const OtpRekeyException(this.error);

  final OtpRekeyError error;

  @override
  String toString() => 'OtpRekeyException(${error.name})';
}

/// 一次换密钥。离开换密钥的页面（销毁）时，还没在服务端换的就放弃
@riverpod
class OtpRekey extends _$OtpRekey {
  /// 别的手机正好在改时最多来几次
  static const attempts = 3;

  /// 每批暂存几条（服务端的上限）
  static const batchSize = 100;

  bool _markRebind = false;
  bool _deleteBackups = false;

  /// 新的两把公钥和恢复密钥槽（[begin] 之后）
  OtpWardEnabled? _keys;

  /// OTPWard 里已经有这一轮重新加密的条目（再来一次之前要先清掉）
  bool _itemsRekeyed = false;

  /// 上一次提交没得到回音（连不上、服务端出错）时暂存的那一份：服务端其实换好了的话就是它。同一个版本的另一份
  /// 密文同步时会被拒收，所以本机要换上的只能是这一份
  List<({String id, int version, Uint8List envelope})>? _unsure;

  // 销毁时还要用
  late OtpWardPort _ward;

  @override
  OtpRekeyState build() {
    _ward = ref.read(otpWardProvider);
    ref.onDispose(() {
      try {
        // 服务端还没换：新的两把密钥清零。换好了的新恢复密钥也不再留着
        _ward.rekeyAbort();
        _ward.forgetRecoveryKey();
      } catch (_) {}
    });
    return const OtpRekeyState();
  }

  InstanceApiCall get _api => ref.read(instanceApiProvider);
  OtpSession get _session => ref.read(otpSessionProvider.notifier);

  String get _otpId {
    final session = ref.read(otpSessionProvider);
    final otpId = session.otpId;
    if (session.phase != OtpPhase.unlocked || otpId == null) throw const OtpWardException('rekey_begin', 6);
    return otpId;
  }

  /// 同步一次验证码器，确认本机和服务端对得上：没有要推的、没有服务端删了本机留着的
  Future<void> _settle(SyncEngine engine) async {
    final cipher = _session.syncCipher;
    if (cipher == null) throw const OtpWardException('rekey_begin', 6);
    final report = await engine.sync(otp: cipher, otpOnly: true);
    if (report.status == SyncStatus.offline) throw const OtpRekeyException(OtpRekeyError.offline);
    if (report.status != SyncStatus.ok || report.otp != OtpSyncOutcome.synced) {
      throw const OtpRekeyException(OtpRekeyError.failed);
    }
    final rows = await engine.db.otpItemList();
    if (rows.any((row) => row.dirty || row.purge || row.serverDeleted)) {
      throw const OtpRekeyException(OtpRekeyError.pending);
    }
  }

  /// 第 1、2 步：同步、生成新的密钥。之后界面显示新的恢复密钥、核对（OtpWardPort.recoveryGlyphs、recoveryGroupMatches）
  Future<void> begin({required bool markRebind, required bool deleteBackups}) async {
    final otpId = _otpId;
    _markRebind = markRebind;
    _deleteBackups = deleteBackups;
    state = const OtpRekeyState(step: OtpRekeyStep.preparing);
    try {
      await ref.read(syncControllerProvider.notifier).exclusive((engine, _) => _settle(engine));
      _keys = _ward.rekeyBegin(otpId, markRebind: markRebind, now: _now);
      state = const OtpRekeyState(step: OtpRekeyStep.key);
    } catch (error) {
      state = OtpRekeyState(error: _describe(error));
      rethrow;
    }
  }

  int get _now => otpStampNow(ref.read(otpClockOffsetProvider).offset);

  /// 第 3、4、5 步：新的恢复密钥核对过了。在服务端换上，本机换上，用验证框存好；选了的话删掉实例备份
  Future<void> commit(OtpPromptText prompt, {required Future<bool> Function() reauth}) async {
    if (state.step != OtpRekeyStep.key) return;
    final otpId = _otpId;
    state = const OtpRekeyState(step: OtpRekeyStep.committing);
    try {
      var done = false;
      for (var attempt = 0; attempt < attempts && !done; attempt++) {
        done = await ref
            .read(syncControllerProvider.notifier)
            .exclusive((engine, _) => _swap(engine, otpId, again: attempt > 0));
      }
      if (!done) throw const OtpRekeyException(OtpRekeyError.changed);
    } catch (error) {
      // 服务端没换：回到核对过的那一步，可以再试；新的恢复密钥还是这一个
      state = OtpRekeyState(step: OtpRekeyStep.key, error: _describe(error));
      rethrow;
    }
    state = const OtpRekeyState(step: OtpRekeyStep.sealing);
    await seal(prompt, reauth: reauth);
  }

  /// 一次换：重新加密、暂存、签名、提交。别的手机正好改了返回 false（下一次先拉回变化）
  Future<bool> _swap(SyncEngine engine, String otpId, {required bool again}) async {
    // 上一次提交没得到回音：先看服务端是不是已经换好了
    if (_unsure case final unsure?) {
      if (await _serverHasNewKey()) {
        await _adopt(engine, unsure);
        return true;
      }
      _unsure = null;
    }
    if (again) await _settle(engine);
    // 上一次（被拒、出错）重新加密过的不能再加密一次：先清掉
    if (_itemsRekeyed) _ward.rekeyResetItems();
    final rows = await engine.db.otpItemList();
    _itemsRekeyed = true;
    final items = [
      for (final row in rows)
        (id: row.id, version: row.version + 1, envelope: _ward.rekeyItem(row.id, row.version, row.envelope)),
    ];
    final rekey = await _api((api) => api.otp.beginOtpRekey());
    for (var i = 0; i < items.length; i += batchSize) {
      final batch = items.sublist(i, (i + batchSize).clamp(0, items.length));
      try {
        await _api(
          (api) => api.otp.stageOtpRekeyItems(
            id: rekey.id,
            body: OtpRekeyItemsRequest(
              items: [
                for (final item in batch)
                  OtpRekeyItem(id: item.id, version: item.version, data: toBase64Url(item.envelope)),
              ],
            ),
          ),
        );
      } on ApiException catch (error) {
        // 条目超过了实例的上限、库满了：再试也一样，停下说明（暂存的这一次取消掉）
        final stop = switch (error) {
          ApiException(status: 409, code: 'too_many_items') => OtpRekeyError.tooMany,
          ApiException(status: 507) => OtpRekeyError.databaseFull,
          _ => null,
        };
        if (stop == null) rethrow;
        unawaited(_api((api) => api.otp.cancelOtpRekey(id: rekey.id)).then((_) {}, onError: (Object _) {}));
        throw OtpRekeyException(stop);
      }
    }
    final challenge = await _api((api) => api.otp.getOtpChallenge(purpose: GetOtpChallengePurpose.rekey));
    final signatures = _ward.rekeySign(challenge.challenge);
    final keys = _keys ?? (throw const OtpWardException('rekey_begin', 7));
    try {
      await _api(
        (api) => api.otp.commitOtpRekey(
          id: rekey.id,
          body: OtpRekeyCommit(
            challenge: challenge.challenge,
            rootSignature: toBase64Url(signatures.oldRoot),
            newRootSignature: toBase64Url(signatures.newRoot),
            newRecoverySignature: toBase64Url(signatures.newRecovery),
            rootPublicKey: toBase64Url(keys.rootPublicKey),
            recoveryPublicKey: toBase64Url(keys.recoveryPublicKey),
            recoverySlot: toBase64Url(keys.recoverySlot),
            // 新的根密钥给新的恢复密钥槽的签名
            recoverySlotSignature: toBase64Url(keys.recoverySlotSignature),
          ),
        ),
      );
    } on ApiException catch (error) {
      if (error.status == 409 && error.details['reason'] == 'items_changed') {
        unawaited(_api((api) => api.otp.cancelOtpRekey(id: rekey.id)).then((_) {}, onError: (Object _) {}));
        return false;
      }
      if (error.status == 409 && error.details['reason'] == 'key_changed') {
        throw const OtpRekeyException(OtpRekeyError.keyChanged);
      }
      // 没得到回音：服务端可能已经换好了。马上问一次（连不上就等下一次提交前再问）
      if (error.kind == ApiFailureKind.network || (error.status ?? 0) >= 500) {
        _unsure = items;
        try {
          if (await _serverHasNewKey()) {
            await _adopt(engine, items);
            return true;
          }
        } catch (_) {}
      }
      rethrow;
    }
    await _adopt(engine, items);
    return true;
  }

  /// 服务端登记的根签名公钥已经是这一次的新公钥
  Future<bool> _serverHasNewKey() async {
    final keys = _keys;
    if (keys == null) return false;
    final status = await _api((api) => api.otp.getOtp());
    final registered = status.otp?.rootPublicKey;
    return registered != null && _same(fromBase64Url(registered), keys.rootPublicKey);
  }

  /// 服务端换好了：OTPWard 换上新的根密钥，本地库换上暂存的那一份
  Future<void> _adopt(SyncEngine engine, List<({String id, int version, Uint8List envelope})> items) async {
    _ward.rekeyCommit();
    _unsure = null;
    await engine.db.applyOtpRekey(items);
  }

  static bool _same(Uint8List a, Uint8List b) {
    if (a.length != b.length) return false;
    for (var i = 0; i < a.length; i++) {
      if (a[i] != b[i]) return false;
    }
    return true;
  }

  /// 第 4、5 步：用验证框把新的根密钥存好（取消了可以再来）；选了的话删掉实例备份
  Future<void> seal(OtpPromptText prompt, {required Future<bool> Function() reauth}) async {
    final slot = _keys?.recoverySlot;
    if (slot == null) return;
    try {
      await _session.rekeyed(slot, prompt);
    } catch (error) {
      state = OtpRekeyState(step: OtpRekeyStep.sealing, error: _describe(error, sealing: true));
      rethrow;
    }
    _ward.forgetRecoveryKey();
    var deleted = 0;
    OtpRekeyError? error;
    if (_deleteBackups) {
      try {
        deleted = (await withReauth(() => _api((api) => api.backups.deleteAllBackups()), reauth)).removed;
      } on ApiException catch (failure) {
        // 404：实例没有启用 R2，本来就没有实例备份
        if (failure.status != 404) error = OtpRekeyError.backupsKept;
      } catch (_) {
        error = OtpRekeyError.backupsKept;
      }
    }
    state = OtpRekeyState(step: OtpRekeyStep.done, error: error, backupsDeleted: deleted);
  }

  /// 是不是选了「把账号都标成建议重新绑定」（完成页上的说明用）
  bool get markedRebind => _markRebind;

  static OtpRekeyError _describe(Object error, {bool sealing = false}) => switch (error) {
    OtpRekeyException(:final error) => error,
    OtpKeyException() when sealing => OtpRekeyError.sealCanceled,
    ApiException(kind: ApiFailureKind.network) => OtpRekeyError.offline,
    _ => OtpRekeyError.failed,
  };
}
