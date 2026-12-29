// 验证码器（M13 阶段 6）：入口、启用（逐字画恢复密钥、存文件和复制、用 App 自带的键盘核对、包好根密钥、上传）、
// 上锁和解锁（手动、离开 App、息屏；签服务端的挑战）、钥匙失效、别处启用的、停用和重置（再次验证主密码）。
// 平台那一侧和 OTPWard 是假的（test/support/fake_otp.dart），真的在设备上的集成测试里。
import 'dart:async';
import 'dart:convert';
import 'dart:typed_data';

import 'package:clock/clock.dart';
import 'package:cupertino_ui/cupertino_ui.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:securenote/core/platform/device_auth.dart';
import 'package:securenote/core/platform/otp_platform.dart';
import 'package:securenote/domain/lock/app_lock.dart';
import 'package:securenote/domain/otp/otp_device.dart';
import 'package:securenote/domain/otp/otp_session.dart';

import 'support/app_harness.dart';
import 'support/fake_guard.dart';
import 'support/fake_instance.dart';
import 'support/fake_otp.dart';
import 'support/library_helpers.dart';
import 'support/otp_helpers.dart';

void main() {
  String? slotOf(Harness h) => h.secrets.values['instance.$instanceId.otp_device'];

  testWidgets('实例不支持时没有「验证码」标签', (tester) async {
    await pumpOtp(tester, capable: false);
    expect(find.byKey(const Key('tab-otp')), findsNothing);
    expect(find.byKey(const Key('tab-settings')), findsOneWidget);
  });

  testWidgets('启用：逐字画的恢复密钥，存文件、复制；键盘核对 3 组（输错一次）；验证一次包好根密钥，上传公钥，解锁着', (tester) async {
    final (h, otp) = await pumpOtp(tester);
    await tapKey(tester, 'tab-otp');
    expect(find.byKey(const Key('otp-intro')), findsOneWidget);
    await tapKey(tester, 'otp-enable');
    expect(find.byKey(const Key('otp-recovery-key')), findsOneWidget);
    // 恢复密钥不是文字：页面上找不到它的任何一组
    expect(find.textContaining(fakeGroup(0).join()), findsNothing);
    expect(h.otpWard.rootLoaded, isTrue);

    await tapKey(tester, 'otp-recovery-copy');
    expect(h.otp.copies, 1);
    expect(find.text('已复制，30 秒后从剪贴板清除'), findsOneWidget);
    await tester.pump(const Duration(seconds: 3));
    // 写到一半失败：删掉写了一半的文件
    h.otpWard.failWrite = true;
    await tapKey(tester, 'otp-recovery-save');
    expect(h.otp.deletedDocuments, 1);
    expect(h.otp.forgotDocuments, 0);
    await tester.pump(const Duration(seconds: 3));
    h.otpWard.failWrite = false;
    await tapKey(tester, 'otp-recovery-save');
    expect(h.otpWard.written[41], contains('SecureNote 验证码器的恢复密钥'));
    expect(h.otpWard.written[41], contains(origin));
    // 存好了：原生那边不再记着这个文件
    expect(h.otp.forgotDocuments, 1);

    await tapKey(tester, 'otp-enable-next');
    final label = find.byWidgetPredicate(
      (w) => w.key is ValueKey<String> && (w.key! as ValueKey<String>).value.startsWith('otp-confirm-group-'),
    );
    var group = int.parse((tester.widget(label).key! as ValueKey<String>).value.split('-').last);
    // 输错一组：提示，清空重来；退格能删
    await typeGroup(tester, ['0', '0']);
    await tapKey(tester, 'otp-key-backspace');
    expect(h.otpWard.input, hasLength(1));
    await typeGroup(tester, ['0', '0', '0', '0']);
    expect(find.byKey(const Key('otp-confirm-wrong')), findsOneWidget);
    expect(h.otpWard.input, isEmpty);
    for (var i = 0; i < 3; i++) {
      group = int.parse((tester.widget(label).key! as ValueKey<String>).value.split('-').last);
      await typeGroup(tester, fakeGroup(group));
    }
    expect(find.byKey(const Key('otp-enable-finish')), findsOneWidget);

    await tapKey(tester, 'otp-enable-finish-submit');
    expect(h.otp.prompts.single.title, '在这台手机上保存验证码器');
    final request = otp.enables.single;
    final otpId = request['otp_id']! as String;
    expect(h.otp.aads.single, 'securenote/v1|otp-device|$instanceId|$otpId');
    expect(request['root_public_key'], base64Url.encode(FakeOtpWard.publicOf(h.otpWard.root!)).replaceAll('=', ''));
    // 新的根密钥给恢复密钥槽的签名一起上传
    final slotBytes = base64Url.decode(base64Url.normalize(request['recovery_slot']! as String));
    expect(
      request['recovery_slot_signature'],
      base64Url
          .encode(FakeOtpWard.slotSignature(FakeOtpWard.publicOf(h.otpWard.root!), otpId, slotBytes))
          .replaceAll('=', ''),
    );
    expect(jsonDecode(slotOf(h)!)['otp_id'], otpId);
    expect(h.otpWard.holdingRecovery, isFalse);
    expect(find.byKey(const Key('otp-home')), findsOneWidget);
    expect(find.text('验证码器已启用'), findsOneWidget);
    expect((await storeOf(h).readState()).otpId, otpId);
  });

  testWidgets('手机没设锁屏：不能启用，说明原因', (tester) async {
    final (h, _) = await pumpOtp(tester, prepare: (h, _) => h.otp.available = OtpDeviceAvailability.noLockScreen);
    await tapKey(tester, 'tab-otp');
    await tapKey(tester, 'otp-enable');
    expect(find.textContaining('这台手机没有设锁屏'), findsOneWidget);
    expect(h.otpWard.rootLoaded, isFalse);
  });

  testWidgets('启用到一半返回：问一句，放弃之后钥匙清零', (tester) async {
    final (h, otp) = await pumpOtp(tester);
    await tapKey(tester, 'tab-otp');
    await tapKey(tester, 'otp-enable');
    await tapKey(tester, 'otp-enable-cancel');
    expect(find.text('放弃启用？'), findsOneWidget);
    await tapKey(tester, 'otp-enable-abandon');
    expect(find.byKey(const Key('otp-intro')), findsOneWidget);
    expect(h.otpWard.rootLoaded, isFalse);
    expect(otp.enables, isEmpty);
  });

  testWidgets('上锁：手动、离开 App、息屏；解锁时验证、签服务端的挑战，自动弹一次验证框', (tester) async {
    final (h, otp) = await pumpOtp(tester);
    await enable(tester, h);
    await tapKey(tester, 'otp-lock');
    expect(find.byKey(const Key('otp-unlock')), findsOneWidget);
    expect(find.text('已上锁。'), findsOneWidget);
    expect(h.otpWard.rootLoaded, isFalse);
    expect(otp.locks, 1);
    // 手动上锁的不自动弹
    expect(h.otp.prompts, hasLength(1));

    await tapKey(tester, 'otp-unlock-submit');
    expect(h.otp.prompts.last.title, '解锁验证码器');
    expect(otp.unlocks, hasLength(1));
    expect(find.byKey(const Key('otp-home')), findsOneWidget);

    // 离开 App：立即锁
    tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.inactive);
    tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.hidden);
    await tester.pump();
    expect(h.otpWard.rootLoaded, isFalse);
    // 回来：自动弹一次验证框（这次取消）
    h.otp.outcomes.add(OtpKeyError.canceled);
    tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.inactive);
    tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.resumed);
    await tester.pumpAndSettle();
    expect(h.otp.prompts, hasLength(3));
    expect(find.text('离开了 App，已自动上锁。'), findsOneWidget);
    expect(find.byKey(const Key('otp-unlock-error')), findsNothing);

    await tapKey(tester, 'otp-unlock-submit');
    expect(find.byKey(const Key('otp-home')), findsOneWidget);
    // 息屏立即锁；这里 App 还在前台，会马上自动弹验证框：取消它，看上锁的原因
    h.otp.outcomes.add(OtpKeyError.canceled);
    h.window.turnScreenOff();
    await tester.pumpAndSettle();
    expect(find.text('屏幕关了，已自动上锁。'), findsOneWidget);
    expect(h.otpWard.rootLoaded, isFalse);

    // 真机上息屏时系统先让 App 进后台（那一刻按「离开了 App」锁上），息屏的通知紧跟着才到：原因算息屏
    await tapKey(tester, 'otp-unlock-submit');
    expect(find.byKey(const Key('otp-home')), findsOneWidget);
    tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.inactive);
    tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.hidden);
    await tester.pump();
    expect(h.otpWard.rootLoaded, isFalse);
    h.window.turnScreenOff();
    await tester.pump();
    h.otp.outcomes.add(OtpKeyError.canceled);
    tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.inactive);
    tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.resumed);
    await tester.pumpAndSettle();
    expect(find.text('屏幕关了，已自动上锁。'), findsOneWidget);

    // 离开 App 好一会儿之后才息屏：照旧是「离开了 App」
    await tapKey(tester, 'otp-unlock-submit');
    tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.inactive);
    tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.hidden);
    await tester.pump(const Duration(seconds: 5));
    h.window.turnScreenOff();
    await tester.pump();
    h.otp.outcomes.add(OtpKeyError.canceled);
    tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.inactive);
    tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.resumed);
    await tester.pumpAndSettle();
    expect(find.text('离开了 App，已自动上锁。'), findsOneWidget);
  });

  void hide(WidgetTester tester) {
    tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.inactive);
    tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.hidden);
  }

  void show(WidgetTester tester) {
    tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.inactive);
    tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.resumed);
  }

  testWidgets('离开 App 的宽限只给验证码器自己打开的系统界面；关掉时人不在 App 里，5 秒后锁', (tester) async {
    final (h, _) = await pumpOtp(tester);
    await enable(tester, h);
    final session = h.container.read(otpSessionProvider.notifier);
    bool unlocked() => h.container.read(otpSessionProvider).phase == OtpPhase.unlocked;

    // 别的页面打开的系统界面（笔记的分享面板）开着时离开：照样立即锁
    final share = Completer<void>();
    unawaited(h.container.read(appLockProvider.notifier).whileAway(() => share.future));
    hide(tester);
    await tester.pump();
    expect(unlocked(), isFalse);
    expect(h.otpWard.rootLoaded, isFalse);
    share.complete();
    // 回来：自动弹的验证框通过，又解锁着
    show(tester);
    await tester.pumpAndSettle();
    expect(unlocked(), isTrue);

    // 验证码器自己打开的（选位置存文件）开着时离开：不锁
    final pick = Completer<int?>();
    unawaited(session.whileAway(() => pick.future));
    hide(tester);
    await tester.pump(const Duration(minutes: 10));
    expect(unlocked(), isTrue);
    // 存好了、人却留在别处（按了 Home）：1 秒内没回来就锁
    pick.complete(41);
    await tester.pump();
    expect(unlocked(), isTrue);
    await tester.pump(OtpSession.returnWindow);
    expect(unlocked(), isFalse);
    expect(h.container.read(otpSessionProvider).lockReason, OtpLockReason.background);
    show(tester);
    await tester.pumpAndSettle();
    expect(unlocked(), isTrue);

    // 关掉之前就回到了 App：不锁
    final back = Completer<int?>();
    unawaited(session.whileAway(() => back.future));
    hide(tester);
    await tester.pump(const Duration(seconds: 5));
    show(tester);
    await tester.pump();
    back.complete(null);
    await tester.pump(const Duration(seconds: 5));
    expect(unlocked(), isTrue);
  });

  testWidgets('解锁的验证框通过的同时离开了 App：不在后台解锁着，5 秒内没回来就锁', (tester) async {
    final (h, _) = await pumpOtp(tester);
    await enable(tester, h);
    await tapKey(tester, 'otp-lock');
    h.otp.hold = Completer<void>();
    await tester.tap(find.byKey(const Key('otp-unlock-submit')));
    await tester.pump();
    // 验证框开着时离开（Android 10 用锁屏密码时 App 会到后台）
    hide(tester);
    await tester.pump(const Duration(seconds: 3));
    h.otp.hold!.complete();
    h.otp.hold = null;
    await tester.pump();
    await tester.pump(OtpSession.returnWindow);
    expect(h.container.read(otpSessionProvider).phase, OtpPhase.locked);
    expect(h.otpWard.rootLoaded, isFalse);

    // 回来得及时：照常解锁着
    h.otp.outcomes.add(OtpKeyError.canceled);
    show(tester);
    await tester.pumpAndSettle();
    h.otp.hold = Completer<void>();
    await tester.tap(find.byKey(const Key('otp-unlock-submit')));
    await tester.pump();
    hide(tester);
    await tester.pump();
    show(tester);
    h.otp.hold!.complete();
    h.otp.hold = null;
    await tester.pumpAndSettle();
    await tester.pump(const Duration(seconds: 2));
    expect(h.container.read(otpSessionProvider).phase, OtpPhase.unlocked);
  });

  testWidgets('同步在签名解锁之前发出、之后才回来说服务端锁着：不上锁、再同步；解锁之后发出的还说锁着才上锁', (tester) async {
    final (h, otp) = await pumpOtp(tester);
    await enable(tester, h);
    final notifier = h.container.read(otpSessionProvider.notifier);
    final signed = otp.unlocks.length;
    // 本机刚解开时同步就开始了，签名解锁还在路上：那时服务端确实锁着，这个回答过时了（慢的手机上 Android 10 实测碰到过）
    notifier.serverLocked(since: clock.now().subtract(const Duration(minutes: 1)));
    await tester.pumpAndSettle();
    expect(h.container.read(otpSessionProvider).phase, OtpPhase.unlocked);
    expect(h.otpWard.rootLoaded, isTrue);
    expect(otp.unlocks, hasLength(signed));
    // 签名解锁之后发出的同步还说锁着：刚签过又说没有，上锁
    notifier.serverLocked(since: clock.now());
    await tester.pumpAndSettle();
    expect(h.container.read(otpSessionProvider).phase, OtpPhase.locked);
    expect(h.container.read(otpSessionProvider).lockReason, OtpLockReason.server);
    expect(h.otpWard.rootLoaded, isFalse);
  });

  testWidgets('无障碍：验证码器解锁着时开着不可信的服务，「继续」要验证指纹，提示写验证码器；没过就上锁；上锁后再进来又问', (tester) async {
    final (h, _) = await pumpOtp(tester);
    await enable(tester, h);
    OtpPhase phase() => h.container.read(otpSessionProvider).phase;
    Future<void> enterOtp() async {
      await tapKey(tester, 'tab-notes');
      await tester.pump(const Duration(seconds: 1));
      await tapKey(tester, 'tab-otp');
    }

    h.a11y.set([probe]);
    await tester.pumpAndSettle();
    await enterOtp();
    expect(find.byKey(const Key('vault-a11y-prompt')), findsOneWidget);
    expect(find.text('下面的服务能读取屏幕上的内容，验证码器里的账号和验证码可能被它们读到：'), findsOneWidget);
    h.auth.biometricOutcomes.add(AuthOutcome.canceled);
    await tapKey(tester, 'vault-a11y-continue');
    final texts = h.auth.biometricPrompts.single;
    expect(texts.title, '验证后进入验证码器');
    expect(texts.cancel, '取消');
    expect(texts.reason, '已开启无障碍服务：探针（普通服务）（无障碍探针）。验证码器里的账号和验证码可能被它们读到。');
    // 指纹没过、没有二级密码可以改用：验证码器上锁，进到解锁页（再解锁就是验证）
    expect(find.byKey(const Key('vault-a11y-cover')), findsNothing);
    expect(phase(), OtpPhase.locked);
    expect(h.otpWard.rootLoaded, isFalse);
    expect(find.byKey(const Key('otp-unlock')), findsOneWidget);

    // 解锁之后在标签之间切换不再问
    await tapKey(tester, 'otp-unlock-submit');
    expect(phase(), OtpPhase.unlocked);
    await enterOtp();
    expect(find.byKey(const Key('vault-a11y-prompt')), findsNothing);

    // 上锁：这一次进入结束了，同意作废；再解锁、再进来又问，这次指纹过了就接着看
    await tapKey(tester, 'otp-lock');
    await tapKey(tester, 'otp-unlock-submit');
    await enterOtp();
    expect(find.byKey(const Key('vault-a11y-prompt')), findsOneWidget);
    await tapKey(tester, 'vault-a11y-continue');
    expect(h.auth.biometricPrompts, hasLength(2));
    expect(find.byKey(const Key('vault-a11y-cover')), findsNothing);
    expect(phase(), OtpPhase.unlocked);
    expect(find.byKey(const Key('otp-home')), findsOneWidget);
  });

  testWidgets('无障碍：验证码器页面上冒充辅助工具的服务，说明写验证码器', (tester) async {
    final (h, _) = await pumpOtp(tester);
    await enable(tester, h);
    await tapKey(tester, 'tab-notes');
    h.a11y.set([impostorTool]);
    await tester.pumpAndSettle();
    await tester.pump(const Duration(seconds: 1));
    await tapKey(tester, 'tab-otp');
    expect(find.byKey(const Key('vault-a11y-impostor')), findsOneWidget);
    expect(find.textContaining('能读取验证码器里的内容。关闭它才能进入验证码器。'), findsOneWidget);
  });

  testWidgets('解锁后补上恢复密钥槽的签名：只签设备槽里核对过、和服务端逐字节相同的槽；已经有了、对不上都不签', (tester) async {
    final (h, otp) = await pumpOtp(tester);
    await enable(tester, h);
    Future<void> relock() async {
      await tapKey(tester, 'otp-lock');
      await tapKey(tester, 'otp-unlock-submit');
      await tester.pump(const Duration(seconds: 1));
      await tester.pumpAndSettle();
    }

    // 服务端已经有签名：不签
    await relock();
    expect(otp.slotSignatures, 0);

    // 启用得早、服务端没有签名：解锁后签好补上
    otp.recoverySlotSignature = null;
    await relock();
    expect(otp.slotSignatures, 1);
    final otpId = h.container.read(otpSessionProvider).otpId!;
    final slot = Uint8List(76)..fillRange(0, 76, 7);
    expect(h.otpWard.signedSlots.single, slot);
    expect(
      otp.recoverySlotSignature,
      base64Url
          .encode(FakeOtpWard.slotSignature(FakeOtpWard.publicOf(h.otpWard.root!), otpId, slot))
          .replaceAll('=', ''),
    );

    // 服务端给的槽和设备槽里核对过的不一样：不签服务端的
    otp.recoverySlotSignature = null;
    otp.recoverySlot = base64Url.encode(List.filled(76, 3)).replaceAll('=', '');
    await relock();
    expect(otp.slotSignatures, 1);
    expect(h.otpWard.signedSlots, hasLength(1));
  });

  testWidgets('这台手机的钥匙失效了（去掉过锁屏）：说明要用恢复密钥或旧手机', (tester) async {
    final (h, _) = await pumpOtp(tester);
    await enable(tester, h);
    await tapKey(tester, 'otp-lock');
    h.otp.invalidated.add(otpKeyAlias(instanceId));
    await tapKey(tester, 'otp-unlock-submit');
    expect(find.byKey(const Key('otp-no-device')), findsOneWidget);
    expect(find.textContaining('本机保存的钥匙失效了'), findsOneWidget);
    expect(slotOf(h), isNull);
  });

  testWidgets('验证通过了却解不开（D52：StrongBox 里的钥匙解密被拒）：设备槽和钥匙删掉，说明要用恢复密钥或旧手机；切回来不再弹验证框', (tester) async {
    final (h, _) = await pumpOtp(tester);
    await enable(tester, h);
    await tapKey(tester, 'otp-lock');
    h.otp.unreadable.add(otpKeyAlias(instanceId));
    final prompts = h.otp.prompts.length;
    await tapKey(tester, 'otp-unlock-submit');
    expect(h.otp.prompts, hasLength(prompts + 1));
    expect(find.byKey(const Key('otp-no-device')), findsOneWidget);
    expect(find.textContaining('本机保存的钥匙失效了'), findsOneWidget);
    expect(slotOf(h), isNull);
    expect(h.otp.keys.containsKey(otpKeyAlias(instanceId)), isFalse);

    // 切走再回来（重读服务端的状态）：还是「没有设备槽」，说明留着，不再弹验证框
    await tapKey(tester, 'tab-notes');
    await tapKey(tester, 'tab-otp');
    expect(find.byKey(const Key('otp-no-device')), findsOneWidget);
    expect(find.textContaining('本机保存的钥匙失效了'), findsOneWidget);
    expect(h.otp.prompts, hasLength(prompts + 1));
  });

  testWidgets('别处启用的：这台手机没有设置；全部丢失时重置（再次验证主密码）', (tester) async {
    final (h, otp) = await pumpOtp(
      tester,
      prepare: (h, otp) => otp.enabledElsewhere('0192f3a4-0000-4000-8000-0000000c0001', Uint8List(32)),
    );
    await tapKey(tester, 'tab-otp');
    expect(find.byKey(const Key('otp-no-device')), findsOneWidget);
    otp.reauthRequired = true;
    await tapKey(tester, 'otp-reset');
    await tapKey(tester, 'otp-reset-confirm');
    await tester.enterText(find.byKey(const Key('reauth-password')), 'correct horse');
    await tapKey(tester, 'reauth-submit');
    expect(otp.resets, 1);
    expect(find.byKey(const Key('otp-intro')), findsOneWidget);
  });

  testWidgets('重置时别处正好重新启用了（409）：说明什么都没删，重读状态', (tester) async {
    final (h, otp) = await pumpOtp(
      tester,
      prepare: (h, otp) => otp.enabledElsewhere('0192f3a4-0000-4000-8000-0000000c0001', Uint8List(32)),
    );
    await tapKey(tester, 'tab-otp');
    h.server.routes['POST $origin/api/v1/otp/reset'] = (_, _) => apiError(409, 'conflict');
    await tapKey(tester, 'otp-reset');
    await tapKey(tester, 'otp-reset-confirm');
    expect(find.text('验证码器刚在别处换过密钥或重新启用了，什么都没删。'), findsOneWidget);
    expect(otp.resets, 0);
    expect(find.byKey(const Key('otp-no-device')), findsOneWidget);
  });

  testWidgets('停用：再次验证主密码、根签名；服务端和本机的都删掉', (tester) async {
    final (h, otp) = await pumpOtp(tester);
    await enable(tester, h);
    otp.reauthRequired = true;
    await tapKey(tester, 'otp-more');
    await tapKey(tester, 'otp-disable');
    await tapKey(tester, 'otp-disable-confirm');
    // 再次验证主密码的框不参与自动填充（只有登录页让密码管理器填）
    expect(tester.widget<CupertinoTextField>(find.byKey(const Key('reauth-password'))).autofillHints, isNull);
    await tester.enterText(find.byKey(const Key('reauth-password')), 'correct horse');
    await tapKey(tester, 'reauth-submit');
    expect(otp.disables.single['signature'], isNotNull);
    expect(find.byKey(const Key('otp-intro')), findsOneWidget);
    expect(slotOf(h), isNull);
    expect(h.otp.keys, isEmpty);
    expect(h.otpWard.rootLoaded, isFalse);
  });
}
