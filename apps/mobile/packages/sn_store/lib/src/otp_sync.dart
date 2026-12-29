part of 'sync_engine.dart';

// 验证码器的流（M13，docs/09-sync-protocol.md 第 12 节）。和笔记的两条流分开写：条目只有 id、版本、密文，没有字段级的
// 待推送队列，冲突时交给 OTPWard 按字段合并后再推，不出冲突副本（docs/06-crypto-spec.md 第 9.6 节）。
//
// 拉取：游标是「序号加 id」。每一条先核对（解得开、版本不比本机见过的旧）再收；本机有没推上去的改动时当场合并。
// 墓碑：本机这份算删除、并且删除满「保留天数 − 1 天」才删掉，否则留着、标出来。保留天数按这一轮拉完时本机的设置算：
// 别处调短了保留天数、接着彻底删除的，设置和墓碑可能在同一轮里先后到。
// 推送：有改动的整份发出，基准是 base；版本号不是 base + 1（本地连改了几次）时先拉回 base + 1。冲突时拿服务端给的那一份
// 合并，再来一轮。

/// 验证码器这一次的结果（给了 [OtpCipher] 时才有）
enum OtpSyncOutcome {
  /// 同步完成
  synced,

  /// 服务端没有处于解锁态（423 otp_locked），或者同步途中在本机上了锁
  locked,

  /// 服务端没有启用验证码器（404）
  absent,

  /// 本地的数据属于另一个验证码器（别处停用后重新启用过）：不同步，由界面处理
  replaced,
}

class _OtpReplaced implements Exception {
  const _OtpReplaced();
}

/// 删除满「保留天数」减去这么久，才跟着服务端的墓碑删掉本机的（多留 1 天容忍各台手机的时钟误差）
const _otpTombstoneSlack = Duration(days: 1);

/// 推送被拒绝之后多久再试
const _otpRetry = {'too_many_items': Duration(minutes: 15), 'database_full': Duration(minutes: 15)};

String _b64url(Uint8List bytes) => base64Url.encode(bytes).replaceAll('=', '');

Uint8List _unb64url(String text) => base64Url.decode(base64Url.normalize(text));

bool _sameBytes(Uint8List a, Uint8List b) {
  if (a.length != b.length) return false;
  for (var i = 0; i < a.length; i++) {
    if (a[i] != b[i]) return false;
  }
  return true;
}

extension _OtpSync on SyncEngine {
  Future<OtpSyncOutcome> _syncOtp(OtpCipher otp) async {
    try {
      for (var round = 0; round < 3; round++) {
        await _pullOtp(otp);
        if (!await _pushOtp(otp)) break;
      }
      return OtpSyncOutcome.synced;
    } on _OtpReplaced {
      return OtpSyncOutcome.replaced;
    } on ApiException catch (error) {
      if (error.code == 'otp_locked') return OtpSyncOutcome.locked;
      if (error.status == 404 && error.code == 'not_found') return OtpSyncOutcome.absent;
      rethrow;
    } on StateError {
      // 同步途中在本机上了锁：根密钥已经清零，写了一半的那一批随事务撤销
      return OtpSyncOutcome.locked;
    }
  }

  // ---------------------------------------------------------------- 拉取

  Future<void> _pullOtp(OtpCipher otp) async {
    final state = await db.readState();
    if (state.otpId != otp.otpId) {
      if (state.otpId != null) throw const _OtpReplaced();
      await db.writeState(SyncStateCompanion(otpId: Value(otp.otpId)));
    }
    var cursor = state.otpCursor;
    var after = state.otpAfter;
    var gen = state.otpResyncGen;
    var epoch = state.otpEpoch;
    // 墓碑到了、本机这份也删了，只是按拉取前的保留天数还不够久：拉完再按最新的设置判断一次
    final tooYoung = <String>{};
    while (true) {
      final OtpChanges page;
      final sentAt = _clock();
      try {
        page = await api.call((api) => api.otp.getOtpChanges(cursor: cursor, after: after));
      } on ApiException catch (error) {
        if (error.code != 'cursor_expired' || (cursor == 0 && after == null)) rethrow;
        gen = await _startOtpResync();
        (cursor, after) = (0, null);
        continue;
      }
      // 时钟偏差：服务端的时间对着请求前后的中点（误差不超过往返时间的一半）
      if (page.serverTime case final serverTime?) _otpClockOffset = serverTime - (sentAt + _clock()) ~/ 2;
      // 实例从备份恢复过（纪元变了）：从头重新拉
      if (epoch != null && page.epoch != epoch && gen == null) {
        gen = await _startOtpResync();
        (cursor, after, epoch) = (0, null, page.epoch);
        continue;
      }
      await db.transaction(() async {
        for (final item in page.items) {
          await _receiveOtp(otp, item.id, item.version, _unb64url(item.data), item.changeSeq, gen);
        }
        for (final deleted in page.deleted) {
          if (!await _otpTombstone(otp, deleted.id, settle: false)) tooYoung.add(deleted.id);
        }
        await db.writeState(
          SyncStateCompanion(
            otpCursor: Value(page.nextCursor),
            otpAfter: Value(page.nextAfter),
            otpEpoch: Value(page.epoch),
          ),
        );
      });
      _pulled += page.items.length + page.deleted.length;
      (cursor, after, epoch) = (page.nextCursor, page.nextAfter, page.epoch);
      if (!page.hasMore) break;
    }
    if (gen != null) {
      // 全量重同步拉完：在服务端上过（base > 0）、这一轮没拉到的，服务端已经没有了，按墓碑处理
      final stale = await (db.select(
        db.otpItems,
      )..where((t) => t.base.isBiggerThanValue(0) & t.seenGen.equals(gen!).not())).get();
      await db.transaction(() async {
        for (final row in stale) {
          if (!await _otpTombstone(otp, row.id, settle: false)) tooYoung.add(row.id);
        }
        await db.writeState(const SyncStateCompanion(otpResyncGen: Value(null)));
      });
    }
    if (tooYoung.isEmpty) return;
    await db.transaction(() async {
      for (final id in tooYoung) {
        await _otpTombstone(otp, id);
      }
    });
  }

  /// 本机此刻生效的「最近删除」保留天数（设置记录在本地库里，和条目一样是密文）
  Future<int> _otpRetentionDays(OtpCipher otp) async {
    final rows = await db.select(db.otpItems).get();
    return OtpRetention.effective([for (final row in rows) otp.inspect(row.id, row.version, row.envelope)]);
  }

  Future<int> _startOtpResync() async {
    final gen = _clock();
    await db.writeState(
      SyncStateCompanion(otpResyncGen: Value(gen), otpCursor: const Value(0), otpAfter: const Value(null)),
    );
    return gen;
  }

  Future<void> _otpNotice(String kind, String id, {String? code}) async {
    // 同一条、同一种还没看过的通知只留一条
    final existing =
        await (db.select(db.syncNotices)
              ..where(
                (t) => t.scope.equals(otpScope) & t.kind.equals(kind) & t.entityId.equals(id) & t.seen.equals(false),
              )
              ..limit(1))
            .getSingleOrNull();
    if (existing != null) return;
    await db
        .into(db.syncNotices)
        .insert(
          SyncNoticesCompanion.insert(
            kind: kind,
            entity: const Value(otpEntity),
            scope: const Value(otpScope),
            entityId: Value(id),
            title: '',
            code: Value(code),
            createdAt: _clock(),
          ),
        );
  }

  /// 收下服务端的一份（拉取到的，或者推送冲突时服务端给的那一份）。在事务里调用。返回是否收下了
  Future<bool> _receiveOtp(OtpCipher otp, String id, int version, Uint8List data, int changeSeq, int? gen) async {
    // 防回滚：比本机见过的旧，不收；和见过的同一版、密文却不一样（服务端把被拒的那一份换了进来），也不收
    final seenRow = await db.otpSeenRow(id);
    if (seenRow != null && version < seenRow.maxVersion) {
      await _otpNotice(OtpNoticeKind.rollback, id);
      await _otpSeenIn(id, gen);
      return false;
    }
    final seenDigest = seenRow?.digest;
    if (seenRow != null &&
        version == seenRow.maxVersion &&
        seenDigest != null &&
        !_sameBytes(seenDigest, otpDigest(data))) {
      await _otpNotice(OtpNoticeKind.swapped, id);
      await _otpSeenIn(id, gen);
      return false;
    }
    final remote = otp.inspect(id, version, data);
    if (remote == null) {
      await _otpNotice(OtpNoticeKind.invalid, id);
      await _otpSeenIn(id, gen);
      return false;
    }
    await db.noteOtpVersion(id, version, data);
    final local = await db.otpItem(id);
    final seen = gen == null ? const Value<int>.absent() : Value(gen);
    if (local == null) {
      await db
          .into(db.otpItems)
          .insert(
            OtpItemsCompanion.insert(
              id: id,
              version: version,
              envelope: data,
              base: Value(version),
              changeSeq: Value(changeSeq),
              seenGen: seen,
            ),
          );
      return true;
    }
    final row = db.update(db.otpItems)..where((t) => t.id.equals(id));
    if (!local.dirty && !local.purge) {
      await row.write(
        OtpItemsCompanion(
          version: Value(version),
          envelope: Value(data),
          base: Value(version),
          changeSeq: Value(changeSeq),
          seenGen: seen,
          serverDeleted: const Value(false),
          pushId: const Value(null),
          retryAt: const Value(null),
        ),
      );
      return true;
    }
    // 就是本机推上去的那一份（推送的响应丢了，下次拉取先拿到了）：算推上去了
    if (local.dirty && version == local.version && _sameBytes(data, local.envelope)) {
      await row.write(
        OtpItemsCompanion(
          base: Value(version),
          dirty: const Value(false),
          changeSeq: Value(changeSeq),
          seenGen: seen,
          pushId: const Value(null),
          retryAt: const Value(null),
        ),
      );
      return true;
    }
    // 就是本机改动所基于的那一份（全量重同步又拉到了）
    if (version == local.base) {
      await row.write(OtpItemsCompanion(changeSeq: Value(changeSeq), seenGen: seen));
      return true;
    }
    // 要彻底删除的这一条别处又改过：以服务端的为准，不删了（再满保留天数时再删）
    if (!local.dirty) {
      await row.write(
        OtpItemsCompanion(
          version: Value(version),
          envelope: Value(data),
          base: Value(version),
          changeSeq: Value(changeSeq),
          seenGen: seen,
          purge: const Value(false),
          pushId: const Value(null),
        ),
      );
      return true;
    }
    // 本机有没推上去的改动：按字段合并，结果在服务端版本加 1，接着推
    try {
      final merged = otp.merge(
        id,
        localVersion: local.version,
        local: local.envelope,
        remoteVersion: version,
        remote: data,
      );
      await row.write(
        OtpItemsCompanion(
          version: Value(merged.version),
          envelope: Value(merged.envelope),
          base: Value(version),
          changeSeq: Value(changeSeq),
          seenGen: seen,
          serverDeleted: const Value(false),
          pushId: const Value(null),
          retryAt: const Value(null),
        ),
      );
      if (merged.keptAfterDelete) await _otpNotice(OtpNoticeKind.keptAfterDelete, id);
    } on OtpMergeException catch (error) {
      // 合并不了（一边是更新的格式、类型不同，本机的是换恢复密钥之前的旧钥匙加密的）：以服务端的为准
      await row.write(
        OtpItemsCompanion(
          version: Value(version),
          envelope: Value(data),
          base: Value(version),
          dirty: const Value(false),
          changeSeq: Value(changeSeq),
          seenGen: seen,
          serverDeleted: const Value(false),
          pushId: const Value(null),
          retryAt: const Value(null),
        ),
      );
      await _otpNotice(
        OtpNoticeKind.mergeFailed,
        id,
        code: error.reason == OtpMergeException.staleKey ? OtpMergeException.staleKey : null,
      );
    }
    return true;
  }

  /// 全量重同步时服务端还有这一条（只是没收下）：别当成服务端已经删了
  Future<void> _otpSeenIn(String id, int? gen) async {
    if (gen == null) return;
    await (db.update(db.otpItems)..where((t) => t.id.equals(id))).write(OtpItemsCompanion(seenGen: Value(gen)));
  }

  /// 服务端彻底删除了 [id]。在事务里调用。[settle] 为 false 时，本机这份已删除、只是还不够久的先不处理，
  /// 返回 false，由调用方拉完之后再调一次；别的情况都当场处理完，返回 true
  Future<bool> _otpTombstone(OtpCipher otp, String id, {bool settle = true}) async {
    final local = await db.otpItem(id);
    if (local == null) return true;
    final state = otp.inspect(id, local.version, local.envelope);
    final deleted = state != null && state.deleted && !local.dirty;
    if (deleted) {
      final days = await _otpRetentionDays(otp);
      final age = Duration(days: days) - _otpTombstoneSlack;
      if (_clock() - state.deletedAt >= age.inMilliseconds) {
        await (db.delete(db.otpItems)..where((t) => t.id.equals(id))).go();
        return true;
      }
      if (!settle) return false;
    }
    // 本机这份还不该删（没删除、刚删不久，或者有没推上去的改动）：留着，不再推，提示主人
    await (db.update(db.otpItems)..where((t) => t.id.equals(id))).write(
      const OtpItemsCompanion(serverDeleted: Value(true), purge: Value(false), pushId: Value(null)),
    );
    await _otpNotice(OtpNoticeKind.serverDeleted, id);
    return true;
  }

  // ---------------------------------------------------------------- 推送

  /// 推一轮。返回是否还有要推的（冲突合并之后的）
  Future<bool> _pushOtp(OtpCipher otp) async {
    final now = _clock();
    final rows =
        await (db.select(db.otpItems)
              ..where(
                (t) =>
                    (t.dirty.equals(true) | t.purge.equals(true)) &
                    t.serverDeleted.equals(false) &
                    (t.retryAt.isNull() | t.retryAt.isSmallerOrEqualValue(now)),
              )
              ..orderBy([(t) => OrderingTerm.asc(t.id)]))
            .get();
    var again = false;
    for (var i = 0; i < rows.length; i += _batchSize) {
      final batch = rows.sublist(i, (i + _batchSize).clamp(0, rows.length));
      final frozen = await db.transaction(() async {
        return [for (final row in batch) await _freezeOtp(otp, row)];
      });
      final push = await api.call(
        (api) => api.otp.pushOtp(body: OtpPushRequest(mutations: [for (final f in frozen) f.mutation])),
      );
      for (final f in frozen) {
        final result = push.results.where((r) => r.mutationId == f.mutation.mutationId).firstOrNull;
        if (result == null) continue;
        _pushed++;
        if (await db.transaction(() => _otpResult(otp, f, result))) again = true;
      }
    }
    return again;
  }

  /// 定下这一条要发出的变更：版本号拉回 base + 1，记下变更 id。在事务里调用
  Future<({OtpMutation mutation, OtpItemRow row})> _freezeOtp(OtpCipher otp, OtpItemRow row) async {
    if (row.purge && !row.dirty) {
      final pushId = row.pushId ?? newMutationId();
      if (row.pushId == null) {
        await (db.update(
          db.otpItems,
        )..where((t) => t.id.equals(row.id))).write(OtpItemsCompanion(pushId: Value(pushId)));
      }
      return (
        mutation: OtpMutation(mutationId: pushId, type: OtpMutationType.itemPurge, id: row.id, baseVersion: row.base),
        row: row.copyWith(pushId: Value(pushId)),
      );
    }
    var current = row;
    final target = row.base + 1;
    if (row.version != target || row.pushId == null) {
      final envelope = row.version == target ? row.envelope : otp.reseal(row.id, row.version, row.envelope, target);
      current = row.copyWith(version: target, envelope: envelope, pushId: Value(newMutationId()));
      await (db.update(db.otpItems)..where((t) => t.id.equals(row.id))).write(
        OtpItemsCompanion(
          version: Value(current.version),
          envelope: Value(current.envelope),
          pushId: Value(current.pushId),
        ),
      );
    }
    return (
      mutation: OtpMutation(
        mutationId: current.pushId!,
        type: OtpMutationType.itemPut,
        id: row.id,
        baseVersion: row.base,
        data: _b64url(current.envelope),
      ),
      row: current,
    );
  }

  /// 处理一条推送的结果。在事务里调用。返回是否要再推一轮（冲突合并过）
  Future<bool> _otpResult(
    OtpCipher otp,
    ({OtpMutation mutation, OtpItemRow row}) sent,
    OtpMutationResult result,
  ) async {
    final id = sent.row.id;
    final local = await db.otpItem(id);
    if (local == null) return false;
    final row = db.update(db.otpItems)..where((t) => t.id.equals(id));
    // 发出之后本机又改过（变更 id 被清掉或换了）
    final unchanged = local.pushId == sent.mutation.mutationId;
    final purge = sent.mutation.type == OtpMutationType.itemPurge;
    switch (result.status) {
      case OtpMutationResultStatusKnown(value: OtpMutationResultStatusValue.ok):
        if (purge) {
          if (unchanged && !local.dirty) await (db.delete(db.otpItems)..where((t) => t.id.equals(id))).go();
          return false;
        }
        // 服务端回的版本只能是发出去的那一版（密文绑定的就是它）。别的数字不记：记了会把防回滚的记录推到不该到的地方
        if (result.version case final reported? when reported != sent.row.version) {
          await row.write(OtpItemsCompanion(retryAt: Value(_clock() + const Duration(seconds: 30).inMilliseconds)));
          await _otpNotice(OtpNoticeKind.rejected, id, code: 'bad_version');
          return false;
        }
        final version = sent.row.version;
        await db.noteOtpVersion(id, version, sent.row.envelope);
        await row.write(
          OtpItemsCompanion(
            base: Value(version),
            dirty: Value(!unchanged),
            changeSeq: Value(result.changeSeq ?? local.changeSeq),
            retryAt: const Value(null),
            pushId: unchanged ? const Value.absent() : const Value(null),
          ),
        );
        return false;
      case OtpMutationResultStatusKnown(value: OtpMutationResultStatusValue.conflict):
        final item = result.item;
        if (item == null) return false;
        // 服务端那一份比基准新：拿它合并（彻底删除的那一条被别处改过，也以服务端的为准）
        await row.write(const OtpItemsCompanion(pushId: Value(null)));
        return _receiveOtp(otp, item.id, item.version, _unb64url(item.data), item.changeSeq, null);
      case OtpMutationResultStatusKnown(value: OtpMutationResultStatusValue.gone):
        if (purge) {
          await (db.delete(db.otpItems)..where((t) => t.id.equals(id))).go();
          return false;
        }
        await _otpTombstone(otp, id);
        return false;
      default:
        final code = result.error?.code;
        final wait = _otpRetry[code] ?? const Duration(seconds: 30);
        await row.write(OtpItemsCompanion(retryAt: Value(_clock() + wait.inMilliseconds)));
        if (code != 'conflict') await _otpNotice(OtpNoticeKind.rejected, id, code: code);
        return false;
    }
  }
}
