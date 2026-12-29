// 「最近删除」的保留天数（M13 阶段 7 第 5 步，docs/06-crypto-spec.md 第 9.5、9.6 节）：
// 生效的是设置记录里写得最晚的那个，没有时是 90 天；满了的才算到期；还剩几天不足一天算一天。
import 'dart:typed_data';

import 'package:flutter_test/flutter_test.dart';
import 'package:securenote/domain/otp/otp_items.dart';
import 'package:securenote/domain/otp/otp_ward.dart';

const _day = Duration.millisecondsPerDay;

OtpEntry _entry(String id, OtpItemOrder order) => OtpEntry(id: id, version: 1, envelope: Uint8List(0), order: order);

OtpEntry _settings(String id, int days, int at) =>
    _entry(id, OtpItemOrder(kind: OtpRecordKind.settings, retentionDays: days, retentionModifiedAt: at));

OtpEntry _deleted(String id, int deletedAt) =>
    _entry(id, OtpItemOrder(kind: OtpRecordKind.account, deleted: true, deletedAt: deletedAt));

void main() {
  const now = 1_800_000_000_000;

  test('没有设置记录时保留 90 天；有几条时以写得最晚的为准，不管天数大小', () {
    expect(const OtpListing().retentionDays, 90);
    expect(OtpListing(settings: [_settings('a', 0, 0)]).retentionDays, 90);
    expect(OtpListing(settings: [_settings('a', 3650, 100), _settings('b', 30, 200)]).retentionDays, 30);
    expect(OtpListing(settings: [_settings('a', 3650, 300), _settings('b', 30, 200)]).retentionDays, 3650);
  });

  test('到期：删除满保留天数的才算；调短时能先算出会立刻删掉几条', () {
    final listing = OtpListing(
      settings: [_settings('s', 365, 1)],
      deleted: [_deleted('new', now - 10 * _day), _deleted('mid', now - 100 * _day), _deleted('old', now - 365 * _day)],
    );
    expect([for (final e in listing.expired(now)) e.id], ['old']);
    // 调成 90 天的话，满 90 天的两条会立刻彻底删除
    expect([for (final e in listing.expired(now, days: 90)) e.id], ['mid', 'old']);
    expect(listing.expired(now, days: 3650), isEmpty);
  });

  test('还剩几天：不足一天算一天，到期了是 0', () {
    final listing = OtpListing(settings: [_settings('s', 30, 1)]);
    expect(listing.daysLeft(_deleted('a', now), now), 30);
    expect(listing.daysLeft(_deleted('a', now - 29 * _day - 1), now), 1);
    expect(listing.daysLeft(_deleted('a', now - 30 * _day), now), 0);
  });
}
