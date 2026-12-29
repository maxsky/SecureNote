// 同步引擎（docs/09-sync-protocol.md，docs/15-mobile-client.md 第 7 节）。普通流和私密流（M11）。
//
// 一次同步：拿租约 → 隔一段时间核对一次 meta → 普通流：拉取 → 推送 → 下载落后的正文 → 推送时生成了冲突副本就再来一轮
// → 给了解锁着的私密笔记本时，私密流照样走一遍 → 放租约。
// 推送：按队列顺序取，每批最多 10 个，同一条数据一批只放一个；第一次发出时定下请求内容，重试原样再发。
// 拉取：每一页的数据和游标在同一个事务里写；队列里还没推上去的字段不覆盖。
//
// 两条流的流程是同一份（这个文件），各自的表、请求内容、冲突副本在 sync_sides.dart 的两个「边」里。
// 私密流只在前台、服务端也处于解锁态时同步；后台的周期任务不给 Vault Key，只同步普通流。
// 验证码器的流（M13）同样只在前台、解锁着时同步（给了 [OtpCipher]），写法不同，在 otp_sync.dart。
import 'dart:async';
import 'dart:convert';

import 'package:drift/drift.dart';
import 'package:sn_api/sn_api.dart';
import 'package:sn_crypto/sn_crypto.dart' show DecryptError;
import 'package:sn_crypto/vault_items.dart' as vault_items;

import 'database.dart';
import 'ids.dart';
import 'ops.dart';
import 'otp_store.dart';
import 'records.dart';
import 'vault_ops.dart';

part 'otp_sync.dart';
part 'sync_sides.dart';

enum SyncStatus {
  /// 同步完成
  ok,

  /// 另一个连接（前台或后台）正在同步，这次没做
  busy,

  /// 连不上服务端
  offline,

  /// 会话失效，要重新登录（本地数据和待推送的改动都保留）
  needsLogin,

  /// 用的不是实例的规范地址（[SyncReport.canonicalOrigin]）
  wrongOrigin,

  /// 会话锁着屏（Web 的锁屏功能）
  sessionLocked,

  /// 今天的请求额度用完了，[SyncReport.retryAt] 之前不再请求
  paused,

  /// 地址上的已经不是登记的那个实例了，拒绝同步
  instanceChanged,

  /// 实例的版本比 App 要求的旧（或者遇到了它没有的接口 unknown_endpoint），拒绝同步，要先更新实例
  serverTooOld,

  /// 实例要求更新的 App（min_client_version、编辑器 schema），拒绝同步，要先更新 App
  appTooOld,

  /// 其它错误，见 [SyncReport.error]
  failed,
}

/// 私密流这一次的结果（给了 Vault Key 时才有）
enum VaultSyncOutcome {
  /// 同步完成
  synced,

  /// 服务端没有处于解锁态（`sync/head` 的 vault 为空，或者请求得到 423）：私密流这次没同步，本地的改动留着
  locked,
}

class SyncReport {
  SyncReport(
    this.status, {
    this.pulled = 0,
    this.pushed = 0,
    this.contents = 0,
    this.conflicts = 0,
    this.retryAt,
    this.canonicalOrigin,
    this.error,
    this.vault,
    this.vaultCleared,
    this.otp,
    this.otpClockOffset,
  });

  final SyncStatus status;

  /// 拉到的文件夹、笔记、附件、删除的条数（两条流合计）
  final int pulled;

  /// 推上去（得到结果）的变更数
  final int pushed;

  /// 下载的正文篇数
  final int contents;

  /// 生成的冲突副本、另存的新笔记
  final int conflicts;
  final DateTime? retryAt;
  final String? canonicalOrigin;
  final Object? error;

  /// 私密流的结果；这次没给 Vault Key 时为 null
  final VaultSyncOutcome? vault;

  /// 私密笔记本在别处重建过、本地的私密数据被清掉时：丢掉的待推送改动的条数，和要从缓存里删掉的附件
  final VaultCleared? vaultCleared;

  /// 验证码器的结果；这次没给 [OtpCipher] 时为 null
  final OtpSyncOutcome? otp;

  /// 服务端的时间减去本机的时间（毫秒），这次拉取验证码器时估算的；没拉到时为 null
  /// （docs/20-otp-authenticator-plan.md 第 5.4 节）
  final int? otpClockOffset;

  @override
  String toString() =>
      'SyncReport(${status.name}, pulled: $pulled, pushed: $pushed, contents: $contents, conflicts: $conflicts'
      '${vault == null ? '' : ', vault: ${vault!.name}'}${otp == null ? '' : ', otp: ${otp!.name}'}'
      '${error == null ? '' : ', error: $error'})';
}

typedef VaultCleared = ({int dropped, List<String> attachmentIds});

/// 冲突副本标题里的文字，跟实例的界面语言（和 Web 的 notes 文案一致）
class CopyTexts {
  const CopyTexts({required this.untitled, required this.conflictSuffix});

  static const zh = CopyTexts(untitled: '无标题', conflictSuffix: _zhSuffix);
  static const en = CopyTexts(untitled: 'Untitled', conflictSuffix: _enSuffix);

  static CopyTexts of(String language) => language == 'en' ? en : zh;

  final String untitled;
  final String Function(String stamp) conflictSuffix;

  static String _zhSuffix(String stamp) => '（冲突副本 $stamp）';
  static String _enSuffix(String stamp) => ' (conflicted copy $stamp)';

  /// 冲突副本的标题：原标题（没有时用「无标题」）加上「（冲突副本 月-日 时:分）」
  String conflictTitle(String title, int now) => '${title.isEmpty ? untitled : title}${conflictSuffix(copyStamp(now))}';
}

/// 冲突副本标题里的时间：月-日 时:分（本地时间，和 Web 的 copyStamp 一样）
String copyStamp(int now) {
  final date = DateTime.fromMillisecondsSinceEpoch(now);
  String pad(int value) => value.toString().padLeft(2, '0');
  return '${pad(date.month)}-${pad(date.day)} ${pad(date.hour)}:${pad(date.minute)}';
}

/// 别的连接（后台的周期任务）正在同步，等了一阵还占不到租约
class SyncBusyException implements Exception {
  const SyncBusyException();

  @override
  String toString() => 'SyncBusyException';
}

/// [SyncEngine.pushNow] 的结果
class PushOutcome {
  const PushOutcome.accepted() : accepted = true, status = null, code = null;
  const PushOutcome.refused(this.status, this.code) : accepted = false;

  /// 队列里这条数据的变更都推上去了（彻底删除时服务端说已经没有了也算）
  final bool accepted;

  /// 没被接受时服务端给的状态（rejected、conflict、gone……）和错误码
  final String? status;
  final String? code;

  @override
  String toString() => accepted ? 'PushOutcome.accepted' : 'PushOutcome.refused($status, $code)';
}

class _InstanceChanged implements Exception {}

/// 实例和 App 不能一起用（[SyncEngine.compatibility] 给出的原因）
class _Incompatible implements Exception {
  const _Incompatible(this.status);

  final SyncStatus status;
}

class _LeaseLost implements Exception {}

/// 服务端没有处于解锁态，私密流这次不同步
class _VaultLocked implements Exception {}

/// 被服务端拒绝、但过一会儿可以再试的错误码：数据库满了（删掉东西之后能存）、同一条数据正在别处修改
const _retryableRejections = {'database_full': Duration(minutes: 15), 'conflict': Duration(seconds: 30)};

class SyncEngine {
  SyncEngine({
    required this.db,
    required this.api,
    required this.instanceId,
    required this.owner,
    String language = 'zh-CN',
    int Function()? clock,
    this.leaseTtl = const Duration(minutes: 2),
    this.metaCheckInterval = const Duration(hours: 1),
    this.compatibility,
  }) : texts = CopyTexts.of(language),
       _clock = clock ?? (() => DateTime.now().millisecondsSinceEpoch);

  final StoreDatabase db;
  final ApiClient api;

  /// 登记的实例 id：meta 里的不一样就拒绝同步（docs/15-mobile-client.md 第 3.2 节）
  final String instanceId;

  /// 租约的持有者，每个连接一个（比如 `foreground-<随机数>`、`background-<随机数>`）
  final String owner;
  final CopyTexts texts;
  final Duration leaseTtl;
  final Duration metaCheckInterval;

  /// 读 meta 时核对实例和 App 能不能一起用（docs/10-api.md 第 1.1 节）：不能时返回 [SyncStatus.serverTooOld] 或
  /// [SyncStatus.appTooOld]，这次不同步，也不记下核对的时间（下次同步再查）。版本规则在 App 里，这里只管调用
  final SyncStatus? Function(Meta meta)? compatibility;
  final int Function() _clock;

  /// 一批最多几个变更（docs/09-sync-protocol.md 第 5 节）。一批整个被 400 拒绝时，这条流余下的改成一个一个推
  int _batchSize = 10;

  var _pulled = 0;
  var _pushed = 0;

  /// 这一轮拉取验证码器时估算的时钟偏差（服务端减本机，毫秒）
  int? _otpClockOffset;
  var _contents = 0;
  var _conflicts = 0;

  /// 同步一次。[priorityContent] 是要先下载正文的笔记（用户点开的）。
  /// 给了 [vault]（解锁着的私密笔记本）时，普通流之后接着同步私密流，[vaultPriority] 是私密笔记本里点开的笔记。
  /// 给了 [otp]（解锁着的验证码器）时最后同步验证码器；[otpOnly] 时只同步它（刚解锁、刚改过条目）。
  Future<SyncReport> sync({
    Set<String> priorityContent = const {},
    VaultCipher? vault,
    Set<String> vaultPriority = const {},
    OtpCipher? otp,
    bool otpOnly = false,
  }) async {
    if (!await _acquireLease()) return SyncReport(SyncStatus.busy);
    _pulled = _pushed = _contents = _conflicts = 0;
    _otpClockOffset = null;
    VaultSyncOutcome? vaultOutcome;
    VaultCleared? cleared;
    OtpSyncOutcome? otpOutcome;
    try {
      final state = await db.readState();
      if (state.pausedUntil case final until? when until > _clock()) {
        return _report(SyncStatus.paused, retryAt: DateTime.fromMillisecondsSinceEpoch(until));
      }
      await _checkMeta(state);
      if (!otpOnly) await _syncSide(_NormalSide(this), priorityContent);
      if (vault != null && !otpOnly) {
        cleared = await db.write(() => db.switchVaultKey(vault.vkId, now: _clock()));
        try {
          await _syncSide(_VaultSide(this, vault), vaultPriority);
          vaultOutcome = VaultSyncOutcome.synced;
        } on _VaultLocked {
          vaultOutcome = VaultSyncOutcome.locked;
        } on ApiException catch (error) {
          if (error.code != 'vault_locked') rethrow;
          vaultOutcome = VaultSyncOutcome.locked;
        } on StateError {
          // 同步途中在本机上了锁：Vault Key 已经清零，这一轮的私密流到此为止（写了一半的那一批随事务撤销）
          if (!vault.keyring.disposed) rethrow;
          vaultOutcome = VaultSyncOutcome.locked;
        }
      }
      if (otp != null) otpOutcome = await _syncOtp(otp);
      if (!otpOnly) await db.writeState(SyncStateCompanion(lastSyncedAt: Value(_clock())));
      return _report(SyncStatus.ok, vault: vaultOutcome, vaultCleared: cleared, otp: otpOutcome);
    } on ApiException catch (error) {
      return switch (error.kind) {
        ApiFailureKind.network || ApiFailureKind.cancelled => _report(SyncStatus.offline, error: error),
        ApiFailureKind.unauthenticated => _report(SyncStatus.needsLogin, error: error),
        ApiFailureKind.wrongOrigin => _report(
          SyncStatus.wrongOrigin,
          canonicalOrigin: error.canonicalOrigin,
          error: error,
        ),
        ApiFailureKind.sessionLocked => _report(SyncStatus.sessionLocked, error: error),
        _ when error.code == 'budget_exhausted' => await _pauseAll(error),
        // 实例没有这个接口：它的版本比 App 旧（docs/10-api.md 第 1.1 节）
        _ when error.code == 'unknown_endpoint' => _report(SyncStatus.serverTooOld, error: error),
        _ => _report(SyncStatus.failed, error: error),
      };
    } on _InstanceChanged {
      return _report(SyncStatus.instanceChanged);
    } on _Incompatible catch (incompatible) {
      return _report(incompatible.status);
    } on _LeaseLost {
      return _report(SyncStatus.busy);
    } finally {
      await _releaseLease();
    }
  }

  /// 一条流：拉取 → 推送 → 下载落后的正文；推送和全量重同步生成了冲突副本（新的待推送变更）时再来一轮
  Future<void> _syncSide(_Side side, Set<String> priority) async {
    _batchSize = 10;
    for (var round = 0; round < 3; round++) {
      // 先拉取再推送：拉取时队列里还有本地没推上去的正文，才认得出「正在改的笔记在别处进了回收站」
      // （保存正文成功时服务端不回元数据）
      await _pull(side);
      await _push(side);
      await _fetchContents(side, priority: priority);
      if (!await _hasPushable(side)) break;
    }
  }

  /// 马上下载一篇笔记的正文（用户点开了还没下载的笔记）。不需要租约：只写没有本地修改的正文。
  /// 返回 true 表示本地现在有这篇的正文了。
  Future<bool> fetchContentNow(String noteId) async {
    await _downloadContents(_NormalSide(this), [noteId]);
    return await db.contentById(noteId) != null;
  }

  /// 私密笔记本里的那一篇。存的是密文，不需要 Vault Key；服务端要处于解锁态
  Future<bool> fetchVaultContentNow(String noteId) async {
    await _downloadContents(_VaultSide(this, null), [noteId]);
    return await db.vaultContentById(noteId) != null;
  }

  // ---------------------------------------------------------------- 普通区和私密笔记本之间移动（第 9 节）

  /// 占住租约做完 [action]（移动：读出、转存附件、新建、删除原来的，期间不能有别的连接同步，免得半路推上去
  /// 原来那份没推完的改动）。附件传得久，租约每 30 秒续一次。别的连接正在同步时最多等 [wait]，还占不到就抛出
  /// [SyncBusyException]。前台自己的同步由调用方停住（它们和这里是同一个持有者）
  Future<T> hold<T>(Future<T> Function() action, {Duration wait = const Duration(seconds: 30)}) async {
    final deadline = _clock() + wait.inMilliseconds;
    while (!await _acquireLease()) {
      if (_clock() >= deadline) throw const SyncBusyException();
      await Future<void>.delayed(const Duration(seconds: 1));
    }
    final renew = Timer.periodic(const Duration(seconds: 30), (_) {
      unawaited(_acquireLease().catchError((Object _) => false));
    });
    try {
      return await action();
    } finally {
      renew.cancel();
      await _releaseLease();
    }
  }

  /// 马上把 [entityId] 在 [scope]（normal、vault）排着的变更推上去，一个一个推，不碰别的数据。在 [hold] 里用。
  /// 被接受的（ok、adjusted；彻底删除时 gone 也算）和平时一样写进本地、移出队列；第一个没被接受的停下，
  /// 它原样留在队列里，返回服务端的结果，由调用方决定撤销还是留着下次推。连不上、私密笔记本被锁上（423）之类的
  /// 错误照常抛出 [ApiException]。[vault]：推私密流的新建时给（正文的版本号对不上时要重新加密）
  Future<PushOutcome> pushNow(String scope, String entityId, {VaultCipher? vault}) async {
    if (!await _acquireLease()) throw const SyncBusyException();
    final _Side side = scope == vaultScope ? _VaultSide(this, vault) : _NormalSide(this);
    while (true) {
      final row =
          await (_pendingOf(side)
                ..where((t) => t.entityId.equals(entityId))
                ..orderBy([(t) => OrderingTerm.asc(t.seq)])
                ..limit(1))
              .getSingleOrNull();
      if (row == null) return const PushOutcome.accepted();
      final wire = await db.write(() async {
        if (row.wire case final frozen?) return jsonDecode(frozen) as Map<String, Object?>;
        final wire = await side.freeze(row);
        if (wire == null) {
          await _deleteRow(row);
        } else {
          await (db.update(
            db.pendingMutations,
          )..where((t) => t.seq.equals(row.seq))).write(PendingMutationsCompanion(wire: Value(jsonEncode(wire))));
        }
        return wire;
      });
      if (wire == null) continue;
      final push = await api.pushMutations(side.scope, [wire]);
      final result = push.results.where((result) => result.mutationId == row.mutationId).firstOrNull;
      if (result == null) return const PushOutcome.refused('missing', null);
      _pushed++;
      switch (result.status) {
        case MutationStatusKnown(value: MutationStatusValue.ok || MutationStatusValue.adjusted):
          // 彻底删除文件夹没删完：同一个变更再发一次
          if (result.hasMore) continue;
          await db.write(() async {
            await _deleteRow(row);
            await side.accepted(_Outgoing(row, wire), result);
          });
        case MutationStatusKnown(value: MutationStatusValue.gone) when MutationKind.isPurge(row.type):
          await db.write(() => _deleteRow(row));
        default:
          return PushOutcome.refused(result.status.toJson(), result.error?.code.toJson());
      }
    }
  }

  SyncReport _report(
    SyncStatus status, {
    DateTime? retryAt,
    String? canonicalOrigin,
    Object? error,
    VaultSyncOutcome? vault,
    VaultCleared? vaultCleared,
    OtpSyncOutcome? otp,
  }) => SyncReport(
    status,
    pulled: _pulled,
    pushed: _pushed,
    contents: _contents,
    conflicts: _conflicts,
    retryAt: retryAt,
    canonicalOrigin: canonicalOrigin,
    error: error,
    vault: vault,
    vaultCleared: vaultCleared,
    otp: otp,
    otpClockOffset: _otpClockOffset,
  );

  Future<SyncReport> _pauseAll(ApiException error) async {
    final until = _clock() + (error.retryAfter ?? const Duration(hours: 1)).inMilliseconds;
    await db.writeState(SyncStateCompanion(pausedUntil: Value(until)));
    return _report(SyncStatus.paused, retryAt: DateTime.fromMillisecondsSinceEpoch(until), error: error);
  }

  // ---------------------------------------------------------------- 租约

  /// 原子地占住租约：没人持有、已经过期、或者本来就是自己的。只用一条 UPDATE，不先读再写，
  /// 两个连接同时来也只有一个能成。
  Future<bool> _acquireLease() async {
    final now = _clock();
    final changed = await db.customUpdate(
      'UPDATE sync_lease SET owner = ?, expires_at = ? WHERE id = 1 AND (owner IS NULL OR owner = ? OR expires_at <= ?)',
      variables: [
        Variable.withString(owner),
        Variable.withInt(now + leaseTtl.inMilliseconds),
        Variable.withString(owner),
        Variable.withInt(now),
      ],
      updates: {db.syncLease},
    );
    return changed == 1;
  }

  /// 每做一步续一次。租约已经过期并被别人拿走时停下，免得两个连接一起写
  Future<void> _renewLease() async {
    final changed = await db.customUpdate(
      'UPDATE sync_lease SET expires_at = ? WHERE id = 1 AND owner = ?',
      variables: [Variable.withInt(_clock() + leaseTtl.inMilliseconds), Variable.withString(owner)],
      updates: {db.syncLease},
    );
    if (changed != 1) throw _LeaseLost();
  }

  Future<void> _releaseLease() => db.customUpdate(
    'UPDATE sync_lease SET owner = NULL, expires_at = 0 WHERE id = 1 AND owner = ?',
    variables: [Variable.withString(owner)],
    updates: {db.syncLease},
  );

  // ---------------------------------------------------------------- meta

  /// 隔一段时间核对一次：地址上还是不是登记的那个实例；顺带更新前台探测的间隔、附件启用没有和附件的限额
  /// （选文件时先在本机检查，docs/11-attachments.md 第 5 节）、能不能分享（笔记页的分享按钮）、
  /// 能不能代取外部图片（设置里的「安全加载」）
  Future<void> _checkMeta(SyncStateRow state) async {
    final checked = state.metaCheckedAt;
    if (checked != null && _clock() - checked < metaCheckInterval.inMilliseconds) return;
    final meta = await api.call((api) => api.instance.getMeta());
    if (meta.instanceId != instanceId) throw _InstanceChanged();
    if (compatibility?.call(meta) case final status?) throw _Incompatible(status);
    final attachments = meta.capabilities.contains(Capability.attachments);
    Limits? limits;
    if (attachments) {
      try {
        limits = (await api.call((api) => api.instance.getInstanceSettings())).limits;
      } on ApiException catch (error) {
        // 读不到限额不妨碍同步：上传时只靠服务端检查。连不上、会话失效照常报出去
        if (error.kind != ApiFailureKind.api && error.kind != ApiFailureKind.unexpected) rethrow;
      }
    }
    await db.writeState(
      SyncStateCompanion(
        metaCheckedAt: Value(_clock()),
        pollIntervalSec: Value(meta.clientHints.syncPollIntervalSec.clamp(15, 3600)),
        attachmentsEnabled: Value(attachments),
        sharesEnabled: Value(meta.capabilities.contains(Capability.shares)),
        otpCapable: Value(meta.capabilities.contains(Capability.otp)),
        externalImageProxy: Value(meta.capabilities.contains(Capability.externalImageProxy)),
        vaultPasswordReset: Value(meta.capabilities.contains(Capability.vaultPasswordReset)),
        attachmentMaxBytes: limits == null ? const Value.absent() : Value(limits.attachmentMaxBytes),
        allowVideoUpload: limits == null ? const Value.absent() : Value(limits.allowVideoUpload),
      ),
    );
  }

  // ---------------------------------------------------------------- 推送

  SimpleSelectStatement<$PendingMutationsTable, PendingRow> _pendingOf(_Side side) =>
      db.select(db.pendingMutations)..where((t) => t.scope.equals(side.scopeName));

  Future<bool> _hasPushable(_Side side) async {
    final now = _clock();
    final state = await db.readState();
    if (state.pushPausedUntil case final until? when until > now) return false;
    final row =
        await (_pendingOf(side)
              ..where((t) => t.rejectedCode.isNull() & (t.retryAt.isNull() | t.retryAt.isSmallerOrEqualValue(now)))
              ..limit(1))
            .getSingleOrNull();
    return row != null;
  }

  Future<void> _push(_Side side) async {
    while (true) {
      final state = await db.readState();
      if (state.pushPausedUntil case final until? when until > _clock()) return;
      await _renewLease();
      final batch = await db.write(() => _nextBatch(side));
      if (batch.isEmpty) return;
      final SyncPush push;
      try {
        push = await api.pushMutations(side.scope, [for (final item in batch) item.wire]);
      } on ApiException catch (error) {
        if (await _pushFailed(side, error, batch)) continue;
        return;
      }
      final byId = {for (final result in push.results) result.mutationId: result};
      for (final item in batch) {
        final result = byId[item.row.mutationId];
        if (result == null) continue;
        _pushed++;
        await db.write(() => _applyResult(side, item, result));
      }
    }
  }

  /// 整批推送失败。返回 true 表示接着推（改成一个一个推了），false 表示这次不推了；连不上之类的错误照常抛出。
  Future<bool> _pushFailed(_Side side, ApiException error, List<_Outgoing> batch) async {
    final now = _clock();
    if (error.status == 400) {
      // 请求整个被拒（某个变更的字段超出了接口的长度限制）：一个一个推，找出是哪个
      if (batch.length > 1) {
        _batchSize = 1;
        return true;
      }
      await db.write(() => _rejected(side, batch.single, error.code ?? 'invalid_request'));
      return true;
    }
    if (error.code case 'write_protected' || 'quota_exhausted' || 'rate_limited') {
      final until = now + (error.retryAfter ?? const Duration(minutes: 15)).inMilliseconds;
      await db.writeState(SyncStateCompanion(pushPausedUntil: Value(until), pushPauseReason: Value(error.code)));
      return false;
    }
    // 私密笔记本被锁上了：不算这些变更推失败，留着等下次解锁
    if (error.code == 'vault_locked') throw error;
    await db.write(() async {
      for (final item in batch) {
        await (db.update(db.pendingMutations)..where((t) => t.seq.equals(item.row.seq))).write(
          PendingMutationsCompanion(
            attempts: Value(item.row.attempts + 1),
            lastError: Value(error.code ?? error.kind.name),
          ),
        );
      }
    });
    throw error;
  }

  /// 取下一批：按队列顺序，同一条数据只取最前面的那个，遇到这一批里已经有的数据就停（不打乱顺序）。
  /// 还没发过的在这里定下请求内容并写回队列。
  Future<List<_Outgoing>> _nextBatch(_Side side) async {
    final now = _clock();
    final rows = await (_pendingOf(side)..orderBy([(t) => OrderingTerm.asc(t.seq)])).get();
    final batch = <_Outgoing>[];
    final inBatch = <String>{};
    final skipped = <String>{};
    for (final row in rows) {
      if (batch.length >= _batchSize) break;
      if (skipped.contains(row.entityId)) continue;
      if (row.rejectedCode != null || (row.retryAt != null && row.retryAt! > now)) {
        skipped.add(row.entityId);
        continue;
      }
      if (inBatch.contains(row.entityId)) break;
      var wire = row.wire == null ? null : jsonDecode(row.wire!) as Map<String, Object?>;
      if (wire == null) {
        wire = await side.freeze(row);
        if (wire == null) {
          // 本地已经没有这条数据了（比如被彻底删除），这个变更没用了
          await (db.delete(db.pendingMutations)..where((t) => t.seq.equals(row.seq))).go();
          continue;
        }
        await (db.update(
          db.pendingMutations,
        )..where((t) => t.seq.equals(row.seq))).write(PendingMutationsCompanion(wire: Value(jsonEncode(wire))));
      }
      inBatch.add(row.entityId);
      batch.add(_Outgoing(row, wire));
    }
    return batch;
  }

  Future<void> _deleteRow(PendingRow row) => (db.delete(db.pendingMutations)..where((t) => t.seq.equals(row.seq))).go();

  /// 处理一个变更的结果（docs/09-sync-protocol.md 第 5.2 节）
  Future<void> _applyResult(_Side side, _Outgoing item, MutationResult result) async {
    final row = item.row;
    switch (result.status) {
      case MutationStatusKnown(value: MutationStatusValue.ok || MutationStatusValue.adjusted):
        // 彻底删除文件夹没删完：同一个变更再发一次，接着删
        if (result.hasMore) return;
        await _deleteRow(row);
        await side.accepted(item, result);
      case MutationStatusKnown(value: MutationStatusValue.conflict):
        await _deleteRow(row);
        if (await side.conflict(item, result)) _conflicts++;
      case MutationStatusKnown(value: MutationStatusValue.gone):
        if (await side.gone(item)) _conflicts++;
      case MutationStatusKnown(value: MutationStatusValue.rejected):
        await _rejected(side, item, result.error?.code.toJson() ?? 'invalid_request');
      default:
        // 不认识的状态（服务端比 App 新）：留着，下次再试
        await (db.update(db.pendingMutations)..where((t) => t.seq.equals(row.seq))).write(
          PendingMutationsCompanion(
            retryAt: Value(_clock() + const Duration(minutes: 15).inMilliseconds),
            lastError: const Value('unknown_status'),
          ),
        );
    }
  }

  /// 被拒绝。能过一会儿再试的（数据库满了等）到时候自动重推；其余的（标题、正文超长等）本地的改动原样留着，
  /// 新建的也不删：这条数据停下不推，记一条通知，等用户修改后再存（重新推）或者放弃（恢复成服务端的样子）。
  Future<void> _rejected(_Side side, _Outgoing item, String code) async {
    final row = item.row;
    final now = _clock();
    if (_retryableRejections[code] case final wait?) {
      await (db.update(db.pendingMutations)..where((t) => t.seq.equals(row.seq))).write(
        PendingMutationsCompanion(retryAt: Value(now + wait.inMilliseconds), lastError: Value(code)),
      );
      return;
    }
    // 彻底删除被拒绝：本地已经删了，没有什么可以留给用户改的
    if (MutationKind.isPurge(row.type)) {
      await _deleteRow(row);
      return;
    }
    // 服务端没有执行它，请求内容不用保留：用户改了之后按新的样子重新定
    await (db.update(db.pendingMutations)..where((t) => t.seq.equals(row.seq))).write(
      PendingMutationsCompanion(
        wire: const Value(null),
        rejectedCode: Value(code),
        lastError: Value(code),
        attempts: Value(row.attempts + 1),
      ),
    );
    await db.addNotice(
      NoticeKind.rejected,
      entity: row.entity,
      entityId: row.entityId,
      title: await side.noticeTitle(row),
      code: code,
      now: now,
      scope: side.scopeName,
    );
  }

  // ---------------------------------------------------------------- 拉取

  Future<void> _pull(_Side side) async {
    final head = await api.call((api) => api.sync.getSyncHead());
    final headSeq = side.headOf(head);
    if (headSeq == null) throw _VaultLocked();
    var position = side.positionOf(await db.readState());
    if ((position.epoch != null && head.epoch != position.epoch) || headSeq < position.cursor) {
      position = await _beginResync(side);
    }
    if (position.resyncGen == null && headSeq == position.cursor) return;
    while (true) {
      await _renewLease();
      final SyncChanges page;
      try {
        page = await api.call((api) => api.sync.getSyncChanges(scope: side.scope, cursor: position.cursor));
      } on ApiException catch (error) {
        if (error.status != 410) rethrow;
        // 游标失效（离线太久，或者数据库被恢复到了过去）：全量重同步
        position = await _beginResync(side);
        continue;
      }
      if (position.epoch != null && page.epoch != position.epoch) {
        position = await _beginResync(side);
        continue;
      }
      final gen = position.resyncGen;
      await db.write(() async {
        _pulled += await side.applyPage(page, gen);
        await db.writeState(side.moveTo(cursor: Value(page.nextCursor), epoch: Value(page.epoch)));
      });
      position = side.positionOf(await db.readState());
      if (!page.hasMore) break;
    }
    if (position.resyncGen case final gen?) await _finishResync(side, gen);
  }

  /// 开始全量重同步（第 8.3 节）：游标清零，从头拉；拉到的都记下这一轮的编号，拉完后按编号找出服务端已经没有的。
  Future<_Position> _beginResync(_Side side) async {
    await db.writeState(side.moveTo(cursor: const Value(0), epoch: const Value(null), resyncGen: Value(_clock())));
    return side.positionOf(await db.readState());
  }

  Future<void> _finishResync(_Side side, int gen) async {
    // 1. 本地有没推上去的正文、服务端也还有的笔记：内容和服务端一样就不用推了，不一样的另存成冲突副本。
    //    数据库被恢复到过去之后，版本号可能对得上而内容不同，所以比内容，不比版本号
    final dirty = await side.dirtyContentIds(gen);
    for (var i = 0; i < dirty.length; i += 50) {
      var queue = dirty.sublist(i, (i + 50).clamp(0, dirty.length));
      while (queue.isNotEmpty) {
        await _renewLease();
        final ids = queue;
        final page = await api.call(
          (api) => api.sync.getSyncContents(
            body: SyncContentsRequest(scope: side.scope, ids: ids),
          ),
        );
        await db.write(() async {
          _conflicts += await side.settleAfterResync(page);
        });
        queue = page.remainingIds;
      }
    }

    // 2. 服务端已经没有的：队列里有改动的改成新建推上去，其余从本地删掉。剩下的正文重新下载
    await db.write(() async {
      await side.finishResyncGone(gen, _clock());
      await side.markContentsStale();
      await db.writeState(side.moveTo(resyncGen: const Value(null)));
    });
  }

  // ---------------------------------------------------------------- 正文

  /// 下载本地落后的正文：没有本地修改、本地没有或者版本比服务端旧的。用户点开的排在最前，其余按编辑时间从新到旧。
  Future<void> _fetchContents(_Side side, {Set<String> priority = const {}}) async {
    final ids = await side.staleContentIds();
    if (ids.isEmpty) return;
    final ordered = [...ids.where(priority.contains), ...ids.where((id) => !priority.contains(id))];
    for (var i = 0; i < ordered.length; i += 50) {
      await _renewLease();
      await _downloadContents(side, ordered.sublist(i, (i + 50).clamp(0, ordered.length)));
    }
  }

  /// 按 sync/contents 的分页取完这些 id 的正文（每次最多 50 个，服务端按字节数再切）
  Future<void> _downloadContents(_Side side, List<String> ids) async {
    var queue = ids;
    while (queue.isNotEmpty) {
      final request = queue;
      final page = await api.call(
        (api) => api.sync.getSyncContents(
          body: SyncContentsRequest(scope: side.scope, ids: request),
        ),
      );
      await db.write(() async {
        _contents += await side.storeContents(page);
      });
      queue = page.remainingIds;
    }
  }
}

/// 一个要发出去的变更：队列里的那一行和定下的请求内容
class _Outgoing {
  _Outgoing(this.row, this.wire);
  final PendingRow row;
  final Map<String, Object?> wire;
}

/// 一条流在同步状态里的位置
class _Position {
  const _Position({required this.epoch, required this.cursor, required this.resyncGen});
  final int? epoch;
  final int cursor;
  final int? resyncGen;
}

/// 服务端的附件元数据写进本地的附件表用的值。[gen] 是全量重同步这一轮的编号（没在做时为 null）
AttachmentsCompanion attachmentCompanionOf(Attachment a, {int? gen}) => AttachmentsCompanion(
  id: Value(a.id),
  kind: Value(a.kind.toJson()),
  status: Value(a.status.toJson()),
  size: Value(a.size),
  name: Value(a.name),
  mime: Value(a.mime),
  width: Value(a.width),
  height: Value(a.height),
  durationMs: Value(a.durationMs),
  sha256: Value(a.sha256),
  hasThumb: Value(a.hasThumb),
  createdAt: Value(a.createdAt),
  changeSeq: Value(a.changeSeq),
  seenGen: gen == null ? const Value.absent() : Value(gen),
);
