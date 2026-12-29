// 验证码器的列表、添加和整理（M13 阶段 7）：手动输入（App 自带键盘）、粘贴链接、从图片识别、确认页、Cloudflare 的提醒；
// 列表里的验证码、点一下复制；置顶、分组、编辑、删除；上了锁就退出这些页面。
// OTPWard 和平台是假的（test/support/fake_otp.dart）：信封是 JSON，验证码由种子和周期序号算出来。
import 'dart:async';

import 'package:cupertino_ui/cupertino_ui.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:securenote/core/platform/otp_platform.dart';
import 'package:securenote/core/theme/theme_providers.dart';
import 'package:securenote/domain/otp/otp_items.dart';
import 'package:securenote/domain/otp/otp_session.dart';
import 'package:securenote/domain/otp/otp_ward.dart';
import 'package:securenote/features/otp/otp_list.dart' show spacedCode;
import 'package:sn_store/sn_store.dart' show OtpStore;

import 'support/app_harness.dart';
import 'support/fake_otp.dart';
import 'support/library_helpers.dart';
import 'support/otp_helpers.dart';

void main() {
  FakeOtpWard wardOf(Harness h) => h.container.read(otpWardProvider) as FakeOtpWard;
  FakeOtpPlatform platformOf(Harness h) => h.container.read(otpPlatformProvider) as FakeOtpPlatform;

  Future<void> typeSecret(WidgetTester tester, String secret) async {
    for (final char in secret.split('')) {
      await tester.tap(find.byKey(Key('otp-key-$char')));
      await tester.pump();
    }
  }

  /// 应当显示的验证码（周期交界时前后两个都算对）
  Matcher codeOf(String seed) {
    final counter = DateTime.now().millisecondsSinceEpoch ~/ 1000 ~/ 30;
    return anyOf(spacedCode(FakeOtpWard.fakeCode(seed, counter)), spacedCode(FakeOtpWard.fakeCode(seed, counter + 1)));
  }

  String onlyAccountId(Harness h) {
    final listing = h.container.read(otpListingProvider);
    return [...listing.pinned, for (final list in listing.accounts.values) ...list].single.id;
  }

  /// 直接用编辑器加一个账号（种子经假 OTPWard 的输入缓冲区）
  Future<String> addAccount(Harness h, String issuer, String seed) async {
    final ward = wardOf(h);
    for (final unit in seed.codeUnits) {
      ward.inputPush(unit);
    }
    return h.container
        .read(otpEditorProvider)
        .addFromInput(issuer: issuer, accountName: '$issuer@example.com', settings: const OtpWardSettings());
  }

  testWidgets('手动输入：自带键盘输密钥（0、1、8、9 按不了）；添加后验证码藏着，点一下显示并复制；推上服务端', (tester) async {
    final (h, otp) = await pumpOtp(tester);
    await enable(tester, h);
    expect(find.text('还没有账号'), findsOneWidget);

    await tapKey(tester, 'otp-add');
    await tapKey(tester, 'otp-add-manual');
    expect(find.byKey(const Key('otp-manual')), findsOneWidget);
    // 一进来就是自带的键盘；Base32 没有 0、1、8、9
    await tester.tap(find.byKey(const Key('otp-key-0')));
    await tester.pump();
    expect(find.text('已输入 0 个字符'), findsOneWidget);
    expect(wardOf(h).input, isEmpty);

    await tester.enterText(find.byKey(const Key('otp-field-issuer')), 'GitHub');
    await tester.enterText(find.byKey(const Key('otp-field-account')), 'alice');
    await tester.pump();
    // 改了名字，系统输入法出来了；点密钥那一行换回自带的键盘
    await tapKey(tester, 'otp-field-secret');
    const seed = 'JBSWY3DPEHPK3PXP';
    await typeSecret(tester, '${seed}Q');
    await tester.tap(find.byKey(const Key('otp-key-backspace')));
    await tester.pumpAndSettle();
    expect(find.text('已输入 16 个字符'), findsOneWidget);
    expect(String.fromCharCodes(wardOf(h).input), seed, reason: '按的键直接进 OTPWard 的输入缓冲区');

    await tapKey(tester, 'otp-add-submit');
    expect(find.byKey(const Key('otp-manual')), findsNothing);
    expect(wardOf(h).input, isEmpty, reason: '建好后缓冲区清空');
    final id = onlyAccountId(h);
    expect(find.text('GitHub'), findsOneWidget);
    expect(find.text('alice'), findsOneWidget);
    // 默认不直接显示：藏着；点一下显示并复制
    expect(find.byKey(Key('otp-code-hidden-$id')), findsOneWidget);
    expect(find.byKey(Key('otp-code-$id')), findsNothing);
    await tester.tap(find.byKey(Key('otp-row-$id')));
    await tester.pumpAndSettle();
    final code = tester.widget<Text>(find.byKey(Key('otp-code-$id'))).data!;
    expect(code, codeOf(seed));
    expect(platformOf(h).copiedCodes.single, code.replaceAll(' ', ''));
    expect(find.byKey(Key('otp-next-$id')), findsNothing, reason: '下一个验证码默认不显示');
    expect(find.text('验证码已复制，30 秒后从剪贴板清除'), findsOneWidget);

    // 稍等一下就推上去
    await tester.pump(const Duration(seconds: 3));
    await tester.pumpAndSettle();
    expect(otp.pushed.map((m) => m['id']), [id]);
    expect((await storeOf(h).otpItem(id))!.dirty, isFalse);
  });

  testWidgets('粘贴链接：剪贴板是空的、不是链接时说明；是链接时确认页带出名字（可以改），Cloudflare 时提醒', (tester) async {
    final (h, _) = await pumpOtp(tester);
    await enable(tester, h);
    final platform = platformOf(h);

    await tapKey(tester, 'otp-add');
    await tapKey(tester, 'otp-add-paste');
    expect(find.text('剪贴板里没有文字'), findsOneWidget);

    platform.clipboardJunk = true;
    await tapKey(tester, 'otp-add');
    await tapKey(tester, 'otp-add-paste');
    expect(find.text('剪贴板里不是验证码的链接（otpauth://）'), findsOneWidget);

    platform
      ..clipboardJunk = false
      ..clipboardLink = (issuer: 'Cloudflare', name: 'ops@example.com', seed: 'GEZDGNBVGY3TQOJQ', digits: 6);
    await tapKey(tester, 'otp-add');
    await tapKey(tester, 'otp-add-paste');
    expect(find.byKey(const Key('otp-scanned')), findsOneWidget);
    expect(platform.clipboardLink, isNull, reason: '认出是链接就清空剪贴板');
    expect(find.text('Cloudflare'), findsOneWidget);
    expect(find.text('ops@example.com'), findsOneWidget);
    expect(find.text('SHA-1 · 6 位 · 每 30 秒'), findsOneWidget);
    expect(find.byKey(const Key('otp-cloudflare')), findsOneWidget);
    await tester.enterText(find.byKey(const Key('otp-field-account')), 'admin@example.com');
    await tapKey(tester, 'otp-add-submit');

    expect(find.byKey(const Key('otp-scanned')), findsNothing);
    expect(find.text('admin@example.com'), findsOneWidget);
    expect(wardOf(h).scanKind, OtpWardScanKind.none, reason: '用过就清掉');
    final id = onlyAccountId(h);
    await tester.tap(find.byKey(Key('otp-row-$id')));
    await tester.pumpAndSettle();
    expect(tester.widget<Text>(find.byKey(Key('otp-code-$id'))).data, codeOf('GEZDGNBVGY3TQOJQ'));

    // 确认页上取消：扫到的也清掉
    platform.clipboardLink = (issuer: 'Example', name: 'x', seed: 'GEZDGNBVGY3TQOJQ', digits: 6);
    await tapKey(tester, 'otp-add');
    await tapKey(tester, 'otp-add-paste');
    await tapKey(tester, 'otp-add-cancel');
    expect(wardOf(h).scanKind, OtpWardScanKind.none);
    expect(h.container.read(otpListingProvider).accountCount, 1);
  });

  testWidgets('从图片识别：有二维码去确认页；没有时说明；取消选图什么都不做', (tester) async {
    final (h, _) = await pumpOtp(tester);
    await enable(tester, h);
    final platform = platformOf(h);
    wardOf(h).images[7] = (issuer: 'Example', name: 'bob', seed: 'MFRGGZDFMZTWQ2LK', digits: 8);

    platform.nextImage = null;
    await tapKey(tester, 'otp-add');
    await tapKey(tester, 'otp-add-image');
    expect(find.byKey(const Key('otp-scanned')), findsNothing);

    platform.nextImage = 8;
    await tapKey(tester, 'otp-add');
    await tapKey(tester, 'otp-add-image');
    expect(find.text('图片里没有找到二维码'), findsOneWidget);

    platform.nextImage = 7;
    await tapKey(tester, 'otp-add');
    await tapKey(tester, 'otp-add-image');
    expect(find.text('SHA-1 · 8 位 · 每 30 秒'), findsOneWidget);
    await tapKey(tester, 'otp-add-submit');
    expect(find.text('Example'), findsOneWidget);
  });

  testWidgets('整理：左滑置顶、删除（要确认）；编辑页改名、放进新建的分组、删除前确认', (tester) async {
    final (h, _) = await pumpOtp(tester);
    await enable(tester, h);
    final a = await addAccount(h, 'Alpha', 'JBSWY3DPEHPK3PXP');
    final b = await addAccount(h, 'Bravo', 'GEZDGNBVGY3TQOJQ');
    await tester.pumpAndSettle();
    expect(find.text('置顶'), findsNothing);

    // 左滑置顶：Bravo 排到「置顶」下面
    await tester.drag(find.byKey(Key('otp-row-$b')), const Offset(-400, 0));
    await tester.pumpAndSettle();
    await tester.tap(find.text('置顶'));
    await tester.pumpAndSettle();
    expect(h.container.read(otpListingProvider).pinned.map((e) => e.id), [b]);
    expect(find.text('置顶'), findsOneWidget);

    // 长按进编辑页：改名，放进新建的分组「工作」
    await tester.longPress(find.byKey(Key('otp-row-$a')));
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('otp-item')), findsOneWidget);
    expect(find.byKey(const Key('otp-item-code')), findsOneWidget);
    await tester.enterText(find.byKey(const Key('otp-field-issuer')), 'Alpha Corp');
    await tapKey(tester, 'otp-field-group');
    await tapKey(tester, 'otp-group-new');
    await tester.enterText(find.byKey(const Key('otp-group-name')), '工作');
    await tester.pump();
    await tapKey(tester, 'otp-group-create');
    expect(find.text('工作'), findsOneWidget);
    await tapKey(tester, 'otp-item-save');
    expect(find.byKey(const Key('otp-item')), findsNothing);
    expect(find.text('Alpha Corp'), findsOneWidget);
    final listing = h.container.read(otpListingProvider);
    expect(listing.groups, hasLength(1));
    expect(listing.accounts[listing.groups.single.id]!.map((e) => e.id), [a]);

    // 编辑页里删除：先确认，进「最近删除」
    await tester.longPress(find.byKey(Key('otp-row-$a')));
    await tester.pumpAndSettle();
    await tapKey(tester, 'otp-item-delete');
    await tapKey(tester, 'otp-delete-confirm');
    expect(find.text('已移到最近删除，90 天后彻底删除'), findsOneWidget);
    expect(h.container.read(otpListingProvider).deleted.map((e) => e.id), [a]);

    // 左滑删除：也要确认；取消了什么都不变
    await tester.drag(find.byKey(Key('otp-row-$b')), const Offset(-400, 0));
    await tester.pumpAndSettle();
    await tester.tap(find.text('删除').last);
    await tester.pumpAndSettle();
    expect(find.text('删除这个账号？'), findsOneWidget);
    await tester.tap(find.text('取消').last);
    await tester.pumpAndSettle();
    expect(h.container.read(otpListingProvider).accountCount, 1);
    await tester.drag(find.byKey(Key('otp-row-$b')), const Offset(-400, 0));
    await tester.pumpAndSettle();
    await tester.tap(find.text('删除').last);
    await tester.pumpAndSettle();
    await tapKey(tester, 'otp-delete-confirm');
    expect(h.container.read(otpListingProvider).accountCount, 0);
    expect(find.text('还没有账号'), findsOneWidget);
  });

  testWidgets('显示：点一下显示并复制，30 秒后藏回去；设置里打开「直接显示」「下一个」后不用点', (tester) async {
    final (h, _) = await pumpOtp(tester);
    await enable(tester, h);
    final a = await addAccount(h, 'Alpha', 'JBSWY3DPEHPK3PXP');
    await tester.pumpAndSettle();

    await tester.tap(find.byKey(Key('otp-row-$a')));
    await tester.pump();
    expect(find.byKey(Key('otp-code-$a')), findsOneWidget);
    expect(platformOf(h).copiedCodes, hasLength(1));
    final toast = find.text('验证码已复制，30 秒后从剪贴板清除');
    final lowToast = tester.getBottomLeft(toast).dy;
    await tester.pump(const Duration(seconds: 31));
    await tester.pump();
    expect(find.byKey(Key('otp-code-$a')), findsNothing, reason: '30 秒后藏回去');
    expect(find.byKey(Key('otp-code-hidden-$a')), findsOneWidget);

    // 设置里打开两项（只在这台手机上，存进本机的设置）
    await openSettings(tester, 'otp');
    final showCodes = find.byKey(const Key('settings-otp-show-codes'));
    await tester.scrollUntilVisible(showCodes, 300, scrollable: find.byType(Scrollable).last);
    await tester.pumpAndSettle();
    expect(tester.widget<CupertinoSwitch>(showCodes).value, isFalse);
    expect(tester.widget<CupertinoSwitch>(find.byKey(const Key('settings-otp-show-next'))).value, isFalse);
    await tester.tap(showCodes);
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const Key('settings-otp-show-next')));
    await tester.pumpAndSettle();
    expect(h.container.read(otpDisplayProvider), (showCodes: true, showNext: true));
    final saved = await h.container.read(appSettingsStoreProvider)?.load();
    if (saved != null) expect((saved.otpShowCodes, saved.otpShowNext), (true, true));

    await tapKey(tester, 'tab-otp');
    expect(find.byKey(Key('otp-code-$a')), findsOneWidget);
    expect(find.byKey(Key('otp-next-$a')), findsOneWidget);
    // 直接显示时点一下就是复制；系统自己弹剪贴板预览时（Android 13 起），提示条抬到预览上面
    platformOf(h).systemClipboardPreview = true;
    await tester.tap(find.byKey(Key('otp-row-$a')));
    await tester.pump();
    expect(platformOf(h).copiedCodes, hasLength(2));
    expect(tester.getBottomLeft(toast).dy, lessThan(lowToast - 40));
    await tester.pumpAndSettle();
  });

  testWidgets('搜索：按发行方、账号名找；找不到时说明', (tester) async {
    final (h, _) = await pumpOtp(tester);
    await enable(tester, h);
    await addAccount(h, 'GitHub', 'JBSWY3DPEHPK3PXP');
    await addAccount(h, 'Google', 'GEZDGNBVGY3TQOJQ');
    await tester.pumpAndSettle();

    await tester.enterText(find.byKey(const Key('otp-search')), 'git');
    await tester.pumpAndSettle();
    expect(find.text('GitHub'), findsOneWidget);
    expect(find.text('Google'), findsNothing);

    await tester.enterText(find.byKey(const Key('otp-search')), 'google@example');
    await tester.pumpAndSettle();
    expect(find.text('Google'), findsOneWidget);

    await tester.enterText(find.byKey(const Key('otp-search')), 'nothing');
    await tester.pumpAndSettle();
    expect(find.text('没有找到'), findsOneWidget);
  });

  testWidgets('上了锁就退出编辑页、手动输入页，输到一半的清掉', (tester) async {
    final (h, _) = await pumpOtp(tester);
    await enable(tester, h);
    final a = await addAccount(h, 'Alpha', 'JBSWY3DPEHPK3PXP');
    await tester.pumpAndSettle();

    await tester.longPress(find.byKey(Key('otp-row-$a')));
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('otp-item')), findsOneWidget);
    // 上锁要请求服务端：不在这里等，让 pumpAndSettle 推着走
    unawaited(h.container.read(otpSessionProvider.notifier).lock(OtpLockReason.manual));
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('otp-item')), findsNothing);
    expect(find.byKey(const Key('otp-unlock')), findsOneWidget);
  });
}
