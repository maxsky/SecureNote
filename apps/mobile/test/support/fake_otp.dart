// 验证码器的假平台、假 OTPWard 和假实例上的接口（部件测试里没有 Rust 编的库，也没有 Keystore）。
// 假 OTPWard 不加密：根密钥是 32 个字节，签名是固定的字节；恢复密钥的字形编号按位置算出来，测试据此在 App 自带的键盘上输入。
// 真正的加解密、签名在 OTPWard 自己的测试和设备上的集成测试里。
import 'dart:async';
import 'dart:convert';
import 'dart:typed_data';

import 'package:crypto/crypto.dart' show sha256;
import 'package:dio/dio.dart' show DioException;
import 'package:flutter/widgets.dart';
import 'package:securenote/core/platform/otp_platform.dart';
import 'package:securenote/core/platform/vault_key.dart' show SealedData;
import 'package:securenote/domain/otp/otp_ward.dart';
import 'package:sn_store/sn_store.dart';

import 'fake_instance.dart';

/// 恢复密钥第 i 个字符的字形编号
int fakeGlyph(int i) => (i * 7 + 3) % 32;

/// 第 group 组的 5 个字符（键盘上的键名）
List<String> fakeGroup(int group) => [
  for (var i = group * 5; i < group * 5 + 5; i++) RecoveryGlyphs.alphabet[fakeGlyph(i)],
];

class _FakeGlyphs implements RecoveryGlyphs {
  var _disposed = false;

  @override
  int operator [](int i) {
    if (_disposed) throw StateError('disposed');
    return fakeGlyph(i);
  }

  @override
  bool get disposed => _disposed;

  @override
  void dispose() => _disposed = true;
}

class FakeOtpWard implements OtpWardPort {
  /// 载入的根密钥；为 null 时上着锁
  Uint8List? root;

  /// 启用之后、核对完之前留着的恢复密钥
  bool holdingRecovery = false;
  final input = <int>[];

  /// 写进文件的恢复密钥：文件描述符 → 文件头
  final written = <int, String>{};
  var prepared = false;

  /// 为真时锁定内存打不开
  bool failPrepare = false;

  static Uint8List publicOf(Uint8List root) => Uint8List.fromList([for (final b in root) b ^ 0x11]);

  @override
  void prepare() {
    if (failPrepare) throw const OtpWardException('open', 12);
    prepared = true;
  }

  @override
  bool get rootLoaded => root != null;

  /// 和真的一样：上锁时清零根密钥、输入缓冲区，做到一半的操作（换手机、导入、导出、换密钥、找回）都结束
  @override
  void lock() {
    root = null;
    holdingRecovery = false;
    input.clear();
    receiving = null;
    sending = null;
    enteredRecovery = null;
    _importOtp = null;
    exporting = null;
    _newRoot = null;
  }

  Uint8List _root() => root ?? (throw const OtpWardException('sign', 6));

  @override
  Uint8List rootPublicKey() => publicOf(_root());

  @override
  Uint8List sign(OtpWardPurpose purpose, String otpId, String challenge) =>
      Uint8List.fromList([..._root().take(32), ...utf8.encode(challenge.padRight(32)).take(32)]);

  @override
  OtpWardEnabled enable(String otpId) {
    root = Uint8List.fromList(List.generate(32, (i) => i + 1));
    holdingRecovery = true;
    final slot = Uint8List(76)..fillRange(0, 76, 7);
    return OtpWardEnabled(
      rootPublicKey: publicOf(root!),
      recoveryPublicKey: Uint8List(32)..fillRange(0, 32, 9),
      recoverySlot: slot,
      recoverySlotSignature: slotSignature(publicOf(root!), otpId, slot),
    );
  }

  /// 假的恢复密钥槽签名：根签名公钥、otp_id、槽的 SHA-256，补到 64 字节
  static Uint8List slotSignature(Uint8List rootPublic, String otpId, Uint8List slot) {
    final digest = sha256.convert([...rootPublic, ...utf8.encode(otpId), ...slot]).bytes;
    return Uint8List.fromList([...digest, ...List.filled(32, 0x5a)]);
  }

  /// 签过的槽（测试看补签名签的是哪一份）
  final signedSlots = <Uint8List>[];

  @override
  Uint8List signRecoverySlot(String otpId, Uint8List slot) {
    signedSlots.add(Uint8List.fromList(slot));
    return slotSignature(publicOf(_root()), otpId, slot);
  }

  @override
  bool verifyRecoverySlot(String otpId, Uint8List slot, Uint8List signature) {
    final expected = slotSignature(publicOf(_root()), otpId, slot);
    return signature.length == expected.length && _same(signature, expected);
  }

  @override
  int? inputChar(int index) => index >= 0 && index < input.length ? input[index] : null;

  @override
  OtpWardEnableSignatures signEnable(String challenge) =>
      OtpWardEnableSignatures(root: sign(OtpWardPurpose.unlock, '', challenge), recovery: Uint8List(64));

  @override
  RecoveryGlyphs recoveryGlyphs() {
    if (!holdingRecovery) throw const OtpWardException('recovery_glyphs', 7);
    return _FakeGlyphs();
  }

  @override
  bool recoveryGroupMatches(int group) {
    if (!holdingRecovery) throw const OtpWardException('recovery_group_matches', 7);
    return utf8.decode(input) == fakeGroup(group).join();
  }

  @override
  void forgetRecoveryKey() => holdingRecovery = false;

  /// 为真时写恢复密钥文件失败（写了一半）
  bool failWrite = false;

  @override
  void writeRecoveryKey(int fd, List<int> header) {
    if (!holdingRecovery) throw const OtpWardException('recovery_write', 7);
    if (failWrite) throw const OtpWardException('recovery_write', 3);
    written[fd] = utf8.decode(header);
  }

  @override
  int inputPush(int char) {
    input.add(char);
    return input.length;
  }

  @override
  int inputPop() {
    if (input.isNotEmpty) input.removeLast();
    return input.length;
  }

  @override
  void inputClear() => input.clear();

  @override
  OtpCipher cipher(String otpId) => _FakeCipher(this, otpId);

  // ---- 条目：信封是一段 JSON（不加密），带着验证码器 id、条目 id 和版本号，对不上就「解不开」

  static const _decrypt = 16;

  /// 测试里直接造一份条目的信封
  static Uint8List seal(String otpId, String id, int version, Map<String, Object?> fields) =>
      Uint8List.fromList(utf8.encode(jsonEncode({'otp': otpId, 'id': id, 'v': version, ...fields})));

  Map<String, Object?> _open(String otpId, String id, int version, Uint8List envelope) {
    _root();
    final Map<String, Object?> json;
    try {
      json = jsonDecode(utf8.decode(envelope)) as Map<String, Object?>;
    } on FormatException {
      throw const OtpWardException('item_info', _decrypt);
    }
    if (json['otp'] != otpId || json['id'] != id || json['v'] != version) {
      throw const OtpWardException('item_info', _decrypt);
    }
    return json;
  }

  static OtpRecordKind? _kind(Object? kind) => switch (kind) {
    'account' => OtpRecordKind.account,
    'group' => OtpRecordKind.group,
    'settings' => OtpRecordKind.settings,
    _ => null,
  };

  @override
  OtpItemOrder order(String otpId, String id, int version, Uint8List envelope) {
    final json = _open(otpId, id, version, envelope);
    final deletedAt = json['deletedAt'] as int? ?? 0;
    return OtpItemOrder(
      kind: _kind(json['kind']),
      deleted: deletedAt > 0,
      deletedAt: deletedAt,
      pinned: json['pinned'] == true,
      groupId: json['group'] as String? ?? '',
      sortKey: json['sortKey'] as String? ?? '',
      retentionDays: json['retentionDays'] as int? ?? 0,
      retentionModifiedAt: json['retentionAt'] as int? ?? 0,
    );
  }

  @override
  OtpItemDetails details(String otpId, String id, int version, Uint8List envelope) {
    final json = _open(otpId, id, version, envelope);
    final kind = _kind(json['kind']);
    return OtpItemDetails(
      kind: kind,
      issuer: json['issuer'] as String? ?? '',
      accountName: json['name'] as String? ?? '',
      groupName: json['groupName'] as String? ?? '',
      note: json['note'] as String? ?? '',
      icon: json['icon'] as String? ?? '',
      needsRebind: json['rebind'] == true,
      settings: kind == OtpRecordKind.account
          ? OtpWardSettings(digits: json['digits'] as int? ?? 6, period: json['period'] as int? ?? 30)
          : null,
    );
  }

  /// 假的验证码：种子和周期序号算出来的 6 到 8 位数
  static String fakeCode(String seed, int counter, {int digits = 6}) {
    var h = 17;
    for (final unit in '$seed/$counter'.codeUnits) {
      h = (h * 31 + unit) & 0x7FFFFFFF;
    }
    return (h % 100000000).toString().padLeft(8, '0').substring(8 - digits);
  }

  @override
  String code(String otpId, String id, int version, Uint8List envelope, int unixTime) {
    final json = _open(otpId, id, version, envelope);
    final period = json['period'] as int? ?? 30;
    return fakeCode(json['seed'] as String? ?? '', unixTime ~/ period, digits: json['digits'] as int? ?? 6);
  }

  Map<String, Object?> _apply(Map<String, Object?> json, OtpEdit edit, {int now = 0}) => {
    ...json,
    if (edit.issuer != null) 'issuer': edit.issuer,
    if (edit.accountName != null) 'name': edit.accountName,
    if (edit.groupName != null) 'groupName': edit.groupName,
    if (edit.group case (final group,)) 'group': group ?? '',
    if (edit.sortKey != null) 'sortKey': edit.sortKey,
    if (edit.pinned != null) 'pinned': edit.pinned,
    if (edit.note != null) 'note': edit.note,
    if (edit.icon != null) 'icon': edit.icon,
    if (edit.deletedAt != null) 'deletedAt': edit.deletedAt,
    if (edit.retentionDays != null) ...{'retentionDays': edit.retentionDays, 'retentionAt': now},
  };

  /// 新建过的账号：id → 种子（测试据此算出应当显示的验证码）
  final seeds = <String, String>{};

  @override
  Uint8List createAccount(
    String otpId,
    String id, {
    required OtpWardSettings settings,
    required OtpEdit edit,
    required int now,
  }) {
    _root();
    final seed = utf8.decode(input);
    if (seed.isEmpty || !RegExp(r'^[A-Z2-7]+=*$').hasMatch(seed)) {
      throw const OtpWardException('create_account', 28);
    }
    input.clear();
    seeds[id] = seed;
    return seal(
      otpId,
      id,
      1,
      _apply({'kind': 'account', 'seed': seed, 'digits': settings.digits, 'period': settings.period}, edit),
    );
  }

  @override
  Uint8List createGroup(String otpId, String id, {required OtpEdit edit, required int now}) {
    _root();
    return seal(otpId, id, 1, _apply({'kind': 'group'}, edit));
  }

  @override
  Uint8List copy(String otpId, String id, int version, Uint8List envelope, String newId) {
    final json = _open(otpId, id, version, envelope);
    return Uint8List.fromList(utf8.encode(jsonEncode({...json, 'id': newId, 'v': 1})));
  }

  @override
  Uint8List createSettings(String otpId, String id, {required OtpEdit edit, required int now}) {
    _root();
    return seal(otpId, id, 1, _apply({'kind': 'settings'}, edit, now: now));
  }

  @override
  Uint8List update(
    String otpId,
    String id,
    int version,
    Uint8List envelope, {
    required OtpEdit edit,
    required int now,
  }) {
    final json = _open(otpId, id, version, envelope);
    return Uint8List.fromList(utf8.encode(jsonEncode(_apply({...json, 'v': version + 1}, edit, now: now))));
  }

  /// 换种子：种子换成输入缓冲区里的，设置换掉，「建议重新绑定」去掉
  @override
  Uint8List replaceSeedFromInput(
    String otpId,
    String id,
    int version,
    Uint8List envelope, {
    required OtpWardSettings settings,
    required int now,
  }) {
    final json = _open(otpId, id, version, envelope);
    final seed = utf8.decode(input);
    if (json['kind'] != 'account') throw const OtpWardException('update_item', 29);
    if (seed.isEmpty || !RegExp(r'^[A-Z2-7]+=*$').hasMatch(seed)) throw const OtpWardException('update_item', 28);
    input.clear();
    seeds[id] = seed;
    final next = {...json, 'v': version + 1, 'seed': seed, 'digits': settings.digits, 'period': settings.period}
      ..remove('rebind');
    return Uint8List.fromList(utf8.encode(jsonEncode(next)));
  }

  @override
  Uint8List replaceSeedFromScan(String otpId, String id, int version, Uint8List envelope, {required int now}) {
    final json = _open(otpId, id, version, envelope);
    final held = scan ?? (throw const OtpWardException('update_account_from_scan', 41));
    if (json['kind'] != 'account') throw const OtpWardException('update_account_from_scan', 29);
    scanClear();
    seeds[id] = held.seed;
    final next = {...json, 'v': version + 1, 'seed': held.seed, 'digits': held.digits}..remove('rebind');
    return Uint8List.fromList(utf8.encode(jsonEncode(next)));
  }

  // ---- 扫到、粘贴的内容：测试里由假平台放进来

  /// 扫到的链接：发行方、账号名、种子；为 null 时没有
  ({String issuer, String name, String seed, int digits})? scan;

  /// 扫到的是什么（链接之外的种类由测试直接设）
  OtpWardScanKind heldKind = OtpWardScanKind.none;

  /// 图片里有没有二维码：文件描述符 → 结果（没有的是「没有二维码」）
  final images = <int, ({String issuer, String name, String seed, int digits})>{};

  @override
  OtpWardScanKind get scanKind => heldKind;

  @override
  void scanClear() {
    scan = null;
    heldKind = OtpWardScanKind.none;
  }

  /// 假平台粘贴、扫到一条链接
  OtpWardScanKind hold(({String issuer, String name, String seed, int digits}) account) {
    scan = account;
    return heldKind = OtpWardScanKind.otpauth;
  }

  /// 图片里是 OTPWard 认得的别的种类（换手机的码、导出码）：文件描述符 → 种类
  final imageKinds = <int, OtpWardScanKind>{};

  @override
  OtpWardScanKind scanImage(int fd) {
    if (imageKinds[fd] case final kind?) return heldKind = kind;
    final found = images[fd];
    if (found == null) throw const OtpWardException('scan_image', 40);
    return hold(found);
  }

  @override
  OtpScanned scanned() {
    final held = scan ?? (throw const OtpWardException('scanned_account', 41));
    return OtpScanned(
      issuer: held.issuer,
      accountName: held.name,
      settings: OtpWardSettings(digits: held.digits),
    );
  }

  @override
  Uint8List createFromScan(String otpId, String id, {required OtpEdit edit, required int now}) {
    _root();
    final held = scan ?? (throw const OtpWardException('create_account_from_scan', 41));
    scanClear();
    seeds[id] = held.seed;
    return seal(
      otpId,
      id,
      1,
      _apply({
        'kind': 'account',
        'issuer': held.issuer,
        'name': held.name,
        'seed': held.seed,
        'digits': held.digits,
        'period': 30,
      }, edit),
    );
  }

  // ---- 阶段 8：恢复。假的恢复密钥就是 [fakeRecoveryKey]；恢复密钥槽的前 32 个字节就是根密钥

  /// 读进来的恢复密钥（[recoveryEnter] 之后）
  String? enteredRecovery;

  @override
  void recoveryEnter() {
    final text = utf8.decode(input);
    if (text == fakeVaultRecoveryKey) throw const OtpWardException('recovery_enter', 22);
    if (text.length != RecoveryGlyphs.length || text.split('').any((c) => !RecoveryGlyphs.alphabet.contains(c))) {
      throw const OtpWardException('recovery_enter', 21);
    }
    enteredRecovery = text;
    input.clear();
  }

  @override
  Uint8List signRecovery(String otpId, String challenge) {
    final key = enteredRecovery ?? (throw const OtpWardException('sign_recovery', 7));
    return Uint8List.fromList(utf8.encode('recovery:$key:$challenge'));
  }

  @override
  void recoveryOpen(String otpId, Uint8List slot, Uint8List rootPublicKey) {
    if (enteredRecovery == null) throw const OtpWardException('recovery_open', 7);
    final opened = Uint8List.fromList(slot.sublist(0, 32));
    enteredRecovery = null;
    if (!_same(publicOf(opened), rootPublicKey)) throw const OtpWardException('recovery_open', 25);
    root = opened;
  }

  static bool _same(Uint8List a, Uint8List b) =>
      a.length == b.length && List.generate(a.length, (i) => a[i] == b[i]).every((x) => x);

  // ---- 换手机：中转的内容前 32 个字节就是根密钥

  ({String instanceId, String transferId})? receiving;

  /// 扫到的换手机的码里的 id（测试放进来，heldKind 设成 transfer）
  OtpWardTransferIds? scannedTransfer;

  @override
  void transferStart(String instanceId, String transferId) =>
      receiving = (instanceId: instanceId, transferId: transferId);

  @override
  QrModules transferQr() {
    if (receiving == null) throw const OtpWardException('transfer_qr', 7);
    return _qr();
  }

  @override
  void transferReceive(String otpId, Uint8List content, Uint8List rootPublicKey) {
    if (receiving == null) throw const OtpWardException('transfer_receive', 7);
    receiving = null;
    final opened = Uint8List.fromList(content.sublist(0, 32));
    if (!_same(publicOf(opened), rootPublicKey)) throw const OtpWardException('transfer_receive', 25);
    root = opened;
  }

  @override
  OtpWardTransferIds transferScan() {
    final ids = heldKind == OtpWardScanKind.transfer ? scannedTransfer : null;
    scanClear();
    if (ids == null) throw const OtpWardException('transfer_scan', 23);
    sending = ids;
    return ids;
  }

  OtpWardTransferIds? sending;

  @override
  Uint8List transferSend(String otpId) {
    final root = _root();
    if (sending == null) throw const OtpWardException('transfer_send', 7);
    sending = null;
    return Uint8List.fromList([...root, ...List.filled(76, 0)]);
  }

  // ---- 导入：测试把「文件」放进 [files]（文件描述符 → 内容）

  final files = <int, FakeImportFile>{};

  /// 扫到的导出码（heldKind 设成 migration）是哪一张
  FakeImportFile? scannedMigration;

  /// 种子 → 有这个种子的第一条（登记的、这次导入的）
  final _known = <String, String>{};
  final _imported = <OtpWardImportedItem>[];
  final _skipped = <OtpWardSkipped>[];
  String? _importOtp;
  int _importLimit = 0;
  var _nextImport = 0;

  @override
  void importBegin(String otpId, {required int now, required int limit}) {
    _root();
    _importOtp = otpId;
    _importLimit = limit;
    _known.clear();
    _imported.clear();
    _skipped.clear();
  }

  /// 和真的一样：删除了的不算
  @override
  void importKnown(String id, int version, Uint8List envelope) {
    final json = _open(_importOtp!, id, version, envelope);
    if ((json['deletedAt'] as int? ?? 0) > 0) return;
    if (json['seed'] case final String seed) _known.putIfAbsent(seed, () => id);
  }

  /// 查了几次（单个添加前查重）
  var finds = 0;

  @override
  String? importFindScan() {
    if (_importOtp == null) throw const OtpWardException('import_find_scan', 7);
    final held = heldKind == OtpWardScanKind.otpauth ? scan : null;
    if (held == null) throw const OtpWardException('import_find_scan', 41);
    finds++;
    return _known[held.seed];
  }

  @override
  String? importFindInput() {
    if (_importOtp == null) throw const OtpWardException('import_find_input', 7);
    final seed = utf8.decode(input).replaceAll(RegExp('[ -]'), '');
    if (seed.isEmpty || !RegExp(r'^[A-Z2-7]+=*$').hasMatch(seed)) throw const OtpWardException('import_find_input', 28);
    finds++;
    return _known[seed];
  }

  OtpWardImportReport _take(FakeImportFile file) {
    var accounts = 0;
    var skipped = 0;
    for (final account in file.accounts) {
      if (_known.containsKey(account.seed) || _imported.length >= _importLimit) {
        _skipped.add(
          OtpWardSkipped(
            reason: _known.containsKey(account.seed) ? OtpWardSkipReason.duplicate : OtpWardSkipReason.limit,
            issuer: account.issuer,
            name: account.name,
          ),
        );
        skipped++;
        continue;
      }
      final id = '00000000-0000-4000-8000-${(++_nextImport).toString().padLeft(12, '0')}';
      _known[account.seed] = id;
      seeds[id] = account.seed;
      _imported.add(
        OtpWardImportedItem(
          id: id,
          recordType: OtpWardRecordType.account,
          envelope: seal(_importOtp!, id, 1, {
            'kind': 'account',
            'issuer': account.issuer,
            'name': account.name,
            'seed': account.seed,
            'digits': 6,
            'period': 30,
          }),
        ),
      );
      accounts++;
    }
    for (final skip in file.skipped) {
      _skipped.add(skip);
      skipped++;
    }
    return OtpWardImportReport(
      format: file.format,
      accounts: accounts,
      groups: 0,
      skipped: skipped,
      shortened: 0,
      batch: file.batch,
    );
  }

  @override
  Future<OtpWardImportReport> importFile(int fd, {Uint8List? password}) async {
    if (_importOtp == null) throw const OtpWardException('import_file', 7);
    final file = files[fd] ?? (throw const OtpWardException('import_file', 33));
    if (file.password case final expected?) {
      if (password == null) throw const OtpWardException('import_file', 35);
      if (utf8.decode(password) != expected) throw const OtpWardException('import_file', 36);
    }
    if (file.backup) {
      if (input.isEmpty) throw const OtpWardException('import_file', 38);
      if (utf8.decode(input) != fakeRecoveryKey) throw const OtpWardException('import_file', 36);
    }
    return _take(file);
  }

  @override
  OtpWardImportReport importScan() {
    final file = heldKind == OtpWardScanKind.migration ? scannedMigration : null;
    scanClear();
    if (file == null) throw const OtpWardException('import_scan', 41);
    return _take(file);
  }

  @override
  ({int items, int skipped}) importCounts() => (items: _imported.length, skipped: _skipped.length);

  @override
  OtpWardImportedItem importItem(int index) => _imported[index];

  @override
  OtpWardSkipped importSkipped(int index) => _skipped[index];

  @override
  void importEnd() {
    _importOtp = null;
    _imported.clear();
    _skipped.clear();
  }

  // ---- 导出：写进 [exports]（文件描述符 → 写了的 id）

  final exports = <int, List<String>>{};

  /// 最近一次加密备份带的恢复密钥槽
  Uint8List? lastExportSlot;

  /// 画过的二维码（看离开时清掉了没有）
  final qrs = <FakeQr>[];

  FakeQr _qr() {
    final qr = FakeQr();
    qrs.add(qr);
    return qr;
  }

  ({OtpWardExportKind kind, int fd, String otpId, Uint8List? slot})? exporting;
  var exportsAborted = 0;

  @override
  void exportBegin(
    OtpWardExportKind kind,
    int fd, {
    required String otpId,
    required int createdAt,
    Uint8List? recoverySlot,
  }) {
    _root();
    if (kind == OtpWardExportKind.backup && recoverySlot == null) throw const OtpWardException('export_begin', 30);
    exporting = (kind: kind, fd: fd, otpId: otpId, slot: recoverySlot);
    lastExportSlot = recoverySlot;
    exports[fd] = [];
  }

  /// 为真时写到这一条就失败
  String? failExportAt;

  @override
  bool exportItem(String id, int version, Uint8List envelope) {
    final current = exporting ?? (throw const OtpWardException('export_item', 7));
    if (id == failExportAt) throw const OtpWardException('export_item', 31);
    final order = this.order(current.otpId, id, version, envelope);
    if (order.deleted) return false;
    if (current.kind == OtpWardExportKind.uriList && order.kind != OtpRecordKind.account) return false;
    exports[current.fd]!.add(id);
    return true;
  }

  @override
  int exportFinish() {
    final current = exporting ?? (throw const OtpWardException('export_finish', 7));
    exporting = null;
    return exports[current.fd]!.length;
  }

  @override
  void exportAbort() {
    if (exporting == null) return;
    exporting = null;
    exportsAborted++;
  }

  @override
  QrModules itemQr(String otpId, String id, int version, Uint8List envelope) {
    final json = _open(otpId, id, version, envelope);
    if (json['kind'] != 'account') throw const OtpWardException('item_qr', 30);
    return _qr();
  }

  // ---- 换密钥

  Uint8List? _newRoot;
  final rekeyed = <String>{};
  var rekeyResets = 0;
  bool _markRebind = false;

  @override
  OtpWardEnabled rekeyBegin(String otpId, {required bool markRebind, required int now}) {
    _root();
    _newRoot = Uint8List.fromList(List.generate(32, (i) => 100 + i));
    _markRebind = markRebind;
    holdingRecovery = true;
    rekeyed.clear();
    final slot = Uint8List.fromList([..._newRoot!, ...List.filled(44, 8)]);
    return OtpWardEnabled(
      rootPublicKey: publicOf(_newRoot!),
      recoveryPublicKey: Uint8List(32)..fillRange(0, 32, 10),
      recoverySlot: slot,
      // 新的根密钥签的
      recoverySlotSignature: slotSignature(publicOf(_newRoot!), otpId, slot),
    );
  }

  @override
  Uint8List rekeyItem(String id, int version, Uint8List envelope) {
    if (_newRoot == null) throw const OtpWardException('rekey_item', 7);
    if (!rekeyed.add(id)) throw const OtpWardException('rekey_item', 8);
    final json = jsonDecode(utf8.decode(envelope)) as Map<String, Object?>;
    final marked = _markRebind && json['kind'] == 'account' && (json['deletedAt'] as int? ?? 0) == 0;
    return Uint8List.fromList(utf8.encode(jsonEncode({...json, 'v': version + 1, if (marked) 'rebind': true})));
  }

  @override
  OtpWardRekeySignatures rekeySign(String challenge) {
    if (_newRoot == null) throw const OtpWardException('sign_rekey', 7);
    return OtpWardRekeySignatures(oldRoot: Uint8List(64), newRoot: Uint8List(64), newRecovery: Uint8List(64));
  }

  @override
  void rekeyResetItems() {
    if (_newRoot == null) throw const OtpWardException('rekey_reset_items', 7);
    rekeyed.clear();
    rekeyResets++;
  }

  @override
  void rekeyCommit() {
    root = _newRoot ?? (throw const OtpWardException('rekey_commit', 7));
    _newRoot = null;
  }

  @override
  void rekeyAbort() {
    if (_newRoot == null) return;
    _newRoot = null;
    holdingRecovery = false;
  }
}

/// 假的恢复密钥（55 个字符）：测试用 App 自带的键盘一个一个按
final fakeRecoveryKey = [for (var i = 0; i < RecoveryGlyphs.length; i++) RecoveryGlyphs.alphabet[fakeGlyph(i)]].join();

/// 私密笔记本的恢复密钥（校验和的算法不同）：假 OTPWard 认出来报「别的方案」
final fakeVaultRecoveryKey = List.filled(RecoveryGlyphs.length, 'V').join();

/// 一个「文件」（或者一张导出码）里的东西
class FakeImportFile {
  const FakeImportFile({
    this.format = OtpWardImportFormat.aegis,
    this.accounts = const [],
    this.skipped = const [],
    this.password,
    this.backup = false,
    this.batch,
  });

  final OtpWardImportFormat format;
  final List<({String issuer, String name, String seed})> accounts;
  final List<OtpWardSkipped> skipped;

  /// 加密的：要这个密码
  final String? password;

  /// 自己的加密备份：要 [fakeRecoveryKey]
  final bool backup;
  final OtpWardBatch? batch;
}

/// 假的二维码：21 格，对角线是深色
class FakeQr implements QrModules {
  var _disposed = false;

  @override
  int get size => 21;

  @override
  bool isDark(int x, int y) {
    if (_disposed) throw StateError('disposed');
    return x == y || (x < 7 && y < 7);
  }

  @override
  bool get disposed => _disposed;

  @override
  void dispose() => _disposed = true;
}

class _FakeCipher implements OtpCipher {
  _FakeCipher(this.ward, this.otpId);

  final FakeOtpWard ward;

  @override
  final String otpId;

  void _check() {
    if (ward.root == null) throw StateError('locked');
  }

  @override
  OtpItemState? inspect(String id, int version, Uint8List envelope) {
    _check();
    try {
      final order = ward.order(otpId, id, version, envelope);
      return OtpItemState(
        deleted: order.deleted,
        deletedAt: order.deletedAt,
        retentionDays: order.retentionDays,
        retentionModifiedAt: order.retentionModifiedAt,
      );
    } on OtpWardException {
      // 阶段 6 的测试放的是任意字节：当成没删的
      return const OtpItemState(deleted: false, deletedAt: 0);
    }
  }

  @override
  OtpMerged merge(
    String id, {
    required int localVersion,
    required Uint8List local,
    required int remoteVersion,
    required Uint8List remote,
  }) {
    _check();
    // 不按字段合并（OTPWard 自己的测试管），本机的那一份换成服务端的版本加 1
    return (
      envelope: reseal(id, localVersion, local, remoteVersion + 1),
      version: remoteVersion + 1,
      keptAfterDelete: false,
    );
  }

  @override
  Uint8List reseal(String id, int version, Uint8List envelope, int newVersion) {
    _check();
    try {
      final json = jsonDecode(utf8.decode(envelope)) as Map<String, Object?>;
      return Uint8List.fromList(utf8.encode(jsonEncode({...json, 'v': newVersion})));
    } on FormatException {
      return envelope;
    }
  }
}

class FakeOtpPlatform implements OtpPlatform {
  FakeOtpPlatform(this.ward);

  final FakeOtpWard ward;
  OtpDeviceAvailability available = OtpDeviceAvailability.ready;

  /// Keystore 里的密钥：别名 → 包着的根密钥
  final keys = <String, Uint8List>{};

  /// 失效了的密钥（去掉过锁屏）
  final invalidated = <String>{};

  /// 验证通过了却解不开的密钥（D52：有的手机上 StrongBox 里的解密一律被拒）：弹过验证框之后报 invalidated
  final unreadable = <String>{};

  /// 下一次验证框的结果（按顺序用掉）：null 表示通过
  final outcomes = <OtpKeyError?>[];
  final prompts = <OtpPromptText>[];
  final aads = <String>[];

  /// 复制过几次恢复密钥
  var copies = 0;

  /// 新建文件：下一个文件描述符；为 null 时表示取消
  int? nextDocument = 41;

  /// 给了时，验证框、选位置存文件的系统界面一直开着，直到它完成（测试里在这期间离开 App、回来）
  Completer<void>? hold;

  Future<void> _prompt(OtpPromptText prompt) async {
    prompts.add(prompt);
    if (hold case final hold?) await hold.future;
    final outcome = outcomes.isEmpty ? null : outcomes.removeAt(0);
    if (outcome != null) throw OtpKeyException(outcome);
  }

  @override
  Future<OtpDeviceAvailability> availability() async => available;

  @override
  Future<OtpSealed> seal(String alias, Uint8List aad, OtpPromptText prompt) async {
    if (available == OtpDeviceAvailability.noLockScreen) throw const OtpKeyException(OtpKeyError.noCredential);
    await _prompt(prompt);
    final root = ward.root ?? (throw const OtpKeyException(OtpKeyError.otpward, 'export', 6));
    keys[alias] = Uint8List.fromList(root);
    invalidated.remove(alias);
    unreadable.remove(alias);
    aads.add(utf8.decode(aad));
    return OtpSealed(Uint8List(12), Uint8List.fromList([...root, ...aad]), strongBox: false);
  }

  /// 测试里事先放好的设备槽（不弹验证框）
  SealedData sealFor(String alias, Uint8List root, Uint8List aad) {
    keys[alias] = Uint8List.fromList(root);
    return SealedData(Uint8List(12), Uint8List.fromList([...root, ...aad]));
  }

  @override
  Future<void> open(String alias, SealedData sealed, Uint8List aad, OtpPromptText prompt) async {
    final root = keys[alias];
    if (root == null) throw const OtpKeyException(OtpKeyError.notFound);
    if (invalidated.contains(alias)) throw const OtpKeyException(OtpKeyError.invalidated);
    await _prompt(prompt);
    if (unreadable.contains(alias)) throw const OtpKeyException(OtpKeyError.invalidated, 'AEADBadTagException');
    // 附加数据对不上就解不开
    final tail = sealed.ciphertext.sublist(32);
    if (utf8.decode(tail) != utf8.decode(aad)) throw const OtpKeyException(OtpKeyError.failed, 'tag');
    aads.add(utf8.decode(aad));
    ward.root = Uint8List.fromList(root);
  }

  @override
  Future<void> delete(String alias) async {
    keys.remove(alias);
    invalidated.remove(alias);
    unreadable.remove(alias);
  }

  /// 剪贴板里的链接（粘贴时交给假 OTPWard）；为 null 时剪贴板是空的
  ({String issuer, String name, String seed, int digits})? clipboardLink;

  /// 剪贴板里是别的文字（OTPWard 不认得）
  bool clipboardJunk = false;

  /// 剪贴板里是 OTPWard 认得的别的种类（换手机的码、导出码）
  OtpWardScanKind? clipboardKind;

  @override
  Future<int?> pasteScan() async {
    if (clipboardJunk) return 41;
    if (clipboardKind case final kind?) {
      ward.heldKind = kind;
      clipboardKind = null;
      return 0;
    }
    final link = clipboardLink;
    if (link == null) return null;
    ward.hold(link);
    // 认出来了：清空剪贴板
    clipboardLink = null;
    return 0;
  }

  /// 下一次选图片得到的文件描述符；为 null 时表示取消
  int? nextImage;

  @override
  Future<int?> pickImage() async => nextImage;

  /// 复制过的验证码
  final copiedCodes = <String>[];

  /// 系统会不会自己弹剪贴板的预览（Android 13 起会）
  bool systemClipboardPreview = false;

  /// 问相机权限时的结果
  OtpCameraPermission camera = OtpCameraPermission.granted;
  int cameraRequests = 0;
  int settingsOpened = 0;

  /// 相机打不开
  bool cameraFails = false;

  /// 正开着的扫码视图（[scannerView] 挂上的），测试用它模拟扫到
  FakeScanner? scanner;

  @override
  Future<OtpCameraPermission> requestCamera() async {
    cameraRequests++;
    return camera;
  }

  @override
  Future<void> openAppSettings() async => settingsOpened++;

  // 和真的原生视图一样：挂上时打开一次相机，之后重建不再打开
  @override
  Widget scannerView(OtpScannerEvents events) => _FakeScannerView(this, events);

  @override
  Future<bool> copyCode(String code) async {
    copiedCodes.add(code);
    return systemClipboardPreview;
  }

  @override
  Future<bool> copyRecoveryKey() async {
    if (!ward.holdingRecovery) throw const OtpKeyException(OtpKeyError.otpward, 'none', 7);
    copies++;
    return false;
  }

  /// 新建的文件名（导出时看建议的名字）
  final createdNames = <String>[];

  @override
  Future<int?> createDocument(String name, {String mime = 'text/plain'}) async {
    createdNames.add(name);
    if (hold case final hold?) await hold.future;
    return nextDocument;
  }

  var deletedDocuments = 0;

  @override
  Future<void> deleteCreatedDocument() async => deletedDocuments++;

  /// 忘掉过几次最近新建、最近选的文件
  var forgotDocuments = 0;

  @override
  Future<void> forgetDocuments() async => forgotDocuments++;

  /// 选文件导入：下一次得到的文件描述符；为 null 时表示取消
  int? nextOpen;
  int? _opened;

  @override
  Future<int?> openDocument() async => _opened = nextOpen;

  @override
  Future<int?> reopenDocument() async => _opened;
}

/// 假实例上的验证码器：启用、挑战、解锁、上锁、停用、重置，以及空的拉取和推送
class OtpServer {
  /// 服务端的时间比手机快多少（负的是慢），挑战的响应里带的 server_time 按它算
  Duration clockSkew = Duration.zero;

  OtpServer(this.server) {
    server.routes.addAll({
      'GET $origin/api/v1/otp': (_, _) => json(200, status()),
      'GET $origin/api/v1/otp/challenge': (request, _) {
        if (info == null && request.uri.queryParameters['purpose'] != 'enable') return apiError(404, 'not_found');
        return json(200, {
          'challenge': 'c${++_challenges}.x.n.m',
          'expires_at': 1,
          // 服务端的时间：手机的时间加上 [clockSkew]
          'server_time': DateTime.now().millisecondsSinceEpoch + clockSkew.inMilliseconds,
        });
      },
      'POST $origin/api/v1/otp/enable': (_, body) {
        if (info != null) return apiError(409, 'otp_exists');
        final request = body! as Map<String, Object?>;
        enables.add(request);
        recoverySlot = request['recovery_slot'] as String?;
        recoverySlotSignature = request['recovery_slot_signature'] as String?;
        info = {
          'otp_id': request['otp_id'],
          'sign_alg': 'ed25519',
          'root_public_key': request['root_public_key'],
          'recovery_public_key': request['recovery_public_key'],
          'created_at': 1,
        };
        unlocked = true;
        return json(200, status());
      },
      'POST $origin/api/v1/otp/unlock': (_, body) {
        if (info == null) return apiError(404, 'not_found');
        if (rejectSignature) return apiError(401, 'invalid_signature');
        unlocks.add((body! as Map).cast<String, Object?>());
        unlocked = true;
        return json(200, {'unlocked_until': 2});
      },
      'POST $origin/api/v1/otp/lock': (_, _) {
        locks++;
        unlocked = false;
        return json(204, null);
      },
      'POST $origin/api/v1/otp/disable': (_, body) {
        if (reauthRequired) {
          reauthRequired = false;
          return apiError(403, 'reauth_required');
        }
        disables.add((body! as Map).cast<String, Object?>());
        info = null;
        unlocked = false;
        return json(204, null);
      },
      'POST $origin/api/v1/otp/reset': (_, _) {
        if (reauthRequired) {
          reauthRequired = false;
          return apiError(403, 'reauth_required');
        }
        resets++;
        info = null;
        unlocked = false;
        return json(204, null);
      },
      'POST $origin/api/v1/otp/recovery': (_, body) {
        if (info == null) return apiError(404, 'not_found');
        final request = (body! as Map).cast<String, Object?>();
        final signature = utf8.decode(base64Url.decode(base64Url.normalize(request['signature']! as String)));
        if (signature != 'recovery:$fakeRecoveryKey:${request['challenge']}') return apiError(401, 'invalid_signature');
        recoveries++;
        return json(200, {'otp_id': info!['otp_id'], 'recovery_slot': recoverySlot});
      },
      'POST $origin/api/v1/otp/recovery-slot-signature': (_, body) {
        if (info == null) return apiError(404, 'not_found');
        if (!unlocked) return apiError(423, 'otp_locked');
        slotSignatures++;
        recoverySlotSignature = (body! as Map)['recovery_slot_signature'] as String;
        return json(200, {'ok': true});
      },
      'POST $origin/api/v1/otp/transfers': (_, _) {
        final id = startTransfer();
        return json(200, {'id': id, 'expires_at': transfers[id]!.expiresAt});
      },
      'POST $origin/api/v1/otp/rekeys': (_, _) {
        if (!unlocked) return apiError(423, 'otp_locked');
        final id = 'eeee0000-0000-4000-8000-${(++_rekeys).toString().padLeft(12, '0')}';
        final staged = <Map<String, Object?>>[];
        final base = '$origin/api/v1/otp/rekeys/$id';
        server.routes['POST $base/items'] = (_, body) {
          staged.addAll(((body! as Map)['items'] as List).cast<Map<String, Object?>>());
          return json(204, null);
        };
        server.routes['POST $base/commit'] = (options, body) {
          if (rekeyConflicts > 0) {
            rekeyConflicts--;
            return apiError(
              409,
              'conflict',
              details: {'reason': 'items_changed', 'missing': 1, 'stale': 0, 'extra': 0},
            );
          }
          final request = (body! as Map).cast<String, Object?>();
          rekeyCommits.add({...request, 'items': staged});
          recoverySlot = request['recovery_slot'] as String?;
          recoverySlotSignature = request['recovery_slot_signature'] as String?;
          info = {
            ...info!,
            'root_public_key': request['root_public_key'],
            'recovery_public_key': request['recovery_public_key'],
            'rekeyed_at': 2,
          };
          // 换好了，响应却丢在网络上
          if (rekeyResponseLost) {
            rekeyResponseLost = false;
            throw DioException.connectionError(requestOptions: options, reason: 'response lost');
          }
          return json(200, {'seq': ++_seq});
        };
        server.routes['DELETE $base'] = (_, _) {
          rekeysCanceled++;
          return json(204, null);
        };
        return json(200, {'id': id, 'expires_at': 1});
      },
      'DELETE $origin/api/v1/backups': (_, _) {
        if (reauthRequired) {
          reauthRequired = false;
          return apiError(403, 'reauth_required');
        }
        final removed = backups;
        backups = 0;
        return json(200, {'removed': removed});
      },
      'GET $origin/api/v1/otp/changes': (_, _) {
        if (info == null) return apiError(404, 'not_found');
        if (!unlocked) return apiError(423, 'otp_locked');
        return json(200, {'epoch': 1, 'seq': 0, 'items': [], 'deleted': [], 'next_cursor': 0, 'has_more': false});
      },
      'POST $origin/api/v1/otp/push': (_, body) {
        if (!unlocked) return apiError(423, 'otp_locked');
        final mutations = ((body! as Map)['mutations'] as List).cast<Map<String, Object?>>();
        pushed.addAll(mutations);
        return json(200, {
          'results': [
            for (final m in mutations)
              {
                'mutation_id': m['mutation_id'],
                'status': 'ok',
                'change_seq': ++_seq,
                if (m['type'] != 'item.purge') 'version': (m['base_version']! as int) + 1,
              },
          ],
        });
      },
    });
  }

  final FakeInstance server;

  /// 推上来的变更（条目的密文、彻底删除）
  final pushed = <Map<String, Object?>>[];
  var _seq = 0;

  /// 启用着时是 GET /otp 里的 otp
  Map<String, Object?>? info;
  bool unlocked = false;

  /// 为真时解锁的签名不对（服务端登记的是别的根密钥）
  bool rejectSignature = false;

  /// 为真时下一次停用、重置先要求再次验证主密码
  bool reauthRequired = false;
  final enables = <Map<String, Object?>>[];
  final unlocks = <Map<String, Object?>>[];
  final disables = <Map<String, Object?>>[];
  var locks = 0;
  var resets = 0;
  var _challenges = 0;

  /// 恢复密钥槽（base64url）：启用、换密钥时登记的
  String? recoverySlot;
  var recoveries = 0;

  /// 换手机的中转：id → 状态
  final transfers = <String, FakeTransfer>{};
  var _transfers = 0;

  /// 新手机发起一次中转（POST /otp/transfers），返回 id。测试里扮演新手机时直接调。[own]：发起的是这台手机自己的会话
  String startTransfer({bool own = false}) {
    final id = '7e57a000-0000-4000-8000-${(++_transfers).toString().padLeft(12, '0')}';
    final transfer = transfers[id] = FakeTransfer();
    final base = '$origin/api/v1/otp/transfers/$id';
    server.routes['GET $base'] = (_, _) {
      if (transfer.canceled) return apiError(404, 'not_found');
      return json(200, {
        'id': id,
        'device_name': ?transferDevice,
        'signed_in_at': 1796688000000,
        'created_at': 1796688000000,
        'expires_at': transfer.expiresAt,
        'ready': transfer.content != null,
        'own': own,
      });
    };
    server.routes['PUT $base'] = (_, body) {
      if (transfer.canceled) return apiError(404, 'not_found');
      if (own) return apiError(403, 'transfer_own_session');
      if (transfer.content != null) return apiError(409, 'conflict');
      transfer.content = (body! as Map)['content'] as String;
      return json(204, null);
    };
    server.routes['POST $base/take'] = (_, _) {
      if (transfer.canceled || transfer.taken) return apiError(404, 'not_found');
      final content = transfer.content;
      if (content == null) return json(200, {'ready': false});
      transfer.taken = true;
      return json(200, {'ready': true, 'content': content});
    };
    server.routes['DELETE $base'] = (_, _) {
      transfer.canceled = true;
      return json(204, null);
    };
    return id;
  }

  /// 发起中转的会话登记的设备名
  String? transferDevice = 'Pixel 9';

  /// 换密钥：还要回几次 409 items_changed；提交了的请求（带着暂存的条目）
  var rekeyConflicts = 0;

  /// 下一次换密钥的提交：服务端换好了，响应丢了
  var rekeyResponseLost = false;
  final rekeyCommits = <Map<String, Object?>>[];
  var rekeysCanceled = 0;
  var _rekeys = 0;

  /// 开始过几次换密钥（最近一次的 id 以它结尾）
  int get rekeyCount => _rekeys;

  /// 实例备份的份数（DELETE /backups 删掉）
  var backups = 0;

  Map<String, Object?> status() => {
    'enabled': info != null,
    'otp': ?info,
    'unlocked': unlocked,
    if (unlocked && info != null && recoverySlot != null) 'recovery_slot': recoverySlot,
    if (unlocked && info != null) 'recovery_slot_signature': recoverySlotSignature,
  };

  /// 服务端存着的恢复密钥槽的签名（启用、换密钥、补签时写进来）
  String? recoverySlotSignature;

  /// 补签过几次（POST /otp/recovery-slot-signature）
  var slotSignatures = 0;

  /// 别处启用的：服务端有，这台手机没有设备槽。[root] 给了时恢复密钥槽里装的是它（假 OTPWard 解得开）
  void enabledElsewhere(String otpId, Uint8List rootPublic, {Uint8List? root}) {
    info = {
      'otp_id': otpId,
      'sign_alg': 'ed25519',
      'root_public_key': base64Url.encode(rootPublic).replaceAll('=', ''),
      'recovery_public_key': 'AAAA',
      'created_at': 1,
    };
    if (root != null) recoverySlot = base64Url.encode([...root, ...List.filled(44, 7)]).replaceAll('=', '');
  }
}

/// 假实例上的一次换手机中转
class FakeTransfer {
  final expiresAt = DateTime.now().add(const Duration(minutes: 5)).millisecondsSinceEpoch;

  /// 旧手机放进来的（base64url）
  String? content;
  bool taken = false;
  bool canceled = false;
}

/// 假的扫码视图：测试里模拟「扫到了」
class FakeScanner implements OtpScannerControl {
  FakeScanner(this.platform, this.events);

  final FakeOtpPlatform platform;
  final OtpScannerEvents events;
  bool? torchOn;
  int resumes = 0;

  /// 扫到一个账号的二维码
  void found(({String issuer, String name, String seed, int digits}) account) {
    platform.ward.hold(account);
    events.found();
  }

  /// 扫到一个 OTPWard 认得、但现在还不支持的种类
  void foundKind(OtpWardScanKind kind) {
    platform.ward.heldKind = kind;
    events.found();
  }

  @override
  Future<void> torch(bool on) async => torchOn = on;

  @override
  Future<void> resume() async => resumes++;
}

class _FakeScannerView extends StatefulWidget {
  const _FakeScannerView(this.platform, this.events);

  final FakeOtpPlatform platform;
  final OtpScannerEvents events;

  @override
  State<_FakeScannerView> createState() => _FakeScannerViewState();
}

class _FakeScannerViewState extends State<_FakeScannerView> {
  @override
  void initState() {
    super.initState();
    final scanner = widget.platform.scanner = FakeScanner(widget.platform, widget.events);
    scheduleMicrotask(
      () => widget.platform.cameraFails ? widget.events.failed() : widget.events.ready(scanner, torch: true),
    );
  }

  @override
  Widget build(BuildContext context) => const ColoredBox(color: Color(0xFF303030));
}
