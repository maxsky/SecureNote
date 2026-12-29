// 验证码器的流（M13 阶段 6）：对着假服务端，用假的加解密（test/support/fake_otp.dart，规则和 OTPWard 一样）。
// 拉取（分页、断在同一个序号中间）、推送（新建、连改几次后拉回 base + 1、响应丢了重发）、冲突时按字段合并、
// 防回滚、解不开的不收、墓碑、全量重同步、彻底删除、被拒绝、服务端上了锁或没启用、本地属于另一个验证码器。
import 'package:sn_store/sn_store.dart';
import 'package:test/test.dart';

import 'support/device.dart';
import 'support/fake_otp.dart';
import 'support/fake_server.dart';

const otpId = '0192f3a4-0000-7000-8000-0000000c0000';
const itemA = '0192f3a4-0000-7000-8000-0000000c000a';
const itemB = '0192f3a4-0000-7000-8000-0000000c000b';
const itemC = '0192f3a4-0000-7000-8000-0000000c000c';

const day = 24 * 60 * 60 * 1000;

void main() {
  late FakeServer server;
  late Device phone;
  late FakeOtpCipher otp;

  setUp(() {
    server = FakeServer();
    phone = Device(server);
    otp = FakeOtpCipher(otpId);
  });
  tearDown(() => phone.close());

  Future<SyncReport> sync({bool otpOnly = true}) => phone.engine.sync(otp: otp, otpOnly: otpOnly);

  /// 另一台手机往服务端写一条
  void other(String id, int version, Map<String, (int, String)> fields) =>
      server.otherOtp(id, version, b64url(otp.seal(id, version, fields)));

  String? serverField(String id, String name) {
    final item = server.otpItems[id]!;
    return otp.field(id, item.version, unb64url(item.data), name);
  }

  Future<OtpItemRow> row(String id) async => (await phone.db.otpItem(id))!;

  Future<List<String>> noticeKinds() async => [for (final n in await phone.db.watchOtpNotices().first) n.kind];

  test('没上传的改动条数算上验证码器的：登出、移除实例前提示用', () async {
    expect(await phone.db.unsyncedCount(), 0);
    await phone.db.writeOtpItem(itemA, 1, otp.seal(itemA, 1, {'issuer': (1, 'A')}));
    expect(await phone.db.unsyncedCount(), 1);
    expect(await phone.db.pendingCount(), 0);
    server.otpUnlocked = true;
    await sync();
    expect(await phone.db.unsyncedCount(), 0);
    await phone.db.purgeOtpItem(itemA);
    expect(await phone.db.unsyncedCount(), 1);
  });

  test('拉取：分页，断在同一个序号中间时带上 after；收下的记下见过的版本', () async {
    for (final id in [itemA, itemB, itemC]) {
      other(id, 1, {'issuer': (1, id)});
    }
    // 从备份恢复时所有条目同一个序号
    for (final item in server.otpItems.values) {
      item.changeSeq = server.otpSeq;
    }
    server.otpPageSize = 2;
    final report = await sync();
    expect(report.status, SyncStatus.ok);
    expect(report.otp, OtpSyncOutcome.synced);
    expect(report.pulled, 3);
    expect(
      [for (final r in await phone.db.otpItemList()) (r.id, r.version, r.base, r.dirty)],
      [(itemA, 1, 1, false), (itemB, 1, 1, false), (itemC, 1, 1, false)],
    );
    expect(server.requests.where((r) => r.contains('/otp/changes')), hasLength(2));
    expect(await phone.db.otpSeenVersion(itemB), 1);
    final state = await phone.db.readState();
    expect((state.otpId, state.otpCursor, state.otpAfter), (otpId, server.otpSeq, null));
  });

  test('推送：新建以 0 为基准；连改几次后拉回 base + 1 再推', () async {
    await phone.db.writeOtpItem(itemA, 1, otp.seal(itemA, 1, {'issuer': (10, 'GitHub')}));
    await sync();
    expect(server.otpItems[itemA]!.version, 1);
    expect(server.otpPushed.single['base_version'], 0);
    var local = await row(itemA);
    expect((local.version, local.base, local.dirty), (1, 1, false));

    // 离线时改了两次：本地版本到了 3
    final v2 = otp.edit(itemA, 1, local.envelope, 'issuer', 'GitHub 2', 20);
    await phone.db.writeOtpItem(itemA, 2, v2);
    await phone.db.writeOtpItem(itemA, 3, otp.edit(itemA, 2, v2, 'account', 'alice', 30));
    await sync();
    expect(server.otpItems[itemA]!.version, 2);
    expect((serverField(itemA, 'issuer'), serverField(itemA, 'account')), ('GitHub 2', 'alice'));
    local = await row(itemA);
    expect((local.version, local.base, local.dirty), (2, 2, false));
    expect(await phone.db.otpSeenVersion(itemA), 2);
  });

  test('推送的响应丢了：下次拉取认出是自己推上去的那一份，不多一个版本；拉不到时原样重发（同一个变更 id）', () async {
    await phone.db.writeOtpItem(itemA, 1, otp.seal(itemA, 1, {'issuer': (10, 'A')}));
    server.loseNextPushResponse = true;
    final lost = await sync();
    expect(lost.status, SyncStatus.offline);
    expect(server.otpItems[itemA]!.version, 1);
    expect((await row(itemA)).dirty, isTrue);
    await sync();
    expect(server.otpPushed, hasLength(1));
    expect(server.otpItems[itemA]!.version, 1);
    expect((await row(itemA)).dirty, isFalse);

    // 拉取拿不到（序号藏到游标之前）：重发同一个变更，服务端认出来
    final local = await row(itemA);
    await phone.db.writeOtpItem(itemA, 2, otp.edit(itemA, 1, local.envelope, 'issuer', 'B', 20));
    server.loseNextPushResponse = true;
    await sync();
    server.otpItems[itemA]!.changeSeq = 0;
    await sync();
    expect(server.otpPushed, hasLength(3));
    expect(server.otpPushed[1]['mutation_id'], server.otpPushed[2]['mutation_id']);
    expect(server.otpItems[itemA]!.version, 2);
    final after = await row(itemA);
    expect((after.version, after.base, after.dirty), (2, 2, false));
  });

  test('两台手机从同一个版本改了不同的字段：拉取时按字段合并、再推，两边的改动都在', () async {
    other(itemA, 1, {'issuer': (10, 'A'), 'account': (10, 'a')});
    await sync();
    // 另一台改了账号名
    final serverV1 = unb64url(server.otpItems[itemA]!.data);
    server.otherOtp(itemA, 2, b64url(otp.edit(itemA, 1, serverV1, 'account', 'b', 30)));
    // 这台（还没拉到）改了发行方
    final local = await row(itemA);
    await phone.db.writeOtpItem(itemA, 2, otp.edit(itemA, 1, local.envelope, 'issuer', 'B', 20));
    // 拉取时就合并了
    await sync();
    expect(server.otpItems[itemA]!.version, 3);
    expect((serverField(itemA, 'issuer'), serverField(itemA, 'account')), ('B', 'b'));
    final after = await row(itemA);
    expect((after.version, after.base, after.dirty), (3, 3, false));
    expect(otp.merges, 1);
  });

  test('推送时才发现冲突：拿服务端给的那一份合并，同一次同步里再推', () async {
    other(itemA, 1, {'issuer': (10, 'A')});
    await sync();
    final local = await row(itemA);
    await phone.db.writeOtpItem(itemA, 2, otp.edit(itemA, 1, local.envelope, 'note', 'mine', 20));
    // 别处同时改了；拉取看不到它（序号藏到游标之前），推送时才冲突
    final v1 = unb64url(server.otpItems[itemA]!.data);
    server.otherOtp(itemA, 2, b64url(otp.edit(itemA, 1, v1, 'issuer', 'theirs', 30)));
    server.otpItems[itemA]!.changeSeq = 0;
    await sync();
    expect(server.otpItems[itemA]!.version, 3);
    expect((serverField(itemA, 'issuer'), serverField(itemA, 'note')), ('theirs', 'mine'));
    expect((await row(itemA)).dirty, isFalse);
    expect(otp.merges, 1);
  });

  test('防回滚：服务端给出比见过的更旧的版本，不收，提示', () async {
    other(itemA, 1, {'issuer': (10, 'A')});
    await sync();
    final v1 = unb64url(server.otpItems[itemA]!.data);
    server.otherOtp(itemA, 2, b64url(otp.edit(itemA, 1, v1, 'issuer', 'A2', 20)));
    await sync();
    expect((await row(itemA)).version, 2);
    // 服务端把旧的那一份换回来
    server.otherOtp(itemA, 1, b64url(v1));
    await sync();
    final local = await row(itemA);
    expect((local.version, otp.field(itemA, 2, local.envelope, 'issuer')), (2, 'A2'));
    expect(await noticeKinds(), [OtpNoticeKind.rollback]);
    // 同一条没看过的提示不重复
    server.otherOtp(itemA, 1, b64url(v1));
    await sync();
    expect(await noticeKinds(), [OtpNoticeKind.rollback]);
  });

  test('同一版本换成另一份密文（两台手机同时改时被拒的那一份）：不收，提示；原样再给一次照收', () async {
    other(itemA, 1, {'issuer': (10, 'A')});
    await sync();
    final v1 = unb64url(server.otpItems[itemA]!.data);
    final accepted = b64url(otp.edit(itemA, 1, v1, 'issuer', 'A2', 20));
    server.otherOtp(itemA, 2, accepted);
    await sync();
    expect((await row(itemA)).version, 2);
    // 服务端把另一台手机被拒的 v2 换给这台
    server.otherOtp(itemA, 2, b64url(otp.edit(itemA, 1, v1, 'issuer', 'B2', 21)));
    await sync();
    final local = await row(itemA);
    expect((local.version, otp.field(itemA, 2, local.envelope, 'issuer')), (2, 'A2'));
    expect(await noticeKinds(), [OtpNoticeKind.swapped]);
    // 同一份再给一次（比如全量重同步）照收，不提示
    server.otherOtp(itemA, 2, accepted);
    await sync();
    expect(await noticeKinds(), [OtpNoticeKind.swapped]);
    expect(otp.field(itemA, 2, (await row(itemA)).envelope, 'issuer'), 'A2');
    // 推上去被接受的那一份也记下摘要：服务端之后换成别的同版本密文同样不收
    await phone.db.writeOtpItem(itemA, 3, otp.edit(itemA, 2, (await row(itemA)).envelope, 'note', 'mine', 30));
    await sync();
    expect((await row(itemA)).base, 3);
    await phone.db.markNoticesSeen(itemA);
    server.otherOtp(itemA, 3, b64url(otp.edit(itemA, 2, unb64url(accepted), 'note', 'theirs', 31)));
    await sync();
    expect(otp.field(itemA, 3, (await row(itemA)).envelope, 'note'), 'mine');
    expect(await noticeKinds(), [OtpNoticeKind.swapped, OtpNoticeKind.swapped]);
  });

  test('推送成功时服务端报的版本和发出的不一样：不记、过一会儿再试，提示', () async {
    await phone.db.writeOtpItem(itemA, 1, otp.seal(itemA, 1, {'issuer': (10, 'A')}));
    server.otpReportVersion = 1 << 40;
    await sync();
    var a = await row(itemA);
    expect((a.dirty, a.base, a.retryAt), (true, 0, phone.now + 30 * 1000));
    expect(await phone.db.otpSeenVersion(itemA), 0);
    expect(await noticeKinds(), [OtpNoticeKind.rejected]);
    expect((await phone.db.watchOtpNotices().first).single.code, 'bad_version');
    // 服务端恢复正常：同一个变更 id 重发，服务端认出是同一次
    server.otpReportVersion = null;
    phone.now += 31 * 1000;
    await sync();
    a = await row(itemA);
    expect((a.dirty, a.base, a.retryAt), (false, 1, null));
    expect(await phone.db.otpSeenVersion(itemA), 1);
    expect(server.otpItems[itemA]!.version, 1);
  });

  test('解不开的（别的验证码器、版本对不上）不收，提示', () async {
    server.otherOtp(
      itemA,
      1,
      b64url(otp.seal(itemA, 1, {'issuer': (1, 'x')}, otp: '0192f3a4-0000-7000-8000-0000000cffff')),
    );
    server.otherOtp(itemB, 2, b64url(otp.seal(itemB, 1, {'issuer': (1, 'y')})));
    await sync();
    expect(await phone.db.otpItemList(), isEmpty);
    expect(await noticeKinds(), [OtpNoticeKind.invalid, OtpNoticeKind.invalid]);
    expect(await phone.db.otpSeenVersion(itemA), 0);
  });

  test('拉取时本机有没推上去的改动：当场合并；更新的格式合并不了，以服务端的为准', () async {
    other(itemA, 1, {'issuer': (10, 'A')});
    other(itemB, 1, {'issuer': (10, 'B')});
    await sync();
    server.otpUnlocked = false;
    for (final id in [itemA, itemB]) {
      final r = await row(id);
      await phone.db.writeOtpItem(id, 2, otp.edit(id, 1, r.envelope, 'note', 'local', 20));
    }
    expect((await sync()).otp, OtpSyncOutcome.locked);
    server.otpUnlocked = true;
    final a1 = unb64url(server.otpItems[itemA]!.data);
    server.otherOtp(itemA, 2, b64url(otp.edit(itemA, 1, a1, 'issuer', 'A2', 30)));
    server.otherOtp(itemB, 2, b64url(otp.seal(itemB, 2, {'issuer': (30, 'B2')}, newer: true)));
    await sync();
    expect((serverField(itemA, 'issuer'), serverField(itemA, 'note')), ('A2', 'local'));
    final b = await row(itemB);
    expect((b.version, b.dirty), (2, false));
    expect(server.otpItems[itemB]!.version, 2);
    expect(await noticeKinds(), [OtpNoticeKind.mergeFailed]);
  });

  test('一台删了、另一台后来又改了：合并后保留，提示', () async {
    other(itemA, 1, {'issuer': (10, 'A')});
    await sync();
    final v1 = unb64url(server.otpItems[itemA]!.data);
    server.otherOtp(itemA, 2, b64url(otp.edit(itemA, 1, v1, 'deleted_at', '20', 20)));
    await phone.db.writeOtpItem(itemA, 2, otp.edit(itemA, 1, (await row(itemA)).envelope, 'issuer', 'A!', 30));
    await sync();
    final local = await row(itemA);
    expect(otp.inspect(itemA, local.version, local.envelope)!.deleted, isFalse);
    expect(await noticeKinds(), [OtpNoticeKind.keptAfterDelete]);
  });

  test('墓碑：本机这份删除满「保留天数 − 1 天」（默认 89 天）才删；没删的留着、标出来、不再推', () async {
    final now = phone.now;
    other(itemA, 1, {'issuer': (10, 'A'), 'deleted_at': (11, '${now - 89 * day}')});
    other(itemB, 1, {'issuer': (10, 'B'), 'deleted_at': (11, '${now - 2 * day}')});
    other(itemC, 1, {'issuer': (10, 'C')});
    await sync();
    for (final id in [itemA, itemB, itemC]) {
      server.otherOtpPurge(id);
    }
    await sync();
    expect([for (final r in await phone.db.otpItemList()) (r.id, r.serverDeleted)], [(itemB, true), (itemC, true)]);
    expect(await noticeKinds(), [OtpNoticeKind.serverDeleted, OtpNoticeKind.serverDeleted]);
    // 本机再改也不推了
    final c = await row(itemC);
    await phone.db.writeOtpItem(itemC, 2, otp.edit(itemC, 1, c.envelope, 'issuer', 'C2', 40));
    server.otpPushed.clear();
    await sync();
    expect(server.otpPushed, isEmpty);
    // 见过的版本留着
    expect(await phone.db.otpSeenVersion(itemA), 1);
  });

  test('服务端删了本机没删的：主人选重新上传，换一个 id、版本 1 推上去，旧的一行和它的通知不在了', () async {
    const copy = '0192f3a4-0000-7000-8000-0000000c00cc';
    other(itemC, 1, {'issuer': (10, 'C')});
    await sync();
    server.otherOtpPurge(itemC);
    await sync();
    expect((await row(itemC)).serverDeleted, isTrue);
    final old = await row(itemC);
    final fields = otp.open(itemC, old.version, old.envelope)!.fields;
    await phone.db.replaceOtpItem(itemC, copy, otp.seal(copy, 1, fields));
    expect(await phone.db.otpItem(itemC), isNull);
    expect([for (final n in await phone.db.watchOtpNotices().first) n.seen], [true]);
    await sync();
    expect(serverField(copy, 'issuer'), 'C');
    expect(server.otpItems.containsKey(itemC), isFalse);
    expect((await row(copy)).dirty, isFalse);
  });

  test('保留天数：设置记录里写得最晚的那个生效；调长了，别处按旧的天数彻底删除的不跟着删', () async {
    const settingsA = '0192f3a4-0000-7000-8000-0000000c005a';
    const settingsB = '0192f3a4-0000-7000-8000-0000000c005b';
    final now = phone.now;
    // 两台手机各建过一条设置记录：B 写得晚，365 天
    other(settingsA, 1, {'retention_days': (100, '30')});
    other(settingsB, 1, {'retention_days': (200, '365')});
    other(itemA, 1, {'issuer': (10, 'A'), 'deleted_at': (11, '${now - 100 * day}')});
    other(itemB, 1, {'issuer': (10, 'B'), 'deleted_at': (11, '${now - 400 * day}')});
    await sync();
    // 一台还按 90 天算的旧手机把两条都彻底删了：100 天的不到 364 天，留着、标出来；400 天的删掉
    server.otherOtpPurge(itemA);
    server.otherOtpPurge(itemB);
    await sync();
    expect([for (final r in await phone.db.otpItemList()) r.id], containsAll([itemA, settingsA, settingsB]));
    expect(await phone.db.otpItem(itemB), isNull);
    expect((await row(itemA)).serverDeleted, isTrue);
    expect(await noticeKinds(), [OtpNoticeKind.serverDeleted]);
  });

  test('保留天数：别处调短了再彻底删除，设置和墓碑在同一轮里到，按调短后的天数删，不提示', () async {
    const settings = '0192f3a4-0000-7000-8000-0000000c005a';
    final now = phone.now;
    other(settings, 1, {'retention_days': (100, '365')});
    other(itemA, 1, {'issuer': (10, 'A'), 'deleted_at': (11, '${now - 100 * day}')});
    await sync();
    // 墓碑的序号在前，调短的设置在后（同一页里）：拉完再判断，不会误报
    server.otherOtpPurge(itemA);
    other(settings, 2, {'retention_days': (300, '30')});
    await sync();
    expect(await phone.db.otpItem(itemA), isNull);
    expect(await noticeKinds(), isEmpty);
  });

  test('时钟偏差：拉取的响应带着服务端的时间，报告里是服务端减本机；旧版本的实例不带时为 null', () async {
    // 服务端的时间是 FakeServer 的默认值，手机慢 30 秒
    phone.now = server.now() - 30000;
    final report = await sync();
    expect(report.otpClockOffset, 30000);
    server.otpServerTime = false;
    expect((await sync()).otpClockOffset, isNull);
    // 只同步笔记时也是 null
    server.otpServerTime = true;
    expect((await phone.engine.sync()).otpClockOffset, isNull);
  });

  test('游标过期：从 0 全量重同步，服务端已经没有的按墓碑处理，本地新建的不动', () async {
    other(itemA, 1, {'issuer': (10, 'A')});
    other(itemB, 1, {'issuer': (10, 'B')});
    await sync();
    await phone.db.writeOtpItem(itemC, 1, otp.seal(itemC, 1, {'issuer': (10, 'C')}));
    // 服务端恢复到了更早的状态：B 没了，序号变小
    server.otpItems.remove(itemB);
    server.otpSeq = 1;
    server.otpItems[itemA]!.changeSeq = 1;
    final report = await sync();
    expect(report.otp, OtpSyncOutcome.synced);
    expect(
      [for (final r in await phone.db.otpItemList()) (r.id, r.serverDeleted, r.dirty)],
      [(itemA, false, false), (itemB, true, false), (itemC, false, false)],
    );
    expect(server.otpItems.keys, containsAll([itemA, itemC]));
    expect((await phone.db.readState()).otpResyncGen, isNull);
  });

  test('彻底删除：推 item.purge，服务端留墓碑，本机删掉、见过的版本留着；服务端还没有的直接删', () async {
    other(itemA, 1, {'issuer': (10, 'A')});
    await sync();
    await phone.db.purgeOtpItem(itemA);
    await phone.db.writeOtpItem(itemB, 1, otp.seal(itemB, 1, {'issuer': (10, 'B')}));
    await phone.db.purgeOtpItem(itemB);
    await sync();
    expect(server.otpItems, isEmpty);
    expect(server.otpTombstones.keys, [itemA]);
    expect(await phone.db.otpItemList(), isEmpty);
    expect(await phone.db.otpSeenVersion(itemA), 1);
    expect(server.otpPushed.single['type'], 'item.purge');
  });

  test('被拒绝（条目到了上限）：过一阵再试，提示一次', () async {
    server.maxOtpItems = 1;
    other(itemA, 1, {'issuer': (10, 'A')});
    await phone.db.writeOtpItem(itemB, 1, otp.seal(itemB, 1, {'issuer': (10, 'B')}));
    await sync();
    final b = await row(itemB);
    expect((b.dirty, b.retryAt, b.base), (true, phone.now + 15 * 60 * 1000, 0));
    expect(await noticeKinds(), [OtpNoticeKind.rejected]);
    server.otpPushed.clear();
    await sync();
    expect(server.otpPushed, isEmpty);
    server.maxOtpItems = 10;
    phone.now += 16 * 60 * 1000;
    await sync();
    expect(server.otpItems[itemB]!.version, 1);
  });

  test('服务端上了锁、没启用、换了验证码器；同步途中本机上了锁', () async {
    server.otpUnlocked = false;
    expect((await sync()).otp, OtpSyncOutcome.locked);
    server
      ..otpUnlocked = true
      ..otpEnabled = false;
    expect((await sync()).otp, OtpSyncOutcome.absent);
    server.otpEnabled = true;
    expect((await sync()).otp, OtpSyncOutcome.synced);
    final other = FakeOtpCipher('0192f3a4-0000-7000-8000-0000000cbbbb');
    expect((await phone.engine.sync(otp: other, otpOnly: true)).otp, OtpSyncOutcome.replaced);
    // 重置之后属于新的
    await phone.db.resetOtp(other.otpId);
    expect((await phone.engine.sync(otp: other, otpOnly: true)).otp, OtpSyncOutcome.synced);
    // 同步途中上锁
    other.locked = true;
    server.otherOtp(itemA, 1, b64url(other.seal(itemA, 1, {'issuer': (1, 'x')})));
    expect((await phone.engine.sync(otp: other, otpOnly: true)).otp, OtpSyncOutcome.locked);
    expect(await phone.db.otpItemList(), isEmpty);
  });

  test('换密钥之后：本机换上新的密文（版本加 1，不用再推）；再拉到同一个版本原样收下，不提示', () async {
    other(itemA, 1, {'issuer': (1, 'GitHub')});
    await sync();
    final rekeyed = otp.seal(itemA, 2, {'issuer': (1, 'GitHub')});
    await phone.db.applyOtpRekey([(id: itemA, version: 2, envelope: rekeyed)]);
    expect([(await row(itemA)).version, (await row(itemA)).base, (await row(itemA)).dirty], [2, 2, false]);
    expect(await phone.db.otpSeenVersion(itemA), 2);
    // 服务端换上之后这一条的序号变了，下次拉取拿到同一份
    server.otherOtp(itemA, 2, b64url(rekeyed));
    final report = await sync();
    expect(report.otp, OtpSyncOutcome.synced);
    expect([(await row(itemA)).version, (await row(itemA)).dirty], [2, false]);
    expect(await noticeKinds(), isEmpty);
    expect(server.requests.where((r) => r.contains('/otp/push')), isEmpty);
  });

  test('别的手机换过恢复密钥：本机没推上去的改动是旧钥匙加密的，合并不了，采用服务端的，提示说明原因', () async {
    other(itemA, 1, {'issuer': (1, 'GitHub')});
    await sync();
    // 本机改了一下（旧钥匙），还没推；服务端那一份已经是新钥匙的
    await phone.db.writeOtpItem(itemA, 2, otp.seal(itemA, 2, {'issuer': (5, 'Mine')}, otp: 'the-old-key'));
    other(itemA, 2, {'issuer': (1, 'GitHub')});
    await sync();
    expect((await row(itemA)).dirty, isFalse);
    expect(serverField(itemA, 'issuer'), 'GitHub');
    final notices = await phone.db.watchOtpNotices().first;
    expect((notices.single.kind, notices.single.code), (OtpNoticeKind.mergeFailed, OtpMergeException.staleKey));
  });

  test('只同步验证码器时不碰笔记；一起同步时笔记照常', () async {
    other(itemA, 1, {'issuer': (10, 'A')});
    await sync();
    expect(server.requests.any((r) => r.contains('/api/v1/sync/')), isFalse);
    server.requests.clear();
    final report = await sync(otpOnly: false);
    expect(report.otp, OtpSyncOutcome.synced);
    expect(server.requests.any((r) => r.contains('/api/v1/sync/')), isTrue);
    expect((await phone.engine.sync()).otp, isNull);
  });
}
