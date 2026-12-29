// 验证码器的时钟提醒（M13 阶段 7 第 6 步，docs/20-otp-authenticator-plan.md 第 5.4 节，2026-12-14 定的）：
// - 和服务器对上了时、手机的时间又差了 10 秒以上：说明快了还是慢了多少，验证码已经按服务器时间算，请检查日期、时间和时区；
// - 没对上：没网时由「连不上实例」那一条说明（验证码先按手机的时间算），别的原因在这里说明。
// 时间都是 Unix 时间，和时区无关（otp_time.dart）。
import 'package:cupertino_ui/cupertino_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';

import '../../core/ui/ui_kit.dart';
import '../../domain/otp/otp_session.dart';
import '../../domain/otp/otp_time.dart';
import '../../l10n/app_localizations.dart';

/// 偏差有多大：不到 2 分钟按秒，不到 2 小时按分钟，不到 2 天按小时，再往上按天
String otpSkewAmount(AppLocalizations l10n, int offsetMs) {
  final seconds = (offsetMs.abs() / 1000).round();
  if (seconds < 120) return l10n.otpSkewSeconds(seconds);
  if (seconds < 7200) return l10n.otpSkewMinutes(seconds ~/ 60);
  if (seconds < 172800) return l10n.otpSkewHours(seconds ~/ 3600);
  return l10n.otpSkewDays(seconds ~/ 86400);
}

class OtpClockBanner extends ConsumerWidget {
  const OtpClockBanner({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l10n = AppLocalizations.of(context);
    final skew = ref.watch(otpClockSkewProvider);
    final String text;
    if (skew != null) {
      // 偏差是服务端减手机：负的是手机快了
      final amount = otpSkewAmount(l10n, skew);
      text = skew < 0 ? l10n.otpSkewFast(amount) : l10n.otpSkewSlow(amount);
    } else {
      final phone = ref.watch(otpClockOffsetProvider.select((t) => t.source == OtpTimeSource.phone));
      final offline = ref.watch(otpSessionProvider.select((s) => s.problem == OtpProblem.offline));
      if (!phone || offline) return const SizedBox.shrink();
      text = l10n.otpTimePhone;
    }
    return NoticeBar(text, key: const Key('otp-clock-skew'), icon: LucideIcons.clock);
  }
}
