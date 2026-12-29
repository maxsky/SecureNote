// 界面上的时间（和 Web 的 apps/web/app/utils/helper/time.ts 一样）。接口和本地库里的时间是 Unix 毫秒（和时区无关），
// 换成「年-月-日 时:分」只在显示时进行：默认按这台手机的时区；偏好 time_display 选了 utc 时按协调世界时，
// 完整的时间后面带「UTC」（2026-12-14 定的，所有设备共用）。页面用 timeFormatProvider 拿到当前的格式，切换后跟着重画。
String _pad(int value) => value.toString().padLeft(2, '0');

class TimeFormat {
  const TimeFormat({this.utc = false});

  /// 按协调世界时显示
  final bool utc;

  DateTime _at(int timestamp) => DateTime.fromMillisecondsSinceEpoch(timestamp, isUtc: utc);

  /// 列表里的简短说法：今天的显示「时:分」，今年的显示「月-日」，更早的显示「年-月-日」。「今天」也按同样的时区算。
  /// [now] 只为测试时固定「今天」
  String list(int timestamp, {int? now}) {
    final date = _at(timestamp);
    final today = _at(now ?? DateTime.now().millisecondsSinceEpoch);
    final sameYear = date.year == today.year;
    if (sameYear && date.month == today.month && date.day == today.day) {
      return '${_pad(date.hour)}:${_pad(date.minute)}';
    }
    final monthDay = '${_pad(date.month)}-${_pad(date.day)}';
    return sameYear ? monthDay : '${date.year}-$monthDay';
  }

  /// 完整的时间：「年-月-日 时:分」，按 UTC 显示时后面带「UTC」
  String full(int timestamp) {
    final date = _at(timestamp);
    final suffix = utc ? ' UTC' : '';
    return '${date.year}-${_pad(date.month)}-${_pad(date.day)} ${_pad(date.hour)}:${_pad(date.minute)}$suffix';
  }

  @override
  bool operator ==(Object other) => other is TimeFormat && other.utc == utc;

  @override
  int get hashCode => utc.hashCode;
}
