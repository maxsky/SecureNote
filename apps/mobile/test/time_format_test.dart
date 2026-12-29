// 界面上的时间（core/ui/time_format.dart）：默认按手机的时区，偏好选了 UTC 时按协调世界时，完整的时间后面带「UTC」，
// 列表里的「今天」也按同样的时区算（和 Web 的 apps/web/app/utils/helper/time.ts 一样）。
import 'package:flutter_test/flutter_test.dart';
import 'package:securenote/core/ui/time_format.dart';

int utcMs(int year, int month, int day, [int hour = 0, int minute = 0]) =>
    DateTime.utc(year, month, day, hour, minute).millisecondsSinceEpoch;

void main() {
  const utc = TimeFormat(utc: true);
  const local = TimeFormat();

  test('UTC：完整的时间后面带「UTC」，按协调世界时', () {
    expect(utc.full(utcMs(2026, 12, 14, 3, 5)), '2026-12-14 03:05 UTC');
  });

  test('本地时间：按手机的时区，不带后缀', () {
    final at = utcMs(2026, 12, 14, 3, 5);
    final date = DateTime.fromMillisecondsSinceEpoch(at);
    String two(int v) => v.toString().padLeft(2, '0');
    expect(local.full(at), '${date.year}-${two(date.month)}-${two(date.day)} ${two(date.hour)}:${two(date.minute)}');
  });

  test('列表：今天「时:分」、今年「月-日」、更早「年-月-日」，「今天」按同一个时区算', () {
    final now = utcMs(2026, 12, 14, 23, 50);
    expect(utc.list(utcMs(2026, 12, 14, 23, 30), now: now), '23:30');
    expect(utc.list(utcMs(2026, 12, 13, 23, 30), now: now), '12-13');
    expect(utc.list(utcMs(2025, 12, 14, 8), now: now), '2025-12-14');
    // 跨年的那一刻：按 UTC 是去年
    expect(utc.list(utcMs(2025, 12, 31, 23, 59), now: utcMs(2026, 1, 1, 0, 1)), '2025-12-31');
  });

  test('相等：一样的模式是同一个格式（provider 不会因为偏好里别的项变了就让页面重画）', () {
    expect(const TimeFormat(utc: true), utc);
    expect(local == utc, isFalse);
  });
}
