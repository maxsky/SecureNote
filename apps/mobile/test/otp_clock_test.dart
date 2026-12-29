// 验证码器的时间（M13 阶段 7 第 6 步，docs/20-otp-authenticator-plan.md 第 5.4 节，2026-12-14 定的）：
// 启用、解锁时向服务端要挑战就顺带对时，对上了验证码一律按服务器时间算；对时之前不算码；没对上按手机的时间算并说明；
// 偏差超过 10 秒提醒检查日期、时间和时区；改动的修改时间按服务器时间校正；到期取手机和服务器时间里较早的那个。
// OTPWard 和平台是假的（test/support/fake_otp.dart）：验证码由种子和周期序号算出来。
import 'package:cupertino_ui/cupertino_ui.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:securenote/domain/otp/otp_items.dart';
import 'package:securenote/domain/otp/otp_time.dart';
import 'package:securenote/domain/otp/otp_ward.dart';
import 'package:securenote/domain/sync/sync_controller.dart' show currentStoreProvider;
import 'package:securenote/features/otp/otp_list.dart' show spacedCode;
import 'package:sn_store/sn_store.dart' show OtpStore;

import 'support/app_harness.dart';
import 'support/fake_otp.dart';
import 'support/otp_helpers.dart';

const _day = Duration.millisecondsPerDay;
const _seed = 'JBSWY3DPEHPK3PXP';

void main() {
  FakeOtpWard wardOf(Harness h) => h.container.read(otpWardProvider) as FakeOtpWard;
  OtpEditor editorOf(Harness h) => h.container.read(otpEditorProvider);
  OtpListing listingOf(Harness h) => h.container.read(otpListingProvider);
  OtpTime timeOf(Harness h) => h.container.read(otpClockOffsetProvider);

  Future<String> addAccount(Harness h, String issuer) async {
    final ward = wardOf(h);
    for (final unit in _seed.codeUnits) {
      ward.inputPush(unit);
    }
    return editorOf(h).addFromInput(issuer: issuer, accountName: 'alice', settings: const OtpWardSettings());
  }

  /// [shiftMs] 之后那一刻应当显示的验证码（周期交界时前后两个都算对）
  Matcher codeAt(int shiftMs) {
    final counter = (DateTime.now().millisecondsSinceEpoch + shiftMs) ~/ 1000 ~/ 30;
    return anyOf(
      spacedCode(FakeOtpWard.fakeCode(_seed, counter)),
      spacedCode(FakeOtpWard.fakeCode(_seed, counter + 1)),
    );
  }

  testWidgets('启用时就对上了时：服务器快 5 分钟，验证码按服务器时间算，提醒手机慢了、检查日期时间和时区', (tester) async {
    final (h, otp) = await pumpOtp(tester);
    otp.clockSkew = const Duration(minutes: 5);
    await enable(tester, h);
    final id = await addAccount(h, 'Example');
    await tester.pumpAndSettle();

    expect(timeOf(h).source, OtpTimeSource.server);
    expect(timeOf(h).offset, closeTo(5 * 60000, 2000));
    expect(find.textContaining('本机时间比服务器慢 5 分钟，验证码已按服务器时间计算'), findsOneWidget);
    expect(find.textContaining('请检查手机的时间设置'), findsOneWidget);
    await tester.tap(find.byKey(Key('otp-row-$id')));
    await tester.pump();
    expect(tester.widget<Text>(find.byKey(Key('otp-code-$id'))).data, codeAt(5 * 60000));
  });

  testWidgets('偏差 10 秒以内不提醒，验证码照样按服务器时间算', (tester) async {
    final (h, otp) = await pumpOtp(tester);
    otp.clockSkew = const Duration(seconds: -8);
    await enable(tester, h);
    await tester.pumpAndSettle();
    expect(timeOf(h).source, OtpTimeSource.server);
    expect(find.byKey(const Key('otp-clock-skew')), findsNothing);
  });

  testWidgets('对时之前不算码：点一下说正在对时；5 秒没对上就按手机的时间算，并说明', (tester) async {
    final (h, _) = await pumpOtp(tester);
    await enable(tester, h);
    final id = await addAccount(h, 'Example');
    await tester.pumpAndSettle();
    // 重新对时（像刚解锁时那样）
    h.container.read(otpClockOffsetProvider.notifier).restart();
    await tester.pump();
    expect(timeOf(h).source, OtpTimeSource.pending);
    await tester.tap(find.byKey(Key('otp-row-$id')));
    await tester.pump();
    expect(find.text('正在和服务器对时，稍等一下'), findsOneWidget);
    expect(find.byKey(Key('otp-code-$id')), findsNothing);

    // 5 秒没有回音：按手机的时间算，说明没能对时
    await tester.pump(otpTimeWait);
    await tester.pumpAndSettle();
    expect(timeOf(h).source, OtpTimeSource.phone);
    expect(find.textContaining('没能和服务器对时，验证码先按这台手机的时间算'), findsOneWidget);
    await tester.tap(find.byKey(Key('otp-row-$id')));
    await tester.pump();
    expect(tester.widget<Text>(find.byKey(Key('otp-code-$id'))).data, codeAt(0));

    // 之后同步对上了：改回按服务器时间算，说明不见了
    h.container.read(otpClockOffsetProvider.notifier).measured(1000);
    await tester.pumpAndSettle();
    expect(timeOf(h).source, OtpTimeSource.server);
    expect(find.byKey(const Key('otp-clock-skew')), findsNothing);
  });

  testWidgets('改动的修改时间按服务器时间校正', (tester) async {
    final (h, otp) = await pumpOtp(tester);
    otp.clockSkew = const Duration(hours: 1);
    await enable(tester, h);
    await tester.pumpAndSettle();
    final before = DateTime.now().millisecondsSinceEpoch;
    await editorOf(h).setRetention(365);
    await tester.pumpAndSettle();
    final stamp = listingOf(h).settings.single.order.retentionModifiedAt;
    expect(stamp, greaterThanOrEqualTo(before + 3600000 - 2000));
    expect(stamp, lessThan(DateTime.now().millisecondsSinceEpoch + 3600000 + 2000));
  });

  test('打时间：偏差超过 1 天不用，按手机的时间；删除时间取较晚的那个，服务器报慢了「最近删除」也不提前到期', () {
    const hour = Duration.millisecondsPerHour;
    int near(int Function() f) {
      final before = DateTime.now().millisecondsSinceEpoch;
      final value = f();
      return value - before;
    }

    // 偏差在 1 天以内：按服务器时间
    expect(near(() => otpStampNow(hour)), closeTo(hour, 1000));
    expect(near(() => otpStampNow(-hour)), closeTo(-hour, 1000));
    expect(near(() => otpStampNow(null)), closeTo(0, 1000));
    // 超过 1 天（服务端说谎或者时间错得离谱）：按手机的时间
    expect(near(() => otpStampNow(2 * _day)), closeTo(0, 1000));
    expect(near(() => otpStampNow(-365 * _day)), closeTo(0, 1000));
    // 删除时间：较晚的那个
    expect(near(() => otpDeleteStamp(hour)), closeTo(hour, 1000));
    expect(near(() => otpDeleteStamp(-hour)), closeTo(0, 1000));
    expect(near(() => otpDeleteStamp(-365 * _day)), closeTo(0, 1000));
  });

  testWidgets('服务器的时间偏了一年：修改时间、删除时间按手机的时间打，照旧提醒', (tester) async {
    final (h, otp) = await pumpOtp(tester);
    otp.clockSkew = const Duration(days: -365);
    await enable(tester, h);
    final a = await addAccount(h, 'Alpha');
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('otp-clock-skew')), findsOneWidget);
    final before = DateTime.now().millisecondsSinceEpoch;
    await editorOf(h).delete(a);
    await tester.pumpAndSettle();
    final deleted = listingOf(h).deleted.single;
    expect(deleted.id, a);
    expect(deleted.order.deletedAt, greaterThanOrEqualTo(before - 1000));
    expect(deleted.order.deletedAt, lessThan(DateTime.now().millisecondsSinceEpoch + 1000));
  });

  testWidgets('到期取手机和服务器时间里较早的那个：哪边快了都不提前彻底删除', (tester) async {
    final (h, _) = await pumpOtp(tester);
    await enable(tester, h);
    final a = await addAccount(h, 'Alpha');
    await tester.pumpAndSettle();
    final db = (await h.container.read(currentStoreProvider.future))!;
    final time = h.container.read(otpClockOffsetProvider.notifier);
    // 按手机的时间，删除了 89 天半（默认保留 90 天）
    await editorOf(h).delete(a);
    await editorOf(h).update(a, OtpEdit(deletedAt: DateTime.now().millisecondsSinceEpoch - 89 * _day - _day ~/ 2));
    await tester.pumpAndSettle();

    // 服务端说已经过去两天了（服务器快，或者在说谎）：按较早的手机时间算，不删
    time.measured(2 * _day);
    await tester.pumpAndSettle();
    expect(listingOf(h).deleted.map((e) => e.id), [a]);

    // 手机时间满了 90 天，但服务器慢一天：按较早的服务器时间算，也不删
    time.measured(-_day);
    await editorOf(h).update(a, OtpEdit(deletedAt: DateTime.now().millisecondsSinceEpoch - 90 * _day - _day ~/ 2));
    await tester.pumpAndSettle();
    expect(listingOf(h).deleted.map((e) => e.id), [a]);

    // 两边都满了：彻底删除
    time.measured(0);
    await tester.pumpAndSettle();
    expect(listingOf(h).deleted, isEmpty);
    expect(await db.otpItem(a), isNull);
  });
}
