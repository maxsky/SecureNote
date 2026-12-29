// 验证码器（M13）的本地数据（docs/15-mobile-client.md 第 4.9 节）。表里只有密文；解开、合并、重新加密都在 Rust 里
// （OTPWard），经过 [OtpCipher]：App 用 OTPWard 实现它，测试里用假的。这个包是纯 Dart，不直接依赖 OTPWard。

import 'package:crypto/crypto.dart' show sha256;
import 'package:drift/drift.dart';

import 'database.dart';

/// 验证码器的同步作用域，也用在 [SyncNotices.scope] 上
const otpScope = 'otp';

/// [SyncNotices.entity]：验证码器的条目
const otpEntity = 'otp_item';

/// 验证码器的同步通知（[SyncNotices.kind]），都在验证码器里显示，名称由界面解开后显示
abstract final class OtpNoticeKind {
  /// 一台手机上删了、另一台上又改过，合并后保留了
  static const keptAfterDelete = 'otp_kept_after_delete';

  /// 服务端给出的版本比本机见过的旧：没有收下（防回滚）
  static const rollback = 'otp_rollback';

  /// 服务端给出的版本和本机见过的一样，密文却是另一份（比如两台手机同时改时被拒的那一份）：没有收下
  static const swapped = 'otp_swapped';

  /// 服务端给出的密文解不开（不是这个验证码器加密的，或者被改过）：没有收下
  static const invalid = 'otp_invalid';

  /// 服务端彻底删除了一条本机没有删除的条目：本机的留着
  static const serverDeleted = 'otp_server_deleted';

  /// 推送被拒绝（code：too_many_items、database_full……），过一阵再试
  static const rejected = 'otp_rejected';

  /// 两份合并不了（格式或类型不同）：采用了服务端的，本机没推上去的改动丢了
  static const mergeFailed = 'otp_merge_failed';
}

/// 一份条目在 Rust 里解开后的状态，只有判断同步要用的几项
class OtpItemState {
  const OtpItemState({
    required this.deleted,
    required this.deletedAt,
    this.newer = false,
    this.retentionDays = 0,
    this.retentionModifiedAt = 0,
  });

  /// 更新的格式：解得开，但这一版的 OTPWard 读不了，只能原样保留、只读
  const OtpItemState.newer() : deleted = false, deletedAt = 0, newer = true, retentionDays = 0, retentionModifiedAt = 0;

  /// 算删除（docs/06-crypto-spec.md 第 9.6 节：由记录推出）
  final bool deleted;

  /// 删除时间（Unix 毫秒），没删过或已恢复时为 0
  final int deletedAt;
  final bool newer;

  /// 设置记录写的「最近删除」保留天数（第 9.5 节的标签 12）；别的条目、没写时为 0
  final int retentionDays;

  /// 保留天数是什么时候写的（Unix 毫秒）。有几条设置记录时以写得最晚的为准
  final int retentionModifiedAt;
}

/// 「最近删除」保留多少天：设置记录能写的范围，没有设置记录时的默认值（docs/06-crypto-spec.md 第 9.5、9.6 节）
abstract final class OtpRetention {
  static const minDays = 30;
  static const maxDays = 3650;
  static const defaultDays = 90;

  /// 几份条目里生效的保留天数：设置记录里写得最晚的那个，没有时是默认值
  static int effective(Iterable<OtpItemState?> states) {
    var days = defaultDays;
    var at = -1;
    for (final state in states) {
      if (state == null || state.retentionDays == 0) continue;
      if (state.retentionModifiedAt > at) (days, at) = (state.retentionDays, state.retentionModifiedAt);
    }
    return days;
  }
}

/// 合并的结果：服务端版本加 1
typedef OtpMerged = ({Uint8List envelope, int version, bool keptAfterDelete});

/// 合并失败（两份的格式版本或记录类型不同、合并后太大，或者本机的那一份是换恢复密钥之前用旧钥匙加密的）
class OtpMergeException implements Exception {
  const OtpMergeException(this.reason);

  /// [reason]：本机的那一份用现在的钥匙打不开（别的手机换过恢复密钥，这台手机上没推上去的改动还是旧钥匙加密的）
  static const staleKey = 'stale_key';

  final String reason;

  @override
  String toString() => 'OtpMergeException($reason)';
}

/// 验证码器解锁期间的加解密，根密钥在 Rust 的锁定内存里。上锁之后调用会抛出 [StateError]
abstract interface class OtpCipher {
  /// 这个验证码器的 id：附加认证数据里绑着它
  String get otpId;

  /// 核对 [id] 在 [version] 的这一份：解得开就返回状态，解不开（不是这个验证码器的、id 或版本对不上、被改过）返回 null
  OtpItemState? inspect(String id, int version, Uint8List envelope);

  /// 本机的一份和服务端的一份按字段合并，结果在服务端版本加 1
  OtpMerged merge(
    String id, {
    required int localVersion,
    required Uint8List local,
    required int remoteVersion,
    required Uint8List remote,
  });

  /// 不改内容，改到 [newVersion] 重新加密
  Uint8List reseal(String id, int version, Uint8List envelope, int newVersion);
}

/// 一份密文的 SHA-256（[OtpSeen.digest]）
Uint8List otpDigest(Uint8List envelope) => Uint8List.fromList(sha256.convert(envelope).bytes);

/// 验证码器的本地数据的读写。写的方法自己开事务
extension OtpStore on StoreDatabase {
  /// 全部条目（含最近删除的），按 id
  Stream<List<OtpItemRow>> watchOtpItems() => (select(otpItems)..orderBy([(t) => OrderingTerm.asc(t.id)])).watch();

  Future<List<OtpItemRow>> otpItemList() => (select(otpItems)..orderBy([(t) => OrderingTerm.asc(t.id)])).get();

  Future<OtpItemRow?> otpItem(String id) => (select(otpItems)..where((t) => t.id.equals(id))).getSingleOrNull();

  /// 本地的验证码器换成 [otpId]：之前的条目、见过的版本、游标和验证码器的通知全部清掉（在这台手机上启用、
  /// 或者确认放弃本地旧的数据时）
  Future<void> resetOtp(String? otpId) => transaction(() async {
    await delete(otpItems).go();
    await delete(otpSeen).go();
    await (delete(syncNotices)..where((t) => t.scope.equals(otpScope))).go();
    await writeState(
      SyncStateCompanion(
        otpId: Value(otpId),
        otpEpoch: const Value(null),
        otpCursor: const Value(0),
        otpAfter: const Value(null),
        otpResyncGen: const Value(null),
      ),
    );
  });

  /// 本机新建或修改了一条（OTPWard 给出的新密文和它的版本号），等着推送
  Future<void> writeOtpItem(String id, int version, Uint8List envelope) => transaction(() async {
    final existing = await otpItem(id);
    if (existing == null) {
      await into(otpItems)
          .insert(OtpItemsCompanion.insert(id: id, version: version, envelope: envelope, dirty: const Value(true)));
      return;
    }
    await (update(otpItems)..where((t) => t.id.equals(id))).write(
      OtpItemsCompanion(
        version: Value(version),
        envelope: Value(envelope),
        dirty: const Value(true),
        pushId: const Value(null),
        retryAt: const Value(null),
      ),
    );
  });

  /// 要彻底删除这一条（最近删除满保留天数，或者主人在「最近删除」里点了彻底删除）。服务端还没有的直接删掉
  Future<void> purgeOtpItem(String id) => transaction(() async {
    final existing = await otpItem(id);
    if (existing == null) return;
    if (existing.base == 0) {
      await (delete(otpItems)..where((t) => t.id.equals(id))).go();
      return;
    }
    await (update(
      otpItems,
    )..where((t) => t.id.equals(id))).write(const OtpItemsCompanion(purge: Value(true), retryAt: Value(null)));
  });

  /// 服务端彻底删除了 [oldId]、这台手机上的还留着时，主人选了重新上传：[envelope] 是同一份记录用 [newId]、版本 1
  /// 重新加密的（服务端留着旧 id 的墓碑，同一个 id 传不上去）。旧的一行删掉（见过的版本留着），新的等着推送，
  /// 旧 id 的通知算看过了
  Future<void> replaceOtpItem(String oldId, String newId, Uint8List envelope) => transaction(() async {
    await into(otpItems)
        .insert(OtpItemsCompanion.insert(id: newId, version: 1, envelope: envelope, dirty: const Value(true)));
    await (delete(otpItems)..where((t) => t.id.equals(oldId))).go();
    await (update(syncNotices)..where((t) => t.scope.equals(otpScope) & t.entityId.equals(oldId))).write(
      const SyncNoticesCompanion(seen: Value(true)),
    );
  });

  /// 换密钥在服务端生效之后（docs/06-crypto-spec.md 第 9.10 节）：每条换成新密钥加密的那一份（版本各加 1）。
  /// 服务端已经是这一份了，不用再推；之后拉到同一个版本时原样收下
  Future<void> applyOtpRekey(List<({String id, int version, Uint8List envelope})> items) => transaction(() async {
    for (final item in items) {
      await (update(otpItems)..where((t) => t.id.equals(item.id))).write(
        OtpItemsCompanion(
          version: Value(item.version),
          envelope: Value(item.envelope),
          base: Value(item.version),
          dirty: const Value(false),
          pushId: const Value(null),
          retryAt: const Value(null),
        ),
      );
      await noteOtpVersion(item.id, item.version, item.envelope);
    }
  });

  /// 本机见过的最高版本；没见过为 0
  Future<int> otpSeenVersion(String id) async =>
      (await (select(otpSeen)..where((t) => t.id.equals(id))).getSingleOrNull())?.maxVersion ?? 0;

  /// 本机见过的最高版本和那一版密文的摘要；没见过为 null
  Future<OtpSeenRow?> otpSeenRow(String id) => (select(otpSeen)..where((t) => t.id.equals(id))).getSingleOrNull();

  /// 见过了 [id] 的 [version] 这一版、密文是 [envelope]。比见过的新才记；和见过的同一版、还没记摘要时补上摘要
  Future<void> noteOtpVersion(String id, int version, Uint8List envelope) async {
    final seen = await otpSeenRow(id);
    final digest = otpDigest(envelope);
    if (seen == null || version > seen.maxVersion) {
      await into(otpSeen)
          .insertOnConflictUpdate(OtpSeenCompanion.insert(id: id, maxVersion: version, digest: Value(digest)));
    } else if (version == seen.maxVersion && seen.digest == null) {
      await (update(otpSeen)..where((t) => t.id.equals(id))).write(OtpSeenCompanion(digest: Value(digest)));
    }
  }

  /// 验证码器的同步通知，新的在前
  Stream<List<SyncNoticeRow>> watchOtpNotices() =>
      (select(syncNotices)
            ..where((t) => t.scope.equals(otpScope))
            ..orderBy([(t) => OrderingTerm.desc(t.id)]))
          .watch();
}
