// 导出（M13 阶段 8，docs/20-otp-authenticator-plan.md 第 6 节）：都由 OTPWard 直接写进主人选好位置的文件，内容不经过 Dart。
// - 加密备份：恢复密钥槽加全部条目原样的密文（「最近删除」里的不写），用恢复密钥解开（docs/06-crypto-spec.md 第 9.10 节）；
// - 明文链接列表：每个账号一行 `otpauth://`，界面上先二次确认；
// - 一个账号的二维码：只给黑白方块（QrModules），界面照着画，同样先二次确认。
import 'dart:async';

import 'package:clock/clock.dart';
import 'package:riverpod_annotation/riverpod_annotation.dart';
import 'package:sn_store/sn_store.dart';

import '../../core/platform/otp_platform.dart';
import '../sync/sync_controller.dart';
import 'otp_items.dart';
import 'otp_session.dart';
import 'otp_ward.dart';

part 'otp_export.g.dart';

@Riverpod(keepAlive: true)
OtpExporter otpExporter(Ref ref) => OtpExporter(ref);

class OtpExporter {
  OtpExporter(this._ref);

  final Ref _ref;

  OtpWardPort get _ward => _ref.read(otpWardProvider);
  OtpPlatform get _platform => _ref.read(otpPlatformProvider);

  String get _otpId {
    final session = _ref.read(otpSessionProvider);
    final otpId = session.otpId;
    if (session.phase != OtpPhase.unlocked || otpId == null) throw const OtpWardException('export_begin', 6);
    return otpId;
  }

  /// 建议的文件名：`securenote-authenticator-backup-20261215.json`、`securenote-authenticator-links-20261215.txt`
  static String fileName(OtpWardExportKind kind, DateTime now) {
    String two(int value) => value.toString().padLeft(2, '0');
    final date = '${now.year}${two(now.month)}${two(now.day)}';
    return switch (kind) {
      OtpWardExportKind.backup => 'securenote-authenticator-backup-$date.json',
      OtpWardExportKind.uriList => 'securenote-authenticator-links-$date.txt',
    };
  }

  /// 让主人选位置，写 [kind]。返回写了几个账号（分组不算）；取消了选位置时为 null。
  /// 中途失败时删掉写了一半的文件，再抛出
  Future<int?> export(OtpWardExportKind kind) async {
    final otpId = _otpId;
    final db = await _ref.read(currentStoreProvider.future);
    if (db == null) throw const OtpWardException('export_begin', 6);
    // 加密备份要恢复密钥槽：先拿到（可能要问服务端），免得选好了位置才失败
    final slot = kind == OtpWardExportKind.backup
        ? await _ref.read(otpSessionProvider.notifier).backupRecoverySlot()
        : null;
    final now = clock.now();
    final fd = await _ref
        .read(otpSessionProvider.notifier)
        .whileAway(
          () => _platform.createDocument(
            fileName(kind, now),
            mime: kind == OtpWardExportKind.backup ? 'application/json' : 'text/plain',
          ),
        );
    if (fd == null) return null;
    try {
      _ward.exportBegin(kind, fd, otpId: otpId, createdAt: now.millisecondsSinceEpoch, recoverySlot: slot);
      final rows = await db.otpItemList();
      final listing = _ref.read(otpListingProvider);
      var accounts = 0;
      for (final row in rows) {
        // 服务端已经彻底删除、本机留着等主人处理的不写
        if (row.serverDeleted) continue;
        if (_ward.exportItem(row.id, row.version, row.envelope) && listing.byId[row.id]?.isAccount == true) {
          accounts++;
        }
      }
      _ward.exportFinish();
      // 写好了：之后出错时不会误删这个文件
      await _platform.forgetDocuments().catchError((Object _) {});
      return accounts;
    } catch (_) {
      try {
        _ward.exportAbort();
      } catch (_) {}
      await _platform.deleteCreatedDocument().catchError((Object _) {});
      rethrow;
    }
  }

  /// 一个账号的二维码（画完 dispose）
  QrModules accountQr(String id) {
    final otpId = _otpId;
    final entry = _ref.read(otpListingProvider).byId[id];
    if (entry == null || !entry.isAccount) throw const OtpWardException('item_qr', 30);
    return _ward.itemQr(otpId, id, entry.version, entry.envelope);
  }
}
