// 测试用的验证码器加解密：不加密，信封是一段 JSON，带着验证码器 id、条目 id 和版本号（对应附加认证数据），字段各带修改时间。
// 合并、算不算删除的规则照 docs/06-crypto-spec.md 第 9.6 节，和 OTPWard 的一样；真正的加解密在 OTPWard 自己的测试里。
import 'dart:convert';
import 'dart:typed_data';

import 'package:sn_store/sn_store.dart';

class FakeOtpCipher implements OtpCipher {
  FakeOtpCipher(this.otpId);

  @override
  final String otpId;

  /// 上了锁：之后的调用都抛出 StateError（和 App 里 OTPWard 的根密钥被清零一样）
  bool locked = false;

  /// 合并的次数
  int merges = 0;

  void _check() {
    if (locked) throw StateError('locked');
  }

  /// 一份条目：[fields] 是 字段 → (修改时间, 值)；删除时间也是一个字段（deleted_at，值是毫秒数的文本）。
  /// 设置记录用 retention_days 这个字段（值是天数的文本）
  Uint8List seal(String id, int version, Map<String, (int, String)> fields, {bool newer = false, String? otp}) =>
      Uint8List.fromList(
        utf8.encode(
          jsonEncode({
            'otp': otp ?? otpId,
            'id': id,
            'v': version,
            if (newer) 'newer': true,
            'fields': {
              for (final e in fields.entries) e.key: [e.value.$1, e.value.$2],
            },
          }),
        ),
      );

  /// 解开；不是这个验证码器的、id 或版本对不上时为 null
  ({Map<String, (int, String)> fields, bool newer})? open(String id, int version, Uint8List envelope) {
    final Map<String, Object?> json;
    try {
      json = jsonDecode(utf8.decode(envelope)) as Map<String, Object?>;
    } on FormatException {
      return null;
    }
    if (json['otp'] != otpId || json['id'] != id || json['v'] != version) return null;
    final fields = {
      for (final e in (json['fields'] as Map<String, Object?>).entries)
        e.key: ((e.value as List)[0] as int, (e.value as List)[1] as String),
    };
    return (fields: fields, newer: json['newer'] == true);
  }

  static bool _deleted(Map<String, (int, String)> fields) {
    final deleted = fields['deleted_at'];
    if (deleted == null || deleted.$2 == '0') return false;
    return !fields.entries.any((e) => e.key != 'deleted_at' && e.value.$1 > deleted.$1);
  }

  @override
  OtpItemState? inspect(String id, int version, Uint8List envelope) {
    _check();
    final opened = open(id, version, envelope);
    if (opened == null) return null;
    if (opened.newer) return const OtpItemState.newer();
    final retention = opened.fields['retention_days'];
    return OtpItemState(
      deleted: _deleted(opened.fields),
      deletedAt: int.parse(opened.fields['deleted_at']?.$2 ?? '0'),
      retentionDays: retention == null ? 0 : int.parse(retention.$2),
      retentionModifiedAt: retention?.$1 ?? 0,
    );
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
    final a = open(id, localVersion, local);
    final b = open(id, remoteVersion, remote);
    // 本机的那一份是别的钥匙（换恢复密钥之前）加密的
    if (a == null && b != null) throw const OtpMergeException(OtpMergeException.staleKey);
    if (a == null || b == null) throw StateError('decrypt');
    if (a.newer || b.newer) throw const OtpMergeException('format');
    merges++;
    final merged = <String, (int, String)>{...a.fields};
    for (final e in b.fields.entries) {
      final mine = merged[e.key];
      if (mine == null || e.value.$1 > mine.$1 || (e.value.$1 == mine.$1 && e.value.$2.compareTo(mine.$2) > 0)) {
        merged[e.key] = e.value;
      }
    }
    final kept =
        (_deleted(a.fields) || _deleted(b.fields)) && (merged['deleted_at']?.$2 ?? '0') != '0' && !_deleted(merged);
    return (envelope: seal(id, remoteVersion + 1, merged), version: remoteVersion + 1, keptAfterDelete: kept);
  }

  @override
  Uint8List reseal(String id, int version, Uint8List envelope, int newVersion) {
    _check();
    final opened = open(id, version, envelope);
    if (opened == null) throw StateError('decrypt');
    return seal(id, newVersion, opened.fields, newer: opened.newer);
  }

  /// 本地改一个字段：从 [version] 的那一份写成 version + 1（和 OTPWard 的 update_item 一样）
  Uint8List edit(String id, int version, Uint8List envelope, String field, String value, int now) {
    final opened = open(id, version, envelope)!;
    final previous = opened.fields[field]?.$1 ?? 0;
    return seal(id, version + 1, {...opened.fields, field: (now > previous ? now : previous + 1, value)});
  }

  /// 字段的值
  String? field(String id, int version, Uint8List envelope, String name) =>
      open(id, version, envelope)?.fields[name]?.$2;
}

String b64url(Uint8List bytes) => base64Url.encode(bytes).replaceAll('=', '');

Uint8List unb64url(String text) => base64Url.decode(base64Url.normalize(text));
