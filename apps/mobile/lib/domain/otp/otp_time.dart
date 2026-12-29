// 验证码器的时间（M13 阶段 7 第 6 步，docs/20-otp-authenticator-plan.md 第 5.4 节，2026-12-14 定的）：
// - 解锁时向服务端要挑战（GET /otp/challenge）就顺带对时，之后每次同步验证码器再对一次；偏差记在内存里。
// - 对好了：验证码一律按服务器时间算。对时之前（刚打开、刚解锁，通常不到一秒）不算码，界面上写「对时中」。
// - 没对上（没网、服务端出错、5 秒没有回音）：按手机的时间算，界面上说明没有网络、或者没能对时。
//   之后同步对上了就改回按服务器时间算。
// - 偏差超过 10 秒时提醒手机的时间不准，请检查日期、时间和时区。
// - 改动的修改时间按服务器时间校正（docs/06-crypto-spec.md 第 9.5 节），但偏差超过 1 天时不用它，按手机的时间（照样
//   提醒）：服务端可能是恶意的，不能让它把时间拨得很远（安全审查 A-6）。删除时间取手机时间和校正后的时间里较晚的
//   那个，后悔期只会变长；到期彻底删除取较早的那个：手机时钟快了、服务端把时间报快了，都不会提前彻底删除。
// 时间都是 Unix 毫秒，和时区无关。
import 'dart:async';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:riverpod_annotation/riverpod_annotation.dart';

part 'otp_time.g.dart';

/// 偏差超过这么多就提醒
const otpSkewWarning = Duration(seconds: 10);

/// 解锁之后等对时最多等这么久，过了就先按手机的时间算
const otpTimeWait = Duration(seconds: 5);

/// 和服务器对时的情况
enum OtpTimeSource {
  /// 正在对时：不算码
  pending,

  /// 对上了：按服务器时间算
  server,

  /// 没对上：按手机的时间算
  phone,
}

/// 对时的结果：从哪里取时间，和服务端的时间减去手机的时间（毫秒，对上了才有）
typedef OtpTime = ({OtpTimeSource source, int? offset});

/// 和服务器对时（解锁、同步时由 OtpSession、同步控制器告诉它）。每次解锁（换了验证码器也是）由 OtpSession 重新开始
@Riverpod(keepAlive: true)
class OtpClockOffset extends _$OtpClockOffset {
  Timer? _wait;

  @override
  OtpTime build() {
    ref.onDispose(() => _wait?.cancel());
    return _start();
  }

  OtpTime _start() {
    _wait?.cancel();
    _wait = Timer(otpTimeWait, unavailable);
    return (source: OtpTimeSource.pending, offset: null);
  }

  /// 刚解锁：重新对时，对上之前不算码
  void restart() => state = _start();

  /// 对上了：[offset] 是服务端减手机（毫秒）
  void measured(int offset) {
    _wait?.cancel();
    state = (source: OtpTimeSource.server, offset: offset);
  }

  /// 这一次没对上（没网、服务端没给时间、出错）。之前对上过就接着用那个偏差，否则按手机的时间算
  void unavailable() {
    _wait?.cancel();
    if (state.source == OtpTimeSource.pending) state = (source: OtpTimeSource.phone, offset: null);
  }
}

/// 偏差大到要提醒（超过 [otpSkewWarning]）时是偏差的毫秒数，否则为 null
@riverpod
int? otpClockSkew(Ref ref) {
  final offset = ref.watch(otpClockOffsetProvider.select((t) => t.offset));
  if (offset == null || offset.abs() <= otpSkewWarning.inMilliseconds) return null;
  return offset;
}

/// 请求前后的中点估算偏差：服务端的时间减去中点（误差不超过往返时间的一半）
int otpOffsetFrom({required int serverTime, required int sentAt, required int receivedAt}) =>
    serverTime - (sentAt + receivedAt) ~/ 2;

/// 按服务器时间校正过的现在（毫秒）：算验证码用它。偏差 [offset] 未知时就是手机的时间
int otpServerNow(int? offset) => DateTime.now().millisecondsSinceEpoch + (offset ?? 0);

/// 偏差超过这么多就不拿来打时间（修改时间、删除时间），按手机的时间
const otpStampSkewLimit = Duration(days: 1);

/// 写进条目的修改时间（毫秒）：按服务器时间校正，偏差超过 [otpStampSkewLimit] 时按手机的时间
int otpStampNow(int? offset) {
  final now = DateTime.now().millisecondsSinceEpoch;
  if (offset == null || offset.abs() > otpStampSkewLimit.inMilliseconds) return now;
  return now + offset;
}

/// 删除时间（毫秒）：手机时间和 [otpStampNow] 里较晚的那个，服务端报慢了也不会让「最近删除」提前到期
int otpDeleteStamp(int? offset) {
  final now = DateTime.now().millisecondsSinceEpoch;
  final stamp = otpStampNow(offset);
  return stamp > now ? stamp : now;
}

/// 判断到期用的现在（毫秒）：手机时间和服务器时间里较早的那个，两边都认为满了天数才彻底删除
int otpExpiryNow(int? offset) {
  final now = DateTime.now().millisecondsSinceEpoch;
  return offset == null || offset >= 0 ? now : now + offset;
}
