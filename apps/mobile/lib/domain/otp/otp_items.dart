// 验证码器的条目（M13 阶段 7，docs/15-mobile-client.md 第 4.9 节）：本地库里只有密文。
// - 列表：每条用 OTPWard 的 `item_order` 取排序要用的几项（不带名字），排好；
// - 名字、备注这些显示的字段只在那一行画出来时解开（[otpDetailsProvider] 随行销毁），搜索时才解开全部；
// - 验证码按周期算，倒计时每秒走一次（[otpClockProvider]，只在有人看时走）；
// - 新建、修改、删到「最近删除」、恢复、彻底删除：OTPWard 给出新的密文，写进本地库，稍后推送；
// - 「最近删除」保留几天存在设置记录里（和条目一样加密、同步，docs/06-crypto-spec.md 第 9.5、9.6 节），满了由这里发起彻底删除。
// 上了锁时什么都不解开：列表是空的，改动抛出 [OtpWardException]（isLocked）。
import 'dart:async';
import 'dart:typed_data';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:riverpod_annotation/riverpod_annotation.dart';
import 'package:sn_store/sn_store.dart';

import '../../core/theme/theme_providers.dart';
import '../sync/sync_controller.dart';
import 'otp_session.dart';
import 'otp_time.dart';
import 'otp_ward.dart';

part 'otp_items.g.dart';

/// 列表里的一条：账号或分组。[order] 由 OTPWard 解出，没有名字
class OtpEntry {
  const OtpEntry({required this.id, required this.version, required this.envelope, required this.order});

  final String id;
  final int version;
  final Uint8List envelope;
  final OtpItemOrder order;

  bool get isGroup => order.kind == OtpRecordKind.group;
  bool get isAccount => order.kind == OtpRecordKind.account;
  bool get isSettings => order.kind == OtpRecordKind.settings;

  /// 更新的格式：只读
  bool get readOnly => order.kind == null;
}

/// 排好的列表
class OtpListing {
  const OtpListing({
    this.pinned = const [],
    this.groups = const [],
    this.accounts = const {},
    this.deleted = const [],
    this.settings = const [],
    this.unreadable = 0,
    this.byId = const {},
  });

  static const empty = OtpListing();

  /// 置顶的账号（不再出现在各自的分组里）
  final List<OtpEntry> pinned;

  /// 没删的分组，按排序键
  final List<OtpEntry> groups;

  /// 没置顶、没删的账号，按所在分组的 id（没有分组、分组不在了的是 ''），各自按排序键
  final Map<String, List<OtpEntry>> accounts;

  /// 最近删除的账号和分组，新删的在前
  final List<OtpEntry> deleted;

  /// 设置记录，按 id 排。一般只有一条；两台手机都还没见过时各建过一条的话有几条
  final List<OtpEntry> settings;

  /// 解不开的条数（不是这个验证码器的、被改过的）
  final int unreadable;

  final Map<String, OtpEntry> byId;

  int get accountCount => pinned.length + accounts.values.fold(0, (n, list) => n + list.length);
  bool get isEmpty => accountCount == 0 && groups.isEmpty;

  /// 生效的「最近删除」保留天数：设置记录里写得最晚的那个，没有时是默认的 90 天
  int get retentionDays => OtpRetention.effective([
    for (final e in settings)
      OtpItemState(
        deleted: false,
        deletedAt: 0,
        retentionDays: e.order.retentionDays,
        retentionModifiedAt: e.order.retentionModifiedAt,
      ),
  ]);

  /// 删除满 [days] 天、到 [now]（毫秒）该彻底删除的
  List<OtpEntry> expired(int now, {int? days}) {
    final keep = Duration(days: days ?? retentionDays).inMilliseconds;
    return [
      for (final e in deleted)
        if (now - e.order.deletedAt >= keep) e,
    ];
  }

  /// [entry] 还要在「最近删除」里留几天（不足一天算一天）；到期了是 0
  int daysLeft(OtpEntry entry, int now) {
    final left = entry.order.deletedAt + Duration(days: retentionDays).inMilliseconds - now;
    if (left <= 0) return 0;
    return (left + Duration.millisecondsPerDay - 1) ~/ Duration.millisecondsPerDay;
  }

  /// 同一处（同一分组，或置顶）里最后一条的排序键
  String? lastSortKey(String groupId, {bool pinned = false}) {
    final list = pinned ? this.pinned : accounts[groupId] ?? const <OtpEntry>[];
    return list.isEmpty ? null : list.last.order.sortKey.ifEmpty;
  }
}

extension on String {
  String? get ifEmpty => isEmpty ? null : this;
}

int _bySortKey(OtpEntry a, OtpEntry b) =>
    compareBySortKey((sortKey: a.order.sortKey, id: a.id), (sortKey: b.order.sortKey, id: b.id));

/// 解锁时本地库里的条目（要彻底删除、等着推送的那些不算）
@riverpod
Stream<List<OtpItemRow>> otpRows(Ref ref) async* {
  final unlocked = ref.watch(otpSessionProvider.select((s) => s.phase == OtpPhase.unlocked));
  if (!unlocked) {
    yield const [];
    return;
  }
  final db = await ref.watch(currentStoreProvider.future);
  if (db == null) {
    yield const [];
    return;
  }
  yield* db.watchOtpItems().map(
    (rows) => [
      for (final row in rows)
        if (!row.purge) row,
    ],
  );
}

/// 排好的列表：每条只解开排序要用的几项
@riverpod
OtpListing otpListing(Ref ref) {
  final rows = ref.watch(otpRowsProvider).value ?? const <OtpItemRow>[];
  final otpId = ref.watch(otpSessionProvider.select((s) => s.phase == OtpPhase.unlocked ? s.otpId : null));
  if (otpId == null || rows.isEmpty) return OtpListing.empty;
  final ward = ref.watch(otpWardProvider);
  final entries = <OtpEntry>[];
  var unreadable = 0;
  for (final row in rows) {
    try {
      final order = ward.order(otpId, row.id, row.version, row.envelope);
      entries.add(OtpEntry(id: row.id, version: row.version, envelope: row.envelope, order: order));
    } on OtpWardException catch (error) {
      if (error.isLocked) return OtpListing.empty;
      if (error.isNewerRecord) {
        entries.add(
          OtpEntry(id: row.id, version: row.version, envelope: row.envelope, order: const OtpItemOrder(kind: null)),
        );
      } else {
        unreadable++;
      }
    }
  }
  final groups = [
    for (final e in entries)
      if (e.isGroup && !e.order.deleted) e,
  ]..sort(_bySortKey);
  final groupIds = {for (final g in groups) g.id};
  final pinned = <OtpEntry>[];
  final accounts = <String, List<OtpEntry>>{};
  final deleted = <OtpEntry>[];
  final settings = <OtpEntry>[];
  for (final e in entries) {
    if (e.isSettings) {
      settings.add(e);
    } else if (e.order.deleted) {
      deleted.add(e);
    } else if (e.isGroup) {
      continue;
    } else if (e.order.pinned) {
      pinned.add(e);
    } else {
      final group = groupIds.contains(e.order.groupId) ? e.order.groupId : '';
      (accounts[group] ??= []).add(e);
    }
  }
  pinned.sort(_bySortKey);
  for (final list in accounts.values) {
    list.sort(_bySortKey);
  }
  deleted.sort((a, b) => b.order.deletedAt.compareTo(a.order.deletedAt));
  settings.sort((a, b) => a.id.compareTo(b.id));
  return OtpListing(
    pinned: pinned,
    groups: groups,
    accounts: accounts,
    deleted: deleted,
    settings: settings,
    unreadable: unreadable,
    byId: {for (final e in entries) e.id: e},
  );
}

/// 一条的显示字段：那一行画出来时才解开，行不在了就丢掉（自动销毁）
@riverpod
OtpItemDetails? otpDetails(Ref ref, String id) {
  final entry = ref.watch(otpListingProvider.select((l) => l.byId[id]));
  final otpId = ref.watch(otpSessionProvider.select((s) => s.otpId));
  if (entry == null || otpId == null || entry.readOnly) return null;
  try {
    return ref.watch(otpWardProvider).details(otpId, id, entry.version, entry.envelope);
  } on OtpWardException {
    return null;
  }
}

/// 要加的账号的种子在哪儿：扫到、粘贴、从图片认出的链接，还是自带键盘输入的
enum OtpSeedSource { scanned, typed }

/// 列表怎么显示验证码（这台手机上的设置，默认都关）
typedef OtpDisplaySettings = ({bool showCodes, bool showNext});

@Riverpod(keepAlive: true)
class OtpDisplay extends _$OtpDisplay {
  @override
  OtpDisplaySettings build() {
    final settings = ref.watch(initialAppSettingsProvider);
    return (showCodes: settings.otpShowCodes, showNext: settings.otpShowNext);
  }

  Future<void> set({bool? showCodes, bool? showNext}) async {
    state = (showCodes: showCodes ?? state.showCodes, showNext: showNext ?? state.showNext);
    final store = ref.read(appSettingsStoreProvider);
    if (store == null) return;
    await store.save((await store.load()).copyWith(otpShowCodes: showCodes, otpShowNext: showNext));
  }
}

/// 不直接显示时，点一下显示出来的那几条：[duration] 后自动藏起来，上锁、离开页面时全部藏起来。
/// 藏着的那条不算码（种子不解开）
@riverpod
class OtpRevealed extends _$OtpRevealed {
  static const duration = Duration(seconds: 30);
  final _timers = <String, Timer>{};

  @override
  Set<String> build() {
    ref.watch(otpSessionProvider.select((s) => s.phase));
    ref.onDispose(() {
      for (final timer in _timers.values) {
        timer.cancel();
      }
      _timers.clear();
    });
    return const {};
  }

  void reveal(String id) {
    _timers.remove(id)?.cancel();
    _timers[id] = Timer(duration, () {
      _timers.remove(id);
      state = {...state}..remove(id);
    });
    state = {...state, id};
  }
}

/// 这一条现在显示不显示验证码
@riverpod
bool otpCodeShown(Ref ref, String id) =>
    ref.watch(otpDisplayProvider.select((d) => d.showCodes)) ||
    ref.watch(otpRevealedProvider.select((s) => s.contains(id)));

/// 算验证码用的 Unix 时间（秒），每秒走一次；只在有人看着时走。和服务器对上时了按服务器时间，没对上按手机的时间
/// （otp_time.dart）
@riverpod
class OtpClock extends _$OtpClock {
  Timer? _timer;
  int? _offset;

  int _nowMs() => otpServerNow(_offset);

  @override
  int build() {
    _offset = ref.watch(otpClockOffsetProvider.select((t) => t.offset));
    ref.onDispose(() => _timer?.cancel());
    _schedule();
    return _nowMs() ~/ 1000;
  }

  void _schedule() {
    final ms = _nowMs();
    // 对齐到下一秒开头，倒计时和换码同时发生
    _timer = Timer(Duration(milliseconds: 1000 - ms % 1000 + 5), () {
      state = _nowMs() ~/ 1000;
      _schedule();
    });
  }
}

/// 第 [counter] 个周期的验证码（周期开头的那一刻算）。周期换了才重算。还在和服务器对时的时候不算
@riverpod
String? otpCode(Ref ref, String id, int counter) {
  if (ref.watch(otpClockOffsetProvider.select((t) => t.source)) == OtpTimeSource.pending) return null;
  final entry = ref.watch(otpListingProvider.select((l) => l.byId[id]));
  final otpId = ref.watch(otpSessionProvider.select((s) => s.otpId));
  final period = ref.watch(otpDetailsProvider(id).select((d) => d?.settings?.period));
  if (entry == null || otpId == null || period == null || !entry.isAccount) return null;
  try {
    return ref.watch(otpWardProvider).code(otpId, id, entry.version, entry.envelope, counter * period);
  } on OtpWardException {
    return null;
  }
}

/// 本机改动：OTPWard 给出新的密文，写进本地库，稍后推送
@Riverpod(keepAlive: true)
OtpEditor otpEditor(Ref ref) => OtpEditor(ref);

class OtpEditor {
  OtpEditor(this._ref);

  final Ref _ref;

  OtpWardPort get _ward => _ref.read(otpWardProvider);

  String get _otpId {
    final session = _ref.read(otpSessionProvider);
    final otpId = session.otpId;
    if (session.phase != OtpPhase.unlocked || otpId == null) throw const OtpWardException('locked', 6);
    return otpId;
  }

  /// 改动的修改时间：按服务器时间校正过的现在（毫秒，docs/06-crypto-spec.md 第 9.5 节；偏差太大时按手机的时间）
  int get _now => otpStampNow(_ref.read(otpClockOffsetProvider).offset);

  /// 删除时间：手机时间和校正后的时间里较晚的那个（后悔期只会变长）
  int get _deleteStamp => otpDeleteStamp(_ref.read(otpClockOffsetProvider).offset);

  /// 判断到期用的现在（毫秒）：手机时间和服务器时间里较早的那个，谁快了都不会提前彻底删除
  int get expiryNow => otpExpiryNow(_ref.read(otpClockOffsetProvider).offset);

  Future<StoreDatabase> _db() async {
    final db = await _ref.read(currentStoreProvider.future);
    if (db == null) throw const OtpWardException('locked', 6);
    return db;
  }

  Future<void> _write(StoreDatabase db, String id, int version, Uint8List envelope) async {
    await db.writeOtpItem(id, version, envelope);
    _ref.read(syncControllerProvider.notifier).localChanged();
  }

  /// 排在 [groupId] 这一组的最后
  String _tailKey(String groupId) => keyBetween(_ref.read(otpListingProvider).lastSortKey(groupId), null);

  /// 要加的这个账号是不是已经有了（D55）：和导入同一套，在 OTPWard 里按种子比（种子算 HMAC 指纹，不比发行方、
  /// 账号名和设置），返回种子相同的那一条的 id，没有为 null。删到「最近删除」的不算。扫到的、输入的都留着，
  /// 没有重复照样能加。[source] 为 typed 时比输入缓冲区里的 Base32，不是种子时抛 [OtpWardException]
  Future<String?> sameSeed(OtpSeedSource source) async {
    final otpId = _otpId;
    final db = await _db();
    final rows = await db.otpItemList();
    // 只查不导入：上限 0。下面到 importEnd 之间没有 await，别处插不进来
    _ward.importBegin(otpId, now: _now, limit: 0);
    try {
      for (final row in rows) {
        try {
          _ward.importKnown(row.id, row.version, row.envelope);
        } on OtpWardException catch (error) {
          // 上了锁照抛；解不开的一条（换恢复密钥之前的旧密文）只是比不了，不耽误别的
          if (error.isLocked) rethrow;
        }
      }
      return switch (source) {
        OtpSeedSource.scanned => _ward.importFindScan(),
        OtpSeedSource.typed => _ward.importFindInput(),
      };
    } finally {
      _ward.importEnd();
    }
  }

  /// 手动输入：种子已经由自带键盘一个字一个字放进 OTPWard 的输入缓冲区。返回新账号的 id
  Future<String> addFromInput({
    required String issuer,
    required String accountName,
    required OtpWardSettings settings,
    String groupId = '',
  }) async {
    final otpId = _otpId;
    final db = await _db();
    final id = uuidv7();
    final envelope = _ward.createAccount(
      otpId,
      id,
      settings: settings,
      edit: OtpEdit(
        issuer: issuer,
        accountName: accountName,
        group: groupId.isEmpty ? null : (groupId,),
        sortKey: _tailKey(groupId),
      ),
      now: _now,
    );
    await _write(db, id, 1, envelope);
    return id;
  }

  /// 扫到、粘贴的链接（发行方、账号名可以改过）。返回新账号的 id
  Future<String> addFromScan({required String issuer, required String accountName, String groupId = ''}) async {
    final otpId = _otpId;
    final db = await _db();
    final id = uuidv7();
    final envelope = _ward.createFromScan(
      otpId,
      id,
      edit: OtpEdit(
        issuer: issuer,
        accountName: accountName,
        group: groupId.isEmpty ? null : (groupId,),
        sortKey: _tailKey(groupId),
      ),
      now: _now,
    );
    await _write(db, id, 1, envelope);
    return id;
  }

  Future<String> addGroup(String name) async {
    final otpId = _otpId;
    final db = await _db();
    final id = uuidv7();
    final groups = _ref.read(otpListingProvider).groups;
    final last = groups.isEmpty ? null : groups.last.order.sortKey;
    final envelope = _ward.createGroup(
      otpId,
      id,
      edit: OtpEdit(groupName: name, sortKey: keyBetween(last == null || last.isEmpty ? null : last, null)),
      now: _now,
    );
    await _write(db, id, 1, envelope);
    return id;
  }

  /// 改一条。以本地库里此刻的那一份为准（同步可能刚换过）
  Future<void> update(String id, OtpEdit edit) async {
    final otpId = _otpId;
    final db = await _db();
    final row = await db.otpItem(id);
    if (row == null) return;
    final envelope = _ward.update(otpId, id, row.version, row.envelope, edit: edit, now: _now);
    await _write(db, id, row.version + 1, envelope);
  }

  /// 删到「最近删除」（保留几天见 [OtpListing.retentionDays]）
  /// 换种子（到网站重新绑定之后，阶段 8）：手动输入的种子已经由自带键盘放进 OTPWard 的输入缓冲区。
  /// 名字、分组这些不变，「建议重新绑定」的标记去掉
  Future<void> replaceSeedFromInput(String id, OtpWardSettings settings) async {
    final otpId = _otpId;
    final db = await _db();
    final row = await db.otpItem(id) ?? (throw const OtpWardException('update_item', 8));
    final envelope = _ward.replaceSeedFromInput(otpId, id, row.version, row.envelope, settings: settings, now: _now);
    await _write(db, id, row.version + 1, envelope);
  }

  /// 同上，种子和设置用扫到、粘贴的链接里的
  Future<void> replaceSeedFromScan(String id) async {
    final otpId = _otpId;
    final db = await _db();
    final row = await db.otpItem(id) ?? (throw const OtpWardException('update_account_from_scan', 8));
    final envelope = _ward.replaceSeedFromScan(otpId, id, row.version, row.envelope, now: _now);
    await _write(db, id, row.version + 1, envelope);
  }

  Future<void> delete(String id) => update(id, OtpEdit(deletedAt: _deleteStamp));

  Future<void> restore(String id) => update(id, const OtpEdit(deletedAt: 0));

  /// 彻底删除：服务端还没有的直接删掉，有的推一个彻底删除
  Future<void> purge(String id) => purgeAll([id]);

  Future<void> purgeAll(Iterable<String> ids) async {
    final db = await _db();
    var any = false;
    for (final id in ids) {
      await db.purgeOtpItem(id);
      any = true;
    }
    if (any) _ref.read(syncControllerProvider.notifier).localChanged();
  }

  /// 「最近删除」保留几天（[OtpRetention.minDays] 到 [OtpRetention.maxDays]），所有手机共用。
  /// 改 id 最小的那条设置记录，没有才新建。调短时要先确认、验证身份，由界面负责
  Future<void> setRetention(int days) async {
    if (days < OtpRetention.minDays || days > OtpRetention.maxDays) {
      throw RangeError.range(days, OtpRetention.minDays, OtpRetention.maxDays, 'days');
    }
    final otpId = _otpId;
    final settings = _ref.read(otpListingProvider).settings;
    if (settings.isNotEmpty) {
      await update(settings.first.id, OtpEdit(retentionDays: days));
      return;
    }
    final db = await _db();
    final id = uuidv7();
    final envelope = _ward.createSettings(
      otpId,
      id,
      edit: OtpEdit(retentionDays: days),
      now: _now,
    );
    await _write(db, id, 1, envelope);
  }

  /// 改分组的名字
  Future<void> renameGroup(String id, String name) => update(id, OtpEdit(groupName: name));

  /// 拖动排序：[section] 是同一处（置顶、未分组、某个分组，或者分组列表）此刻的顺序，把第 [from] 个挪到第 [to] 个。
  /// 能夹在两个邻居中间时只改挪动的那一条；邻居没有排序键、或者键的顺序不对时，整处按新的顺序重新编一遍
  Future<void> reorder(List<OtpEntry> section, int from, int to) async {
    if (from == to || from < 0 || from >= section.length || to < 0 || to >= section.length) return;
    final order = [...section];
    final moved = order.removeAt(from);
    order.insert(to, moved);
    String? keyOf(int i) => i < 0 || i >= order.length ? null : order[i].order.sortKey;
    final prev = keyOf(to - 1);
    final next = keyOf(to + 1);
    final fits = prev != '' && next != '' && (prev == null || next == null || prev.compareTo(next) < 0);
    if (fits) {
      await update(moved.id, OtpEdit(sortKey: keyBetween(prev, next)));
      return;
    }
    String? last;
    for (final entry in order) {
      final key = keyBetween(last, null);
      last = key;
      if (entry.order.sortKey != key) await update(entry.id, OtpEdit(sortKey: key));
    }
  }

  /// 服务端彻底删除了本机没删的 [id]：换一个新 id 重新上传（服务端留着旧 id 的墓碑）。返回新的 id
  Future<String> reupload(String id) async {
    final otpId = _otpId;
    final db = await _db();
    final row = await db.otpItem(id);
    if (row == null) throw StateError('no such item');
    final newId = uuidv7();
    final envelope = _ward.copy(otpId, id, row.version, row.envelope, newId);
    await db.replaceOtpItem(id, newId, envelope);
    _ref.read(syncControllerProvider.notifier).localChanged();
    return newId;
  }

  /// 同步通知看过了
  Future<void> dismissNotice(int noticeId) async => (await _db()).markNoticeSeen(noticeId);

  /// 满保留天数的彻底删除。返回删了几条
  Future<int> purgeExpired() async {
    final due = _ref.read(otpListingProvider).expired(expiryNow);
    if (due.isEmpty) return 0;
    await purgeAll([for (final e in due) e.id]);
    return due.length;
  }
}

/// 验证码器还没看过的同步通知（解锁时才有：通知里的条目要解开才知道是哪一条），新的在前。
/// ref.watch 在这里同步调用，不放进 async* 的函数体：函数体要等有人订阅之后才开始跑，那时这个 provider 可能已经
/// 因为上锁、解锁换了一份，再用旧的 ref 会抛错（发布版走查时从设置切回「验证码」标签碰到过）
@riverpod
Stream<List<SyncNoticeRow>> otpNotices(Ref ref) {
  final unlocked = ref.watch(otpSessionProvider.select((s) => s.phase == OtpPhase.unlocked));
  if (!unlocked) return Stream.value(const []);
  return _unseenOtpNotices(ref.watch(currentStoreProvider.future));
}

Stream<List<SyncNoticeRow>> _unseenOtpNotices(Future<StoreDatabase?> store) async* {
  final db = await store;
  if (db == null) {
    yield const [];
    return;
  }
  yield* db.watchOtpNotices().map(
    (rows) => [
      for (final row in rows)
        if (!row.seen) row,
    ],
  );
}

/// 列表在「调整顺序」：每处的账号带着拖动的把手，点、左滑都不起作用
@riverpod
class OtpReordering extends _$OtpReordering {
  @override
  bool build() {
    // 上锁就退出
    ref.watch(otpSessionProvider.select((s) => s.phase));
    return false;
  }

  void set(bool value) => state = value;
}

/// 解锁期间看着列表：「最近删除」里有满了保留天数的，就发起彻底删除（docs/06-crypto-spec.md 第 9.6 节，由 App 发起）。
/// 验证码器的页面开着时有人看着它
@riverpod
class OtpExpiry extends _$OtpExpiry {
  var _running = false;

  @override
  void build() {
    void check() {
      if (ref.read(otpListingProvider).expired(ref.read(otpEditorProvider).expiryNow).isNotEmpty) unawaited(_purge());
    }

    ref.listen(otpListingProvider, (_, _) => check(), fireImmediately: true);
    // 同步时估算出新的时钟偏差：到期的判断跟着变
    ref.listen(otpClockOffsetProvider, (_, _) => check());
  }

  Future<void> _purge() async {
    if (_running) return;
    _running = true;
    try {
      await ref.read(otpEditorProvider).purgeExpired();
    } on OtpWardException {
      // 上了锁：下次解锁再说
    } finally {
      _running = false;
    }
  }
}
