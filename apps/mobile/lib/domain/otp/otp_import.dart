// 导入（M13 阶段 8，docs/20-otp-authenticator-plan.md 第 6 节，OTPWard 的 docs/import.md）：
// 文件由 Kotlin 用系统的文件选择器打开、文件描述符直接交给 OTPWard 读，扫到的 Google Authenticator 导出码由 Kotlin 交过去；
// Dart 只收到「导入了几条、跳过了几条、为什么」和新条目的密文。
//
// 一次导入：先把本机全部条目登记给 OTPWard（种子重复的跳过、分组按名字并入已有的），再读一个文件或者连续扫几张导出码，
// 给主人看摘要，确认后写进本地库、推送。别家加密备份的密码只能用系统输入法输入（关掉个性化学习），这是唯一经过 Dart 的
// 秘密，转成字节交给 OTPWard 后清零（docs/05-threat-model.md 第 8.5 节）；自己的加密备份用恢复密钥，App 自带的键盘输入。
import 'dart:async';
import 'dart:convert';
import 'dart:typed_data';

import 'package:riverpod_annotation/riverpod_annotation.dart';
import 'package:sn_store/sn_store.dart';

import '../../core/platform/otp_platform.dart';
import '../instances/instance_api.dart';
import '../sync/sync_controller.dart';
import 'otp_session.dart';
import 'otp_time.dart';
import 'otp_ward.dart';

part 'otp_import.g.dart';

/// 服务端没说时的条目上限（和服务端的默认值一样）
const otpDefaultMaxItems = 500;

enum OtpImportStep {
  /// 还没读到东西
  idle,

  /// 文件是加密的，要它的密码（系统输入法）
  password,

  /// 是自己的加密备份，要它的恢复密钥（App 自带的键盘）
  recoveryKey,

  /// 读到了，给主人看摘要
  review,

  /// 正在写进本地库
  saving,

  /// 导入好了
  done,
}

/// 读不了的原因
enum OtpImportError {
  /// 不是能导入的格式
  format,

  /// 文件坏了
  damaged,

  /// 文件太大
  tooLarge,

  /// 读文件失败
  io,

  /// 密码不对（或者文件被改过）
  wrongPassword,

  /// 恢复密钥不对（或者文件被改过）
  wrongRecoveryKey,

  /// 不是恢复密钥（格式、校验和不对）
  badRecoveryKey,

  /// 扫到的不是 Google Authenticator 的导出码
  scan,

  /// 别的错误
  failed,
}

class OtpImportState {
  const OtpImportState({
    this.step = OtpImportStep.idle,
    this.format,
    this.accounts = 0,
    this.groups = 0,
    this.shortened = 0,
    this.skipped = const [],
    this.skippedTotal = 0,
    this.batchSize,
    this.batchesSeen = const {},
    this.error,
    this.imported = 0,
  });

  final OtpImportStep step;

  /// 最近一次读到的格式
  final OtpWardImportFormat? format;

  /// 到目前为止要导入的账号、分组，名字被截短的账号
  final int accounts;
  final int groups;
  final int shortened;

  /// 跳过的（带名字和原因）：OTPWard 留着名字的那些，界面上最多列 [OtpImport.skippedListed] 个
  final List<OtpWardSkipped> skipped;

  /// 一共跳过了几个（每次读到的报告相加；比 [skipped] 多时多出来的没有名字）
  final int skippedTotal;

  /// Google Authenticator 的导出码一共几张、扫到了哪几张（从 0 数）
  final int? batchSize;
  final Set<int> batchesSeen;

  /// 上一步的问题；为 null 时没有
  final OtpImportError? error;

  /// 写进本地库的条数（done 时）
  final int imported;

  /// 还有导出码没扫
  bool get batchesMissing => batchSize != null && batchesSeen.length < batchSize!;

  OtpImportState copyWith({
    OtpImportStep? step,
    OtpWardImportFormat? format,
    int? accounts,
    int? groups,
    int? shortened,
    List<OtpWardSkipped>? skipped,
    int? skippedTotal,
    int? batchSize,
    Set<int>? batchesSeen,
    OtpImportError? error,
    bool clearError = false,
    int? imported,
  }) => OtpImportState(
    step: step ?? this.step,
    format: format ?? this.format,
    accounts: accounts ?? this.accounts,
    groups: groups ?? this.groups,
    shortened: shortened ?? this.shortened,
    skipped: skipped ?? this.skipped,
    skippedTotal: skippedTotal ?? this.skippedTotal,
    batchSize: batchSize ?? this.batchSize,
    batchesSeen: batchesSeen ?? this.batchesSeen,
    error: clearError ? null : error ?? this.error,
    imported: imported ?? this.imported,
  );
}

/// 一次导入。离开导入页（销毁）时 OTPWard 那边丢掉还没写进本地库的
@riverpod
class OtpImport extends _$OtpImport {
  bool _begun = false;
  int? _batchId;

  // 销毁时还要用
  late OtpWardPort _ward;
  late OtpPlatform _platform;

  @override
  OtpImportState build() {
    _ward = ref.read(otpWardProvider);
    _platform = ref.read(otpPlatformProvider);
    ref.onDispose(() {
      try {
        _ward.importEnd();
      } catch (_) {}
      // 原生那边记着的「最近选的文件」不再留着
      unawaited(_platform.forgetDocuments().catchError((Object _) {}));
    });
    return const OtpImportState();
  }

  String get _otpId {
    final session = ref.read(otpSessionProvider);
    final otpId = session.otpId;
    if (session.phase != OtpPhase.unlocked || otpId == null) throw const OtpWardException('import_begin', 6);
    return otpId;
  }

  /// 开始：把本机的全部条目交给 OTPWard 登记（最近删除的它会略过，不算重复，和单个添加一样）。条目上限按实例的设置（问不到时按默认），减去已有的
  Future<void> _begin() async {
    if (_begun) return;
    final otpId = _otpId;
    final db = await ref.read(currentStoreProvider.future);
    if (db == null) throw const OtpWardException('import_begin', 6);
    final rows = await db.otpItemList();
    var max = otpDefaultMaxItems;
    try {
      final settings = await ref.read(instanceApiProvider)((api) => api.instance.getInstanceSettings());
      max = settings.limits.maxOtpItems ?? max;
    } catch (_) {
      // 连不上：按默认，推送时服务端照样会拦
    }
    final now = otpStampNow(ref.read(otpClockOffsetProvider).offset);
    _ward.importBegin(otpId, now: now, limit: (max - rows.length).clamp(0, max));
    for (final row in rows) {
      _ward.importKnown(row.id, row.version, row.envelope);
    }
    _begun = true;
  }

  /// 选一个文件读。取消了文件选择器时什么都不变
  Future<void> pickFile() async {
    await _begin();
    final fd = await ref.read(otpSessionProvider.notifier).whileAway(_platform.openDocument);
    if (fd == null) return;
    await _read(fd);
  }

  /// 加密的文件：输了密码再读一次（系统输入法，字节用完清零；String 本身清不掉）
  Future<void> submitPassword(String password) async {
    // utf8.encode 返回的就是 Uint8List：直接用这一份，不另外复制
    final bytes = utf8.encode(password);
    try {
      final fd = await _platform.reopenDocument();
      if (fd == null) {
        state = state.copyWith(step: OtpImportStep.idle, error: OtpImportError.io);
        return;
      }
      await _read(fd, password: bytes);
    } finally {
      bytes.fillRange(0, bytes.length, 0);
    }
  }

  /// 自己的加密备份：恢复密钥已经由 App 自带的键盘输进 OTPWard，再读一次
  Future<void> submitRecoveryKey() async {
    final fd = await _platform.reopenDocument();
    if (fd == null) {
      state = state.copyWith(step: OtpImportStep.idle, error: OtpImportError.io);
      return;
    }
    await _read(fd);
  }

  /// 不输密码、恢复密钥了：回到开头（这个文件不导入）
  void skipFile() {
    _ward.inputClear();
    state = state.copyWith(step: state.accounts + state.groups > 0 ? OtpImportStep.review : OtpImportStep.idle);
  }

  /// 读一个文件（在后台 isolate 里，加密的要等 KDF）
  Future<void> _read(int fd, {Uint8List? password}) async {
    final previous = state.step;
    try {
      final report = await _ward.importFile(fd, password: password);
      if (!ref.mounted) return;
      _ward.inputClear();
      _took(report);
    } on OtpWardException catch (error) {
      if (!ref.mounted) return;
      if (error.isLocked) rethrow;
      if (error.isPasswordRequired) {
        state = state.copyWith(step: OtpImportStep.password, clearError: true);
      } else if (error.isRecoveryKeyRequired) {
        state = state.copyWith(step: OtpImportStep.recoveryKey, clearError: true);
      } else if (error.isWrongPassword) {
        state = state.copyWith(
          step: previous,
          error: previous == OtpImportStep.recoveryKey ? OtpImportError.wrongRecoveryKey : OtpImportError.wrongPassword,
        );
      } else if (error.isBadRecoveryKey || error.isOtherSchemeRecoveryKey) {
        state = state.copyWith(step: OtpImportStep.recoveryKey, error: OtpImportError.badRecoveryKey);
      } else {
        final problem = error.isImportFormat
            ? OtpImportError.format
            : error.isMalformed
            ? OtpImportError.damaged
            : error.isTooLarge
            ? OtpImportError.tooLarge
            : error.isIo
            ? OtpImportError.io
            : OtpImportError.failed;
        state = state.copyWith(
          step: state.accounts + state.groups > 0 ? OtpImportStep.review : OtpImportStep.idle,
          error: problem,
        );
      }
    }
  }

  /// 扫码页扫到了 Google Authenticator 的导出码（OTPWard 里留着）：读进来。几张的导出要每张都扫
  Future<void> scanned() async {
    await _begin();
    try {
      _took(_ward.importScan());
    } on OtpWardException catch (error) {
      if (error.isLocked) rethrow;
      _ward.scanClear();
      state = state.copyWith(error: OtpImportError.scan);
    }
  }

  /// 界面上最多列出这么多个跳过的名字（OTPWard 留着前 10000 个）
  static const skippedListed = 500;

  void _took(OtpWardImportReport report) {
    final counts = _ward.importCounts();
    final skipped = [for (var i = 0; i < counts.skipped && i < skippedListed; i++) _ward.importSkipped(i)];
    var batchSize = state.batchSize;
    var seen = state.batchesSeen;
    if (report.batch case final batch?) {
      // 换了一次导出：从头数
      if (_batchId != batch.id) {
        _batchId = batch.id;
        seen = {};
      }
      batchSize = batch.size;
      seen = {...seen, batch.index};
    }
    state = OtpImportState(
      step: OtpImportStep.review,
      format: report.format,
      accounts: state.accounts + report.accounts,
      groups: state.groups + report.groups,
      shortened: state.shortened + report.shortened,
      skipped: skipped,
      skippedTotal: state.skippedTotal + report.skipped,
      batchSize: batchSize,
      batchesSeen: seen,
    );
  }

  /// 主人确认了：新条目写进本地库（都是版本 1、新的 id），推送。返回写了几条
  Future<int> commit() async {
    final db = await ref.read(currentStoreProvider.future);
    if (db == null) throw const OtpWardException('import_item', 6);
    state = state.copyWith(step: OtpImportStep.saving);
    final count = _ward.importCounts().items;
    final items = [for (var i = 0; i < count; i++) _ward.importItem(i)];
    await db.transaction(() async {
      for (final item in items) {
        await db.writeOtpItem(item.id, 1, item.envelope);
      }
    });
    _ward.importEnd();
    _begun = false;
    ref.read(syncControllerProvider.notifier).localChanged();
    state = state.copyWith(step: OtpImportStep.done, imported: items.length);
    return items.length;
  }
}
