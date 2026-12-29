// 应用锁（阶段 8，docs/15-mobile-client.md 第 6 节）：设置里的开关和时长、离开再回来、刚启动、自己打开的系统界面、
// 解锁失败的几种、锁着时按返回键。指纹框是假的（FakeDeviceAuth），时间是部件测试的假时钟。
import 'dart:async';

import 'package:cupertino_ui/cupertino_ui.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:securenote/core/platform/device_auth.dart';
import 'package:securenote/data/settings/app_settings.dart';
import 'package:securenote/domain/lock/app_lock.dart';

import 'support/app_harness.dart';
import 'support/library_helpers.dart';

const _on = AppSettings(appLock: true);

/// 回桌面、切到别的 App：inactive（这时还画得出新的帧）→ hidden → paused
Future<void> leave(WidgetTester tester) async {
  tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.inactive);
  await tester.pump();
  tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.hidden);
  tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.paused);
}

/// 回到 App：hidden → inactive → resumed
Future<void> comeBack(WidgetTester tester) async {
  for (final state in [AppLifecycleState.hidden, AppLifecycleState.inactive, AppLifecycleState.resumed]) {
    tester.binding.handleAppLifecycleStateChanged(state);
  }
  await tester.pumpAndSettle();
}

Finder get lockScreen => find.byKey(const Key('app-lock-screen'));
Finder get cover => find.byKey(const Key('app-lock-cover'));

AppLockState lockOf(Harness h) => h.container.read(appLockProvider);

/// 刚启动时开着应用锁：先锁着，自动弹的指纹框通过了
Future<Harness> pumpUnlocked(WidgetTester tester, {AppSettings settings = _on}) async {
  final h = await pumpLoggedIn(tester, settings: settings);
  expect(h.auth.prompts, ['解锁 SecureNote']);
  expect(lockScreen, findsNothing);
  h.auth.prompts.clear();
  return h;
}

void main() {
  testWidgets('设置里打开应用锁：先验证一次；手机没有锁屏密码时说明，开关不动', (tester) async {
    final h = await pumpLoggedIn(tester);
    await openSettings(tester, 'security');
    expect(find.byKey(const Key('settings-app-lock-after')), findsNothing);

    h.auth.secure = false;
    await scrollAndTap(tester, 'settings-app-lock');
    expect(find.text('手机还没有锁屏密码，请先在系统设置里设置，再打开应用锁。'), findsOneWidget);
    expect(h.auth.prompts, isEmpty);
    await tester.tap(find.text('好'));
    await tester.pumpAndSettle();
    expect(lockOf(h).enabled, isFalse);

    // 指纹框取消了：还是关着
    h.auth.secure = true;
    h.auth.outcomes.add(AuthOutcome.canceled);
    await tapKey(tester, 'settings-app-lock');
    expect(h.auth.prompts, ['打开应用锁']);
    expect(lockOf(h).enabled, isFalse);

    await tapKey(tester, 'settings-app-lock');
    expect(lockOf(h).enabled, isTrue);
    expect(find.text('1 分钟'), findsOneWidget);
    // 刚打开不锁
    expect(lockScreen, findsNothing);
  });

  testWidgets('离开不到设定的时长回来：盖一层，回来马上揭开；超过了就锁上，自动弹指纹框，取消后点「解锁」', (tester) async {
    final h = await pumpUnlocked(tester);
    await openWelcome(tester);

    await leave(tester);
    expect(cover, findsOneWidget);
    await tester.pump(const Duration(seconds: 50));
    await comeBack(tester);
    expect(cover, findsNothing);
    expect(lockScreen, findsNothing);
    expect(h.auth.prompts, isEmpty);

    // 拉下通知栏、系统弹窗（只到 inactive）：盖着，回来就揭开，不算离开
    tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.inactive);
    await tester.pump();
    expect(cover, findsOneWidget);
    await tester.pump(const Duration(minutes: 5));
    tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.resumed);
    await tester.pump();
    expect(cover, findsNothing);
    expect(lockScreen, findsNothing);

    h.auth.outcomes.add(AuthOutcome.canceled);
    await leave(tester);
    await tester.pump(const Duration(seconds: 61));
    await comeBack(tester);
    expect(lockScreen, findsOneWidget);
    expect(h.auth.prompts, ['解锁 SecureNote']);
    expect(find.text('已锁定'), findsOneWidget);
    // 指纹框关上（inactive → resumed）后不再自动弹
    tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.inactive);
    tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.resumed);
    await tester.pumpAndSettle();
    expect(h.auth.prompts, hasLength(1));
    // 下面的页面点不到
    await tester.tap(find.byKey(const Key('note-more')), warnIfMissed: false);
    await tester.pumpAndSettle();
    expect(find.byType(CupertinoActionSheet), findsNothing);

    await tapKey(tester, 'app-lock-unlock');
    expect(h.auth.prompts, hasLength(2));
    expect(lockScreen, findsNothing);
    // 还在原来那篇笔记
    expect(find.byKey(const Key('note-more')), findsOneWidget);
  });

  testWidgets('「立即」：离开再回来就锁；改长要先验证，改短不用', (tester) async {
    final h = await pumpUnlocked(tester);
    await openSettings(tester, 'security');
    await scrollAndTap(tester, 'settings-app-lock-after');
    await tapKey(tester, 'app-lock-after-0');
    expect(h.auth.prompts, isEmpty);
    expect(lockOf(h).after, 0);
    expect(find.text('立即'), findsOneWidget);

    h.auth.outcomes.add(AuthOutcome.canceled);
    await leave(tester);
    await comeBack(tester);
    expect(lockScreen, findsOneWidget);
    await tapKey(tester, 'app-lock-unlock');
    expect(lockScreen, findsNothing);
    h.auth.prompts.clear();

    // 改成 15 分钟：要验证，取消了不改
    h.auth.outcomes.add(AuthOutcome.canceled);
    await scrollAndTap(tester, 'settings-app-lock-after');
    await tapKey(tester, 'app-lock-after-900');
    expect(h.auth.prompts, ['修改应用锁']);
    expect(lockOf(h).after, 0);
    await scrollAndTap(tester, 'settings-app-lock-after');
    await tapKey(tester, 'app-lock-after-900');
    expect(lockOf(h).after, 900);
    expect(find.text('15 分钟'), findsOneWidget);
  });

  testWidgets('关掉应用锁要先验证', (tester) async {
    final h = await pumpUnlocked(tester);
    await openSettings(tester, 'security');
    h.auth.outcomes.add(AuthOutcome.canceled);
    await scrollAndTap(tester, 'settings-app-lock');
    expect(h.auth.prompts, ['关闭应用锁']);
    expect(lockOf(h).enabled, isTrue);
    await tapKey(tester, 'settings-app-lock');
    expect(lockOf(h).enabled, isFalse);
    expect(find.byKey(const Key('settings-app-lock-after')), findsNothing);
    // 关了以后离开多久都不锁
    await leave(tester);
    expect(cover, findsNothing);
    await tester.pump(const Duration(minutes: 30));
    await comeBack(tester);
    expect(lockScreen, findsNothing);
  });

  testWidgets('App 自己打开的系统界面开着时不算离开；关掉后人还在别处，从那时起算；实际离开超过 15 分钟一律锁', (tester) async {
    final h = await pumpUnlocked(tester);
    final lock = h.container.read(appLockProvider.notifier);

    // 选图片花了 3 分钟
    await lock.whileAway(() async {
      await leave(tester);
      expect(cover, findsNothing);
      await tester.pump(const Duration(minutes: 3));
      await comeBack(tester);
    });
    expect(lockScreen, findsNothing);

    // 分享给了别的 App：分享面板关了，人还在那个 App 里，过了 61 秒回来
    await lock.whileAway(() => leave(tester));
    expect(lockOf(h).covered, isTrue);
    await tester.pump(const Duration(seconds: 61));
    h.auth.outcomes.add(AuthOutcome.canceled);
    await comeBack(tester);
    expect(lockScreen, findsOneWidget);
    await tapKey(tester, 'app-lock-unlock');
    expect(lockScreen, findsNothing);

    // 选择器开着放了 16 分钟
    h.auth.outcomes.add(AuthOutcome.canceled);
    await lock.whileAway(() async {
      await leave(tester);
      await tester.pump(const Duration(minutes: 16));
      await comeBack(tester);
    });
    expect(lockScreen, findsOneWidget);
  });

  testWidgets('解锁没成：错的次数太多、别的错误写在锁屏上；手机已经没有锁屏密码时关掉应用锁、直接进去', (tester) async {
    final h = await pumpLoggedIn(tester, settings: _on, prepare: (h) => h.auth.outcomes.add(AuthOutcome.lockedOut));
    expect(lockScreen, findsOneWidget);
    expect(find.text('错的次数太多，过一会儿再试。'), findsOneWidget);
    h.auth.outcomes.add(AuthOutcome.failed);
    await tapKey(tester, 'app-lock-unlock');
    expect(find.text('没能验证，再试一次。'), findsOneWidget);

    h.auth.secure = false;
    await tapKey(tester, 'app-lock-unlock');
    expect(lockScreen, findsNothing);
    expect(find.text('这台手机已经没有锁屏密码，应用锁已关闭。'), findsOneWidget);
    expect(lockOf(h).enabled, isFalse);
  });

  testWidgets('锁着时按返回键回到桌面，不退回下面的页面；指纹框开着时切走再回来不重复弹', (tester) async {
    final h = await pumpUnlocked(tester);
    final popped = <String>[];
    tester.binding.defaultBinaryMessenger.setMockMethodCallHandler(SystemChannels.platform, (call) async {
      popped.add(call.method);
      return null;
    });
    addTearDown(() => tester.binding.defaultBinaryMessenger.setMockMethodCallHandler(SystemChannels.platform, null));
    await openWelcome(tester);

    final hold = h.auth.hold = Completer<AuthOutcome>();
    await leave(tester);
    await tester.pump(const Duration(minutes: 2));
    await comeBack(tester);
    expect(lockScreen, findsOneWidget);
    expect(h.auth.prompts, hasLength(1));

    await tester.binding.handlePopRoute();
    await tester.pumpAndSettle();
    expect(popped, contains('SystemNavigator.pop'));

    // 指纹框里改用锁屏密码（有的系统另开一个界面，App 到了后台）
    await leave(tester);
    await comeBack(tester);
    expect(h.auth.prompts, hasLength(1));
    hold.complete(AuthOutcome.ok);
    h.auth.hold = null;
    await tester.pumpAndSettle();
    expect(lockScreen, findsNothing);
    expect(find.byKey(const Key('note-more')), findsOneWidget);
  });

  testWidgets('锁上时收起键盘：输入框失去焦点', (tester) async {
    final h = await pumpUnlocked(tester);
    await tapKey(tester, 'library-search');
    await tester.showKeyboard(find.byType(EditableText).first);
    expect(tester.testTextInput.isVisible, isTrue);
    await leave(tester);
    await tester.pump(const Duration(minutes: 2));
    h.auth.outcomes.add(AuthOutcome.canceled);
    await comeBack(tester);
    expect(lockScreen, findsOneWidget);
    final field = tester.widget<EditableText>(find.byType(EditableText, skipOffstage: false).first);
    expect(field.focusNode.hasFocus, isFalse);
    expect(tester.testTextInput.isVisible, isFalse);
  });
}
