// 验证码器碰密钥的部分都在 OTPWard（Rust，docs/20-otp-authenticator-plan.md 第 5.1 节），这里是 App 用到的那一层：
// 设好 SecureNote 的配置（docs/06-crypto-spec.md 第 9 节）、签名、启用、显示和核对恢复密钥、App 自带键盘的安全输入，
// 以及给同步引擎的 [OtpCipher]。经过 [OtpWardPort] 调用，部件测试里换成假的（电脑上的 CI 没有 Rust 编的库）。
//
// 进出这一层的都不是秘密：公钥、签名、密文、恢复密钥每个字符的字形编号（放在原生内存里，画完清零）。
// 阶段 8：恢复、换手机、导入、导出、换密钥。二维码（换手机的码、账号的码里有秘密）只给黑白方块，放在原生内存里，
// 画完清零；导入时别家备份的密码是唯一经过 Dart 的秘密（docs/05-threat-model.md 第 8.5 节），用完清零。
import 'dart:isolate';
import 'dart:typed_data';

import 'package:otpward/otpward.dart';
import 'package:riverpod_annotation/riverpod_annotation.dart';
import 'package:sn_store/sn_store.dart';

export 'package:otpward/otpward.dart'
    show
        OtpWardAlgorithm,
        OtpWardBatch,
        OtpWardEnabled,
        OtpWardEnableSignatures,
        OtpWardException,
        OtpWardExportKind,
        OtpWardImportedItem,
        OtpWardImportFormat,
        OtpWardImportReport,
        OtpWardPurpose,
        OtpWardRecordType,
        OtpWardRekeySignatures,
        OtpWardScanKind,
        OtpWardSettings,
        OtpWardSkipped,
        OtpWardSkipReason,
        OtpWardTransferIds;

part 'otp_ward.g.dart';

/// SecureNote 给 OTPWard 的配置（docs/06-crypto-spec.md 第 9 节）
const securenoteOtpProfile = OtpWardProfile(
  magic: [0x53, 0x4E],
  envelopeVersion: 1,
  kindItem: 8,
  kindRecoverySlot: 9,
  kindTransfer: 10,
  domain: 'securenote/v1',
  transferScheme: 'securenote-otp-transfer',
  transferVersion: 1,
  backupFormat: 'securenote-otp-backup',
  backupVersion: 1,
);

/// 新的恢复密钥的字形编号（0 到 31，对应 [alphabet]）。按编号逐个画，不拼成字符串；画完 [dispose] 清零
abstract interface class RecoveryGlyphs {
  /// 字符数（11 组，每组 5 个）
  static const length = OtpWardRecoveryGlyphs.length;
  static const groupLength = OtpWardRecoveryGlyphs.groupLength;
  static const groups = OtpWardRecoveryGlyphs.groups;

  /// Crockford Base32 的字母表
  static const alphabet = OtpWardRecoveryGlyphs.alphabet;

  int operator [](int i);
  bool get disposed;
  void dispose();
}

/// 种子的字母表（RFC 4648 Base32），手动输入时自带键盘用
const base32Alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

/// 条目是账号、分组，还是设置记录（各台手机共用的设置，比如「最近删除」保留几天；docs/06-crypto-spec.md 第 9.5 节）
enum OtpRecordKind { account, group, settings }

/// 排在列表里哪个位置要用的几项，不带名字（OTPWard 的 `item_order`）。列表靠它给全部条目排序，
/// 名字只解开看得见的那几行（docs/20-otp-authenticator-plan.md 第 5.3 节）
class OtpItemOrder {
  const OtpItemOrder({
    required this.kind,
    this.deleted = false,
    this.deletedAt = 0,
    this.pinned = false,
    this.groupId = '',
    this.sortKey = '',
    this.retentionDays = 0,
    this.retentionModifiedAt = 0,
  });

  /// 更新的格式时为 null：原样留着、只读显示，不改写
  final OtpRecordKind? kind;
  final bool deleted;

  /// 删除时间（毫秒）；没删或恢复了为 0
  final int deletedAt;
  final bool pinned;

  /// 所在分组的 id，没有分组为空
  final String groupId;

  /// 排序键，没有时为空
  final String sortKey;

  /// 设置记录写的「最近删除」保留天数；别的条目、没写时为 0
  final int retentionDays;

  /// 保留天数是什么时候写的（毫秒）。有几条设置记录时以写得最晚的为准
  final int retentionModifiedAt;
}

/// 显示用的字段（OTPWard 的 `item_info`，没有种子）
class OtpItemDetails {
  const OtpItemDetails({
    required this.kind,
    this.issuer = '',
    this.accountName = '',
    this.groupName = '',
    this.note = '',
    this.icon = '',
    this.needsRebind = false,
    this.settings,
  });

  final OtpRecordKind? kind;
  final String issuer;
  final String accountName;

  /// 分组的名字（分组才有）
  final String groupName;
  final String note;
  final String icon;
  final bool needsRebind;

  /// 算法、位数、周期；分组为 null
  final OtpWardSettings? settings;
}

/// 要改的字段，没设的不改
class OtpEdit {
  const OtpEdit({
    this.issuer,
    this.accountName,
    this.groupName,
    this.group,
    this.sortKey,
    this.pinned,
    this.note,
    this.icon,
    this.deletedAt,
    this.retentionDays,
  });

  final String? issuer;
  final String? accountName;
  final String? groupName;

  /// 放进哪个分组：(null) 是不放进任何分组；整个为 null 时不改
  final (String?,)? group;
  final String? sortKey;
  final bool? pinned;
  final String? note;
  final String? icon;

  /// 删除时间（毫秒），0 是恢复
  final int? deletedAt;

  /// 「最近删除」保留几天（只用于设置记录）
  final int? retentionDays;
}

/// 扫到、粘贴的 `otpauth://` 链接里不是秘密的几项；种子留在 OTPWard 里
class OtpScanned {
  const OtpScanned({required this.issuer, required this.accountName, required this.settings});

  final String issuer;
  final String accountName;
  final OtpWardSettings settings;
}

/// 二维码的黑白方块，放在原生内存里：换手机的码、账号的码里都有秘密，不拼成字符串、不复制到 Dart 的堆。
/// 按格子画，离开屏幕就 [dispose]（清零）
abstract interface class QrModules {
  /// 一边有几格
  int get size;
  bool isDark(int x, int y);
  bool get disposed;
  void dispose();
}

abstract interface class OtpWardPort {
  /// 打开锁定内存、设好配置。可以重复调用。锁不住内存时抛出 [OtpWardException]
  void prepare();

  /// 根密钥在不在
  bool get rootLoaded;

  /// 清零全部密钥和输入缓冲区，结束做到一半的操作
  void lock();

  Uint8List rootPublicKey();

  /// 用根签名私钥签服务端的挑战
  Uint8List sign(OtpWardPurpose purpose, String otpId, String challenge);

  /// 生成根密钥和恢复密钥：根密钥载入，恢复密钥留着等显示、核对，直到 [forgetRecoveryKey]
  OtpWardEnabled enable(String otpId);

  OtpWardEnableSignatures signEnable(String challenge);

  RecoveryGlyphs recoveryGlyphs();

  /// 输入缓冲区里是不是恢复密钥的第 [group] 组（0 到 10）
  bool recoveryGroupMatches(int group);

  void forgetRecoveryKey();

  /// 把恢复密钥写进 [fd]（OTPWard 写完关掉）
  void writeRecoveryKey(int fd, List<int> header);

  /// App 自带键盘的一个字符；返回缓冲区里的字符数
  int inputPush(int char);
  int inputPop();
  void inputClear();

  /// 输入缓冲区里第 [index] 个字符的码值，画回显时逐个取（不在 Dart 里另存一份）；越界、锁定内存没打开时为 null
  int? inputChar(int index);

  /// 用当前载入的根密钥给恢复密钥槽签名（docs/06-crypto-spec.md 第 9.8 节，`otp-slot`）
  Uint8List signRecoverySlot(String otpId, Uint8List slot);

  /// 用当前载入的根密钥推出的公钥核对恢复密钥槽的签名
  bool verifyRecoverySlot(String otpId, Uint8List slot, Uint8List signature);

  /// 给同步引擎用的
  OtpCipher cipher(String otpId);

  // ---- 条目（M13 阶段 7）。解不开时抛 [OtpWardException]，上了锁时 isLocked

  OtpItemOrder order(String otpId, String id, int version, Uint8List envelope);
  OtpItemDetails details(String otpId, String id, int version, Uint8List envelope);

  /// 账号在 [unixTime]（秒）的验证码，按位数补齐前导 0
  String code(String otpId, String id, int version, Uint8List envelope, int unixTime);

  /// 新建账号（版本 1），种子是输入缓冲区里的 Base32，成功后缓冲区清空
  Uint8List createAccount(
    String otpId,
    String id, {
    required OtpWardSettings settings,
    required OtpEdit edit,
    required int now,
  });

  /// 新建分组（版本 1），[edit] 要给名字
  Uint8List createGroup(String otpId, String id, {required OtpEdit edit, required int now});

  /// 新建设置记录（版本 1），[edit] 只能给保留天数。已经有设置记录时改那一条，不另建
  Uint8List createSettings(String otpId, String id, {required OtpEdit edit, required int now});

  /// 同一条原样换成 [newId]、版本 1 重新加密（服务端彻底删除了本机没删的那条，重新上传时用）
  Uint8List copy(String otpId, String id, int version, Uint8List envelope, String newId);

  /// 改一条，返回版本加 1 的密文
  Uint8List update(String otpId, String id, int version, Uint8List envelope, {required OtpEdit edit, required int now});

  /// 换一个账号的种子（阶段 8：到网站重新绑定之后）：输入缓冲区里的 Base32 加 [settings]，版本加 1。
  /// 名字、分组、备注、图标、顺序不变，「建议重新绑定」的标记去掉；成功后缓冲区清空
  Uint8List replaceSeedFromInput(
    String otpId,
    String id,
    int version,
    Uint8List envelope, {
    required OtpWardSettings settings,
    required int now,
  });

  /// 同上，种子和设置用扫到、粘贴的链接里的（之后扫到的内容清掉）
  Uint8List replaceSeedFromScan(String otpId, String id, int version, Uint8List envelope, {required int now});

  // ---- 扫到、粘贴的内容：Kotlin 交给 OTPWard，Dart 只看种类和不是秘密的字段

  OtpWardScanKind get scanKind;
  void scanClear();

  /// 从图片文件 [fd] 里找二维码（OTPWard 读完关掉）。没有二维码时抛 [OtpWardException]（isNoCode）
  OtpWardScanKind scanImage(int fd);

  /// 扫到的链接里的发行方、账号名和设置
  OtpScanned scanned();

  /// 用扫到的链接新建账号（版本 1），之后扫到的内容清掉
  Uint8List createFromScan(String otpId, String id, {required OtpEdit edit, required int now});

  // ---- 恢复（M13 阶段 8）：恢复密钥由 App 自带的键盘输进输入缓冲区

  /// 读输入缓冲区里的恢复密钥。不对时抛 [OtpWardException]（isBadRecoveryKey、isOtherSchemeRecoveryKey），输入留着
  void recoveryEnter();

  /// 用恢复密钥派生的签名私钥签服务端的挑战（recovery）
  Uint8List signRecovery(String otpId, String challenge);

  /// 解开恢复密钥槽；根签名公钥和 [rootPublicKey] 一样才载入根密钥（否则 isWrongRootKey）
  void recoveryOpen(String otpId, Uint8List slot, Uint8List rootPublicKey);

  // ---- 换手机：新手机显示码，旧手机扫码、经服务端转交包好的根密钥

  /// 新手机：为实例 [instanceId] 上的中转 [transferId] 生成临时密钥
  void transferStart(String instanceId, String transferId);

  /// 新手机：换手机的码
  QrModules transferQr();

  /// 新手机：解开旧手机放进中转的内容；根签名公钥对得上才载入根密钥
  void transferReceive(String otpId, Uint8List content, Uint8List rootPublicKey);

  /// 旧手机：扫到的换手机的码里的两个 id
  OtpWardTransferIds transferScan();

  /// 旧手机：给扫到的那台包好根密钥，返回要放进中转的内容
  Uint8List transferSend(String otpId);

  // ---- 导入：先登记已有的全部条目（重复的跳过、分组按名字并入），再读文件、扫到的导出码

  void importBegin(String otpId, {required int now, required int limit});
  void importKnown(String id, int version, Uint8List envelope);

  /// 读文件 [fd]（OTPWard 读完关掉）。加密的要 [password]（用完清零），自己的加密备份要输入缓冲区里的恢复密钥
  Future<OtpWardImportReport> importFile(int fd, {Uint8List? password});

  /// 导入扫到的导出码、链接
  OtpWardImportReport importScan();

  /// 种子和扫到的链接一样的那一条的 id（登记过的、这次导入的；只比种子，不比名字和设置），没有时为 null。
  /// 扫到的留着，没有重复照样能加。单个添加前查重用：[importBegin]（上限 0）、[importKnown] 全部、查、[importEnd]
  String? importFindScan();

  /// 同上，比的是输入缓冲区里的 Base32（空格、短横线跳过）；不是种子时抛 [OtpWardException]。输入留着
  String? importFindInput();
  ({int items, int skipped}) importCounts();
  OtpWardImportedItem importItem(int index);
  OtpWardSkipped importSkipped(int index);
  void importEnd();

  // ---- 导出：OTPWard 直接写文件

  void exportBegin(
    OtpWardExportKind kind,
    int fd, {
    required String otpId,
    required int createdAt,
    Uint8List? recoverySlot,
  });

  /// 写一条；返回写了没有（删除了的、链接列表里的分组不写）
  bool exportItem(String id, int version, Uint8List envelope);

  /// 写完、关掉文件，返回写了几条
  int exportFinish();

  /// 放弃（文件关掉，写了一半的由调用方删掉）
  void exportAbort();

  /// 一个账号的二维码
  QrModules itemQr(String otpId, String id, int version, Uint8List envelope);

  // ---- 换密钥（重新生成恢复密钥时根密钥一起换，docs/06-crypto-spec.md 第 9.10 节）

  /// 生成新的根密钥和恢复密钥（新的恢复密钥留着等显示、核对）。[markRebind] 时没删的账号都标成建议重新绑定
  OtpWardEnabled rekeyBegin(String otpId, {required bool markRebind, required int now});

  /// 一条用新密钥重新加密，版本加 1
  Uint8List rekeyItem(String id, int version, Uint8List envelope);
  OtpWardRekeySignatures rekeySign(String challenge);

  /// 服务端因为条目变了拒绝时：忘掉重新加密过的条目，新的两把密钥留着（拉回变化后再来一遍，不用换恢复密钥）
  void rekeyResetItems();

  /// 服务端换好了：本机换成新的根密钥（新的恢复密钥还留着）
  void rekeyCommit();

  /// 放弃：旧的根密钥留着
  void rekeyAbort();
}

class _Qr implements QrModules {
  _Qr(this._code);

  final OtpWardQrCode _code;

  @override
  int get size => _code.size;

  @override
  bool isDark(int x, int y) => _code.isDark(x, y);

  @override
  bool get disposed => _code.disposed;

  @override
  void dispose() => _code.dispose();
}

OtpRecordKind? _kind(OtpWardRecordType? type) => switch (type) {
  OtpWardRecordType.account => OtpRecordKind.account,
  OtpWardRecordType.group => OtpRecordKind.group,
  OtpWardRecordType.settings => OtpRecordKind.settings,
  null => null,
};

OtpWardEdits _edits(OtpEdit edit) {
  final edits = OtpWardEdits();
  if (edit.issuer case final v?) edits.issuer(v);
  if (edit.accountName case final v?) edits.accountName(v);
  if (edit.groupName case final v?) edits.groupName(v);
  if (edit.group case (final v,)) edits.group(v);
  if (edit.sortKey case final v?) edits.sortKey(v);
  if (edit.pinned case final v?) edits.pinned(v);
  if (edit.note case final v?) edits.note(v);
  if (edit.icon case final v?) edits.icon(v);
  if (edit.deletedAt case final v?) edits.deletedAt(v);
  if (edit.retentionDays case final v?) edits.retentionDays(v);
  return edits;
}

class _Glyphs implements RecoveryGlyphs {
  _Glyphs(this._glyphs);

  final OtpWardRecoveryGlyphs _glyphs;

  @override
  int operator [](int i) => _glyphs[i];

  @override
  bool get disposed => _glyphs.disposed;

  @override
  void dispose() => _glyphs.dispose();
}

class RealOtpWard implements OtpWardPort {
  var _prepared = false;

  @override
  void prepare() {
    if (_prepared) return;
    OtpWard.open();
    OtpWard.configure(securenoteOtpProfile);
    _prepared = true;
  }

  @override
  bool get rootLoaded => _prepared && OtpWard.status().rootLoaded;

  @override
  void lock() {
    if (_prepared) OtpWard.lock();
  }

  @override
  Uint8List rootPublicKey() => OtpWardKeys.rootSignPublicKey();

  @override
  Uint8List sign(OtpWardPurpose purpose, String otpId, String challenge) => OtpWardKeys.sign(purpose, otpId, challenge);

  @override
  OtpWardEnabled enable(String otpId) {
    prepare();
    return OtpWardKeys.enable(otpId);
  }

  @override
  OtpWardEnableSignatures signEnable(String challenge) => OtpWardKeys.signEnable(challenge);

  @override
  RecoveryGlyphs recoveryGlyphs() => _Glyphs(OtpWardKeys.recoveryGlyphs());

  @override
  bool recoveryGroupMatches(int group) => OtpWardKeys.recoveryGroupMatches(group);

  @override
  void forgetRecoveryKey() => OtpWardKeys.forgetRecoveryKey();

  @override
  void writeRecoveryKey(int fd, List<int> header) => OtpWardKeys.writeRecoveryKey(fd, header);

  @override
  int inputPush(int char) => OtpWardInput.push(char);

  @override
  int inputPop() => OtpWardInput.pop();

  @override
  int? inputChar(int index) {
    if (!_prepared) return null;
    try {
      return OtpWardInput.charAt(index);
    } on OtpWardException {
      return null;
    }
  }

  @override
  Uint8List signRecoverySlot(String otpId, Uint8List slot) => OtpWardKeys.signRecoverySlot(otpId, slot);

  @override
  bool verifyRecoverySlot(String otpId, Uint8List slot, Uint8List signature) =>
      OtpWardKeys.verifyRecoverySlot(otpId, slot, signature);

  @override
  void inputClear() {
    if (_prepared) OtpWardInput.clear();
  }

  @override
  OtpCipher cipher(String otpId) => WardCipher(otpId);

  @override
  OtpItemOrder order(String otpId, String id, int version, Uint8List envelope) {
    final order = OtpWardItems.order(otpId, id, version, envelope);
    return OtpItemOrder(
      kind: _kind(order.recordType),
      deleted: order.deleted,
      deletedAt: order.deletedAt,
      pinned: order.pinned,
      groupId: order.groupId,
      sortKey: order.sortKey,
      retentionDays: order.retentionDays,
      retentionModifiedAt: order.retentionModifiedAt,
    );
  }

  @override
  OtpItemDetails details(String otpId, String id, int version, Uint8List envelope) {
    final info = OtpWardItems.info(otpId, id, version, envelope);
    final kind = _kind(info.recordType);
    return OtpItemDetails(
      kind: kind,
      issuer: info.issuer,
      accountName: info.accountName,
      groupName: info.groupName,
      note: info.note,
      icon: info.icon,
      needsRebind: info.needsRebind,
      settings: kind == OtpRecordKind.account
          ? OtpWardSettings(
              algorithm: info.algorithm ?? OtpWardAlgorithm.sha1,
              digits: info.digits,
              period: info.period,
            )
          : null,
    );
  }

  @override
  String code(String otpId, String id, int version, Uint8List envelope, int unixTime) =>
      OtpWardItems.code(otpId, id, version, envelope, unixTime).text;

  @override
  Uint8List createAccount(
    String otpId,
    String id, {
    required OtpWardSettings settings,
    required OtpEdit edit,
    required int now,
  }) => OtpWardItems.createAccount(otpId, id, settings: settings, edits: _edits(edit), now: now);

  @override
  Uint8List createGroup(String otpId, String id, {required OtpEdit edit, required int now}) =>
      OtpWardItems.createGroup(otpId, id, edits: _edits(edit), now: now);

  @override
  Uint8List createSettings(String otpId, String id, {required OtpEdit edit, required int now}) =>
      OtpWardItems.createSettings(otpId, id, edits: _edits(edit), now: now);

  @override
  Uint8List copy(String otpId, String id, int version, Uint8List envelope, String newId) =>
      OtpWardItems.copy(otpId, id, version, envelope, newId);

  @override
  Uint8List update(
    String otpId,
    String id,
    int version,
    Uint8List envelope, {
    required OtpEdit edit,
    required int now,
  }) => OtpWardItems.update(otpId, id, version, envelope, edits: _edits(edit), now: now);

  @override
  Uint8List replaceSeedFromInput(
    String otpId,
    String id,
    int version,
    Uint8List envelope, {
    required OtpWardSettings settings,
    required int now,
  }) => OtpWardItems.update(
    otpId,
    id,
    version,
    envelope,
    params: OtpWardParamsChange.seedFromInput,
    settings: settings,
    now: now,
  );

  @override
  Uint8List replaceSeedFromScan(String otpId, String id, int version, Uint8List envelope, {required int now}) =>
      OtpWardScan.updateAccount(otpId, id, version, envelope, now: now);

  @override
  OtpWardScanKind get scanKind => _prepared ? OtpWardScan.kind : OtpWardScanKind.none;

  @override
  void scanClear() {
    if (_prepared) OtpWardScan.clear();
  }

  @override
  OtpWardScanKind scanImage(int fd) => OtpWardScan.image(fd);

  @override
  OtpScanned scanned() {
    final account = OtpWardScan.account();
    return OtpScanned(issuer: account.issuer, accountName: account.accountName, settings: account.settings);
  }

  @override
  Uint8List createFromScan(String otpId, String id, {required OtpEdit edit, required int now}) =>
      OtpWardScan.createAccount(otpId, id, edits: _edits(edit), now: now);

  @override
  void recoveryEnter() {
    prepare();
    OtpWardRecovery.enter();
  }

  @override
  Uint8List signRecovery(String otpId, String challenge) => OtpWardRecovery.sign(otpId, challenge);

  @override
  void recoveryOpen(String otpId, Uint8List slot, Uint8List rootPublicKey) =>
      OtpWardRecovery.open(otpId, slot, rootPublicKey);

  @override
  void transferStart(String instanceId, String transferId) {
    prepare();
    OtpWardTransfer.start(instanceId, transferId);
  }

  @override
  QrModules transferQr() => _Qr(OtpWardTransfer.qr());

  @override
  void transferReceive(String otpId, Uint8List content, Uint8List rootPublicKey) =>
      OtpWardTransfer.receive(otpId, content, rootPublicKey);

  @override
  OtpWardTransferIds transferScan() => OtpWardTransfer.scan();

  @override
  Uint8List transferSend(String otpId) => OtpWardTransfer.send(otpId);

  @override
  void importBegin(String otpId, {required int now, required int limit}) =>
      OtpWardImport.begin(otpId, now: now, limit: limit);

  @override
  void importKnown(String id, int version, Uint8List envelope) => OtpWardImport.known(id, version, envelope);

  /// 大文件、加密的文件（KDF 要几秒）在后台 isolate 里读，界面不卡。OTPWard 的状态是进程共用的（有全局锁），
  /// 哪个 isolate 调都一样。密码经 [TransferableTypedData] 移过去（不在消息里另复制一份），那边用完清零
  @override
  Future<OtpWardImportReport> importFile(int fd, {Uint8List? password}) =>
      _importFileOffMain(fd, password == null ? null : TransferableTypedData.fromList([password]));

  static Future<OtpWardImportReport> _importFileOffMain(int fd, TransferableTypedData? password) => Isolate.run(() {
    final bytes = password?.materialize().asUint8List();
    try {
      return OtpWardImport.file(fd, password: bytes);
    } finally {
      bytes?.fillRange(0, bytes.length, 0);
    }
  });

  @override
  OtpWardImportReport importScan() => OtpWardImport.scan();

  @override
  String? importFindScan() => OtpWardImport.findScan();

  @override
  String? importFindInput() => OtpWardImport.findInput();

  @override
  ({int items, int skipped}) importCounts() => OtpWardImport.counts();

  @override
  OtpWardImportedItem importItem(int index) => OtpWardImport.item(index);

  @override
  OtpWardSkipped importSkipped(int index) => OtpWardImport.skipped(index);

  @override
  void importEnd() {
    if (_prepared) OtpWardImport.end();
  }

  @override
  void exportBegin(
    OtpWardExportKind kind,
    int fd, {
    required String otpId,
    required int createdAt,
    Uint8List? recoverySlot,
  }) => OtpWardExport.begin(kind, fd, otpId: otpId, createdAt: createdAt, recoverySlot: recoverySlot);

  @override
  bool exportItem(String id, int version, Uint8List envelope) => OtpWardExport.item(id, version, envelope);

  @override
  int exportFinish() => OtpWardExport.finish();

  @override
  void exportAbort() {
    if (_prepared) OtpWardExport.abort();
  }

  @override
  QrModules itemQr(String otpId, String id, int version, Uint8List envelope) =>
      _Qr(OtpWardExport.itemQr(otpId, id, version, envelope));

  @override
  OtpWardEnabled rekeyBegin(String otpId, {required bool markRebind, required int now}) =>
      OtpWardRekey.begin(otpId, markRebind: markRebind, now: now);

  @override
  Uint8List rekeyItem(String id, int version, Uint8List envelope) => OtpWardRekey.item(id, version, envelope);

  @override
  OtpWardRekeySignatures rekeySign(String challenge) => OtpWardRekey.sign(challenge);

  @override
  void rekeyResetItems() => OtpWardRekey.resetItems();

  @override
  void rekeyCommit() => OtpWardRekey.commit();

  @override
  void rekeyAbort() {
    if (_prepared) OtpWardRekey.abort();
  }
}

/// 同步引擎的加解密，由 OTPWard 做。上了锁（根密钥被清零）时抛出 [StateError]，同步引擎据此停下
class WardCipher implements OtpCipher {
  WardCipher(this.otpId);

  @override
  final String otpId;

  static T _guard<T>(T Function() action) {
    try {
      return action();
    } on OtpWardException catch (error) {
      if (error.isLocked) throw StateError('the authenticator is locked');
      rethrow;
    }
  }

  @override
  OtpItemState? inspect(String id, int version, Uint8List envelope) => _guard(() {
    try {
      // 只取排序用的那几项，不解开名字
      final order = OtpWardItems.order(otpId, id, version, envelope);
      return OtpItemState(
        deleted: order.deleted,
        deletedAt: order.deletedAt,
        retentionDays: order.retentionDays,
        retentionModifiedAt: order.retentionModifiedAt,
      );
    } on OtpWardException catch (error) {
      if (error.isLocked) rethrow;
      if (error.isNewerRecord) return const OtpItemState.newer();
      return null;
    }
  });

  @override
  OtpMerged merge(
    String id, {
    required int localVersion,
    required Uint8List local,
    required int remoteVersion,
    required Uint8List remote,
  }) => _guard(() {
    try {
      final merged = OtpWardItems.merge(
        otpId,
        id,
        localVersion: localVersion,
        local: local,
        remoteVersion: remoteVersion,
        remote: remote,
      );
      return (envelope: merged.envelope, version: merged.version, keptAfterDelete: merged.keptAfterDelete);
    } on OtpWardException catch (error) {
      if (error.isLocked) rethrow;
      // 服务端的那一份同步前核对过打得开：打不开的是本机的，换恢复密钥之前用旧钥匙加密的
      if (error.isDecryptFailure) throw const OtpMergeException(OtpMergeException.staleKey);
      throw OtpMergeException(error.reason);
    }
  });

  @override
  Uint8List reseal(String id, int version, Uint8List envelope, int newVersion) =>
      _guard(() => OtpWardItems.reseal(otpId, id, version, envelope, newVersion));
}

/// 部件测试里换成假的
@Riverpod(keepAlive: true)
OtpWardPort otpWard(Ref ref) => RealOtpWard();
