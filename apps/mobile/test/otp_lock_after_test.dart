// 验证码器延迟上锁（D55）：设置 · 验证码器里的「离开多久后上锁」（立即、15 秒、30 秒、1 分钟、5 分钟，默认立即，
// 只存在这台手机上）。离开 App、息屏都按它起计时，时长内回来不用再验证，到点照旧锁、原因照旧区分；验证码器自己打开的
// 系统界面、去系统设置、系统界面关掉后的 5 秒，和它取较长的；息屏不看这些宽限。默认立即的情形在 otp_test.dart。
import 'dart:async';

import 'package:cupertino_ui/cupertino_ui.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:securenote/core/platform/otp_platform.dart';
import 'package:securenote/core/theme/theme_providers.dart';
import 'package:securenote/domain/otp/otp_session.dart';

import 'support/app_harness.dart';
import 'support/otp_helpers.dart';

void main() {
  void hide(WidgetTester tester) {
    tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.inactive);
    tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.hidden);
  }

  void show(WidgetTester tester) {
    tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.inactive);
    tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.resumed);
  }

  bool unlocked(Harness h) => h.container.read(otpSessionProvider).phase == OtpPhase.unlocked;
  OtpLockReason? reason(Harness h) => h.container.read(otpSessionProvider).lockReason;

  /// 设好时长、解锁着
  Future<Harness> unlockedWith(WidgetTester tester, int seconds) async {
    final (h, _) = await pumpOtp(tester);
    await enable(tester, h);
    await h.container.read(otpLockAfterProvider.notifier).set(seconds);
    expect(unlocked(h), isTrue);
    return h;
  }

  /// 锁上之后回到 App：自动弹的验证框通过，又解锁着
  Future<void> backAndUnlock(WidgetTester tester, Harness h) async {
    show(tester);
    await tester.pumpAndSettle();
    expect(unlocked(h), isTrue);
  }

  testWidgets('设置 · 验证码器：离开多久后上锁，默认立即，可选 15 秒、30 秒、1 分钟、5 分钟，存在这台手机上', (tester) async {
    final (h, _) = await pumpOtp(tester);
    await enable(tester, h);
    expect(h.container.read(otpLockAfterProvider), 0);

    await openSettings(tester, 'otp');
    final row = find.byKey(const Key('settings-otp-lock-after'));
    await tester.scrollUntilVisible(row, 200, scrollable: find.byType(Scrollable).last);
    await tester.pumpAndSettle();
    expect(find.descendant(of: row, matching: find.text('立即')), findsOneWidget);
    expect(find.textContaining('root 过的手机能读到'), findsOneWidget);

    await tester.tap(row);
    await tester.pumpAndSettle();
    for (final label in ['立即', '15 秒', '30 秒', '1 分钟', '5 分钟']) {
      expect(find.descendant(of: find.byType(CupertinoActionSheet), matching: find.text(label)), findsOneWidget);
    }
    await tapKey(tester, 'otp-lock-after-15');
    expect(h.container.read(otpLockAfterProvider), 15);
    expect(find.descendant(of: row, matching: find.text('15 秒')), findsOneWidget);
    final saved = await h.container.read(appSettingsStoreProvider)?.load();
    if (saved != null) expect(saved.otpLockAfter, 15);
  });

  testWidgets('离开 App：时长内回来不用再验证；到点上锁，原因是「离开了 App」', (tester) async {
    final h = await unlockedWith(tester, 15);
    final prompts = h.otp.prompts.length;

    hide(tester);
    await tester.pump(const Duration(seconds: 14));
    expect(unlocked(h), isTrue);
    expect(h.otpWard.rootLoaded, isTrue);
    show(tester);
    await tester.pumpAndSettle();
    expect(unlocked(h), isTrue);
    expect(h.otp.prompts, hasLength(prompts), reason: '时长内回来不弹验证框');
    // 回来过，计时作废：之后不会被上一次离开的计时锁上
    await tester.pump(const Duration(seconds: 20));
    expect(unlocked(h), isTrue);

    hide(tester);
    await tester.pump(const Duration(seconds: 15));
    expect(unlocked(h), isFalse);
    expect(h.otpWard.rootLoaded, isFalse);
    expect(reason(h), OtpLockReason.background);
    await backAndUnlock(tester, h);
    expect(h.otp.prompts, hasLength(prompts + 1));
  });

  testWidgets('息屏：按时长起计时，时长内亮屏回来不用再验证；到点上锁，原因是「屏幕关了」', (tester) async {
    final h = await unlockedWith(tester, 30);

    // 真机上息屏时系统先让 App 进后台，息屏的通知紧跟着才到
    hide(tester);
    h.window.turnScreenOff();
    await tester.pump(const Duration(seconds: 25));
    expect(unlocked(h), isTrue);
    show(tester);
    await tester.pumpAndSettle();
    expect(unlocked(h), isTrue);

    hide(tester);
    await tester.pump(const Duration(seconds: 1));
    h.window.turnScreenOff();
    await tester.pump(const Duration(seconds: 29));
    expect(unlocked(h), isFalse, reason: '从进后台算起满 30 秒');
    expect(reason(h), OtpLockReason.screenOff);
    await backAndUnlock(tester, h);

    // 离开 App 好一会儿之后才息屏：照旧按离开的时间锁，原因是「离开了 App」
    hide(tester);
    await tester.pump(const Duration(seconds: 20));
    h.window.turnScreenOff();
    await tester.pump(const Duration(seconds: 10));
    expect(unlocked(h), isFalse);
    expect(reason(h), OtpLockReason.background);
  });

  testWidgets('息屏的通知回到前台之后才到（App 在后台被冻住）：时长内回来的不锁，离开得久的马上锁', (tester) async {
    final h = await unlockedWith(tester, 30);
    final session = h.container.read(otpSessionProvider.notifier);

    hide(tester);
    await tester.pump(const Duration(seconds: 20));
    show(tester);
    await tester.pumpAndSettle();
    h.window.turnScreenOff();
    await tester.pump(const Duration(minutes: 2));
    expect(unlocked(h), isTrue, reason: '离开 20 秒就回来了，息屏也不到 30 秒；回来之后不再起计时');

    // 去系统设置的宽限（1 分钟）里离开了 45 秒：回来时还解锁着，晚到的息屏通知说明息屏过，可能已经超过 30 秒
    session.allowBriefAbsence(OtpSession.settingsGrace);
    hide(tester);
    await tester.pump(const Duration(seconds: 45));
    show(tester);
    await tester.pump();
    expect(unlocked(h), isTrue);
    h.otp.outcomes.add(OtpKeyError.canceled);
    h.window.turnScreenOff();
    await tester.pumpAndSettle();
    expect(unlocked(h), isFalse);
    expect(reason(h), OtpLockReason.screenOff);
  });

  testWidgets('和验证码器自己打开的系统界面、去系统设置的宽限叠加：取较长的；息屏不看宽限', (tester) async {
    final h = await unlockedWith(tester, 30);
    final session = h.container.read(otpSessionProvider.notifier);

    // 选位置存文件的系统界面开着（最长 15 分钟）：10 分钟还解锁着
    final pick = Completer<int?>();
    unawaited(session.whileAway(() => pick.future));
    hide(tester);
    await tester.pump(const Duration(minutes: 10));
    expect(unlocked(h), isTrue);
    // 关掉了人却没回来：5 秒和 30 秒取 30 秒
    pick.complete(41);
    await tester.pump(OtpSession.returnWindow + const Duration(seconds: 1));
    expect(unlocked(h), isTrue);
    await tester.pump(const Duration(seconds: 24));
    expect(unlocked(h), isFalse);
    expect(reason(h), OtpLockReason.background);
    await backAndUnlock(tester, h);

    // 系统界面开着时息屏：按息屏的时长锁，不等 15 分钟
    final picking = Completer<int?>();
    unawaited(session.whileAway(() => picking.future));
    hide(tester);
    await tester.pump(const Duration(minutes: 1));
    h.window.turnScreenOff();
    await tester.pump(const Duration(seconds: 30));
    expect(unlocked(h), isFalse);
    expect(reason(h), OtpLockReason.screenOff);
    picking.complete(null);
    await backAndUnlock(tester, h);

    // 去系统设置（1 分钟）比设置的 30 秒长：1 分钟内回来不锁
    session.allowBriefAbsence(OtpSession.settingsGrace);
    hide(tester);
    await tester.pump(const Duration(seconds: 50));
    expect(unlocked(h), isTrue);
    await tester.pump(const Duration(seconds: 10));
    expect(unlocked(h), isFalse);
    await backAndUnlock(tester, h);

    // 设置的 5 分钟比去系统设置的 1 分钟长：按 5 分钟
    await h.container.read(otpLockAfterProvider.notifier).set(300);
    session.allowBriefAbsence(OtpSession.settingsGrace);
    hide(tester);
    await tester.pump(const Duration(minutes: 4, seconds: 50));
    expect(unlocked(h), isTrue);
    await tester.pump(const Duration(seconds: 10));
    expect(unlocked(h), isFalse);
    expect(reason(h), OtpLockReason.background);
  });

  testWidgets('解锁的验证框开着时息屏：解开之后按息屏的时长锁，不是马上锁；设成立即时照旧马上锁', (tester) async {
    final h = await unlockedWith(tester, 15);
    await tapKey(tester, 'otp-lock');

    Future<void> unlockWhileScreenTurnsOff() async {
      h.otp.hold = Completer<void>();
      await tester.tap(find.byKey(const Key('otp-unlock-submit')));
      await tester.pump();
      // 息屏：系统先让 App 进后台，息屏的通知跟着到；验证框这时才通过
      hide(tester);
      h.window.turnScreenOff();
      await tester.pump(const Duration(seconds: 5));
      h.otp.hold!.complete();
      h.otp.hold = null;
      await tester.pump();
    }

    await unlockWhileScreenTurnsOff();
    expect(unlocked(h), isTrue);
    await tester.pump(const Duration(seconds: 9));
    expect(unlocked(h), isTrue);
    await tester.pump(const Duration(seconds: 1));
    expect(unlocked(h), isFalse, reason: '从息屏算起满 15 秒');
    expect(reason(h), OtpLockReason.screenOff);
    h.otp.outcomes.add(OtpKeyError.canceled);
    show(tester);
    await tester.pumpAndSettle();

    await h.container.read(otpLockAfterProvider.notifier).set(0);
    await unlockWhileScreenTurnsOff();
    expect(unlocked(h), isFalse);
    expect(h.otpWard.rootLoaded, isFalse);
    expect(reason(h), OtpLockReason.screenOff);
    h.otp.outcomes.add(OtpKeyError.canceled);
    show(tester);
    await tester.pumpAndSettle();
  });
}
