// 验证码器（M13 阶段 6，docs/15-mobile-client.md 第 6.9 节）在模拟器上对本机起的实例跑，用真的 OTPWard 和 Keystore：
//   node --import tsx apps/mobile/tool/test-instance.ts --port 8791
//   adb reverse tcp:8791 tcp:8791
//   uv run --no-project python3.13 tool/screens.py --port 8791 --out build/screens/otp -- \
//     flutter test integration_test/otp_test.dart -d emulator-5554 --dart-define=SN_BASE_URL=http://localhost:8791
// 模拟器要设了锁屏密码。录了 1 号手指的（securenote-m9：Android 17，PIN 1111）验证时按手指；只有锁屏密码的加
// --dart-define=SN_PIN=1111 输 PIN（Android 10 是系统另开的输锁屏密码界面，11 起在验证框里）。参数和 applock_test.dart 一样。
//
// 走一遍：
// - 「验证码」标签（实例支持时才有）→ 介绍 → 启用：恢复密钥（逐字画）、复制（30 秒后剪贴板被清空）、自带键盘核对 3 组、
//   验证一次包好根密钥、上传；锁定内存是 16 KiB（VmLck）；
// - 解锁着：用真的 OTPWard 建一条账号（RFC 6238 的种子），同步推上去；
// - 手动上锁（根密钥清零）、验证后解锁：同一把根密钥（算得出同一个验证码），服务端签过挑战；
// - 回桌面立即锁，回来自动弹验证框；
// - 停用（要的话再次验证主密码），移除实例。
// 阶段 7 另外：列表、添加（粘贴、手动）、编辑页、设置；扫码页（问相机权限时 tool/screens.py 在电脑上点「允许」，
// 预览画在原生视图上；模拟器的相机拍不到二维码，扫到之后的流程在部件测试里）。
// 第 5 步：「更多」、调整顺序、分组管理、最近删除、保留天数（调长不验证；调短确认后弹系统验证框，按手指）、同步通知。
// 第 7 步：图标包由本机的实例从上游整包取来（要能上网），App 下载、核对、解开；列表里按发行方配图标，换图标的页面，设置里的「图标」。
import 'dart:convert';
import 'dart:io';

import 'package:drift/drift.dart' show Value;
import 'package:flutter/services.dart';
import 'package:flutter/widgets.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:integration_test/integration_test.dart';
import 'package:otpward/otpward.dart';
import 'package:path_provider/path_provider.dart';
import 'package:securenote/domain/instances/instance_api.dart';
import 'package:securenote/domain/otp/icons/otp_icons.dart';
import 'package:securenote/domain/otp/otp_items.dart';
import 'package:securenote/domain/otp/otp_session.dart';
import 'package:securenote/domain/otp/otp_ward.dart';
import 'package:securenote/domain/sync/sync_controller.dart';
import 'package:securenote/main.dart' as app;
import 'package:sn_store/sn_store.dart';

import 'editor_test.dart' show password, removeInstance, tap;
import 'support/settings_nav.dart';

const baseUrl = String.fromEnvironment('SN_BASE_URL');
const pin = String.fromEnvironment('SN_PIN');
const pinField = String.fromEnvironment('SN_PIN_FIELD');
const package = 'cc.maxsky.securenote';

/// RFC 6238 的 SHA-1 种子，59 秒时 8 位验证码是 94287082
const seed = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';
const itemId = '0193a4b5-c6d7-4e8f-9a0b-1c2d3e4f5a6c';

void log(String line) {
  // ignore: avoid_print
  print(line);
}

Future<void> shot(String name, {bool host = false}) async {
  log('${host ? 'SNHOSTSHOT' : 'SNSHOT'} $name');
  await Future<void>.delayed(const Duration(seconds: 2));
}

AppLifecycleState? get lifecycle => WidgetsBinding.instance.lifecycleState;

/// 回到前台的次数。Android 10 上 App 一回前台就自动弹出系统另开的输锁屏密码界面，前台只停一瞬，轮询看不到，靠这个数
var resumes = 0;

/// 只用计时器等，不 pump（系统的验证框、回桌面时 App 不出帧；帧策略是 fullyLive，界面照样更新）
Future<void> waitFor(
  bool Function() done, {
  required String what,
  Duration timeout = const Duration(seconds: 60),
}) async {
  final deadline = DateTime.now().add(timeout);
  while (DateTime.now().isBefore(deadline)) {
    await Future<void>.delayed(const Duration(milliseconds: 200));
    if (done()) return;
  }
  // 超时：把屏幕上的文字和生命周期打出来、截一张图，看停在哪里（模拟器刚开机时偶尔有一步等满了时间）
  final texts = [for (final element in find.byType(Text).evaluate()) (element.widget as Text).data ?? '']
      .where((text) => text.isNotEmpty)
      .take(24)
      .join(' | ');
  log('SNINFO timed out: $what; lifecycle $lifecycle, resumes $resumes; screen: $texts');
  await shot('timeout-${what.replaceAll(RegExp(r'[^A-Za-z0-9]+'), '-')}');
  fail('timed out: $what');
}

bool present(String key) => find.byKey(Key(key)).evaluate().isNotEmpty;

/// 等系统的验证框盖上来，从电脑上截一张
Future<void> waitForPrompt(String name) async {
  await waitFor(() => lifecycle != AppLifecycleState.resumed, what: 'prompt $name');
  await Future<void>.delayed(const Duration(seconds: 1));
  await shot(name, host: true);
}

/// 按手指或者输 PIN，等验证框关上
Future<void> credential(WidgetTester tester) async {
  if (pin.isEmpty) {
    log('SNFINGER');
  } else {
    if (pinField.isNotEmpty) log('SNTAP ${pinField.replaceAll(',', ' ')}');
    log('SNKEYS $pin');
    log('SNKEY KEYCODE_ENTER');
  }
  await waitFor(() => lifecycle == AppLifecycleState.resumed, what: 'credential accepted');
  await tester.pumpAndSettle();
}

/// 等解锁后的首页。等不到时把会话的状态、生命周期和屏幕上的文字打出来、截一张图，再失败（Android 10 上偶尔
/// 输对了锁屏密码却没解开，要看当时停在哪里）
Future<void> waitUnlocked(ProviderContainer container, String what) async {
  try {
    await waitFor(() => present('otp-home'), what: what);
  } on TestFailure {
    final session = container.read(otpSessionProvider);
    final texts = [for (final element in find.byType(Text).evaluate()) (element.widget as Text).data ?? '']
        .where((text) => text.isNotEmpty)
        .take(20)
        .join(' | ');
    log(
      'SNINFO $what failed: phase ${session.phase.name}, problem ${session.problem?.name}, lifecycle $lifecycle, '
      'resumes $resumes, root ${OtpWard.status().rootLoaded}, screen: $texts',
    );
    await shot('otp-fail-${what.replaceAll(' ', '-')}');
    rethrow;
  }
}

String? vmLck() {
  for (final line in File('/proc/self/status').readAsLinesSync()) {
    if (line.startsWith('VmLck:')) return line.substring(6).trim();
  }
  return null;
}

void main() {
  IntegrationTestWidgetsFlutterBinding.ensureInitialized().framePolicy =
      LiveTestWidgetsFlutterBindingFramePolicy.fullyLive;

  testWidgets('验证码器：启用、同步、上锁、解锁、离开就锁、停用', (tester) async {
    expect(baseUrl, isNotEmpty, reason: 'pass --dart-define=SN_BASE_URL=...');
    final resumed = AppLifecycleListener(onResume: () => resumes++);
    addTearDown(resumed.dispose);
    final temp = await getTemporaryDirectory();
    var queries = 0;

    /// 让 tool/screens.py 在电脑上做一件事（SNHOST），等它写回结果
    Future<Map<String, Object?>> host(String query, [List<String> args = const []]) async {
      final name = 'o${++queries}';
      final file = File('${temp.path}/host/$name.json');
      log('SNHOST $package $name $query ${args.join(' ')}'.trimRight());
      await waitFor(file.existsSync, what: 'host $query (run the test through tool/screens.py)');
      final result = (jsonDecode(file.readAsStringSync()) as Map).cast<String, Object?>();
      file.deleteSync();
      if (result['error'] case final error?) fail('host $query: $error');
      return result;
    }

    await app.main();
    await tester.pumpAndSettle();
    await tester.enterText(find.byKey(const Key('connect-address')), baseUrl);
    await tester.tap(find.byKey(const Key('connect-next')));
    await waitFor(() => present('login-password'), what: 'login');
    // 等登录页滑进来的动画做完：动画里按钮还在屏幕外，点不到
    await tester.pumpAndSettle();
    await tester.enterText(find.byKey(const Key('login-password')), password);
    await tester.tap(find.byKey(const Key('login-submit')));
    // 第一次同步核对 meta 之后才知道实例支持验证码器
    await waitFor(() => present('tab-otp'), what: 'otp tab');
    await tester.pumpAndSettle();
    final container = ProviderScope.containerOf(tester.element(find.byKey(const Key('tabbar'))));

    // ---- 介绍
    await tap(tester, find.byKey(const Key('tab-otp')));
    await waitFor(() => present('otp-intro'), what: 'intro');
    await tester.pumpAndSettle();
    await shot('otp-01-intro');

    // ---- 启用：恢复密钥
    await tap(tester, find.byKey(const Key('otp-enable')));
    await waitFor(() => present('otp-recovery-key'), what: 'recovery key');
    await tester.pumpAndSettle();
    await shot('otp-02-recovery-key');
    final ward = container.read(otpWardProvider);
    final glyphs = ward.recoveryGlyphs();
    final key = [for (var i = 0; i < RecoveryGlyphs.length; i++) RecoveryGlyphs.alphabet[glyphs[i]]];
    glyphs.dispose();
    final text = [for (var g = 0; g < RecoveryGlyphs.groups; g++) key.sublist(g * 5, g * 5 + 5).join()].join('-');

    // 复制：剪贴板里是带短横线的恢复密钥，30 秒后被清空（App 在前台，读得到）
    await tap(tester, find.byKey(const Key('otp-recovery-copy')));
    expect((await Clipboard.getData(Clipboard.kTextPlain))?.text, text);
    final cleared = DateTime.now().add(const Duration(seconds: 45));
    var gone = false;
    while (DateTime.now().isBefore(cleared)) {
      await Future<void>.delayed(const Duration(seconds: 1));
      final data = await Clipboard.getData(Clipboard.kTextPlain);
      if (data?.text == null || data!.text!.isEmpty) {
        gone = true;
        break;
      }
    }
    expect(gone, isTrue, reason: 'the clipboard is cleared about 30 s after copying');
    log('SNINFO clipboard cleared');

    // ---- 核对
    await tap(tester, find.byKey(const Key('otp-enable-next')));
    for (var round = 0; round < 3; round++) {
      final label = find.byWidgetPredicate(
        (w) => w.key is ValueKey<String> && (w.key! as ValueKey<String>).value.startsWith('otp-confirm-group-'),
      );
      final group = int.parse((tester.widget(label).key! as ValueKey<String>).value.split('-').last);
      for (var i = 0; i < 5; i++) {
        await tap(tester, find.byKey(Key('otp-key-${key[group * 5 + i]}')));
        if (round == 0 && i == 1) await shot('otp-03-confirm');
      }
    }
    await waitFor(() => present('otp-enable-finish'), what: 'finish step');
    await tester.pumpAndSettle();
    await shot('otp-04-finish');

    // ---- 包好根密钥（验证一次），上传
    await tester.tap(find.byKey(const Key('otp-enable-finish-submit')));
    await waitForPrompt('otp-05-enable-prompt');
    await credential(tester);
    await waitFor(() => present('otp-home'), what: 'home', timeout: const Duration(seconds: 30));
    await tester.pumpAndSettle();
    await shot('otp-06-home');
    final session = container.read(otpSessionProvider);
    final otpId = session.otpId!;
    expect(session.serverUnlocked, isTrue);
    expect(OtpWard.status().rootLoaded, isTrue);
    expect(vmLck(), '16 kB');
    final api = container.read(instanceApiProvider);
    final status = await api((api) => api.otp.getOtp());
    expect((status.enabled, status.otp?.otpId, status.unlocked), (true, otpId, true));

    // ---- 建一条账号（真的 OTPWard），同步推上去
    for (final unit in seed.codeUnits) {
      OtpWardInput.push(unit);
    }
    final envelope = OtpWardItems.createAccount(
      otpId,
      itemId,
      settings: const OtpWardSettings(digits: 8),
      edits: OtpWardEdits()
        ..issuer('Example')
        ..accountName('alice@example.com'),
      now: DateTime.now().millisecondsSinceEpoch,
    );
    final db = (await container.read(currentStoreProvider.future))!;
    await db.writeOtpItem(itemId, 1, envelope);
    await container.read(syncControllerProvider.notifier).syncNow();
    var row = await db.otpItem(itemId);
    for (var i = 0; i < 50 && (row?.dirty ?? true); i++) {
      await Future<void>.delayed(const Duration(milliseconds: 200));
      row = await db.otpItem(itemId);
    }
    expect((row!.dirty, row.base), (false, 1));
    final changes = await api((api) => api.otp.getOtpChanges(cursor: 0));
    expect(changes.items.single.id, itemId);
    expect(OtpWardItems.code(otpId, itemId, 1, row.envelope, 59).text, '94287082');

    // ---- 阶段 7：列表、添加、编辑（真的 OTPWard）。再加几条：一个分组、一条置顶
    final editor = container.read(otpEditorProvider);
    Future<String> add(String issuer, String name, String seed, {String group = ''}) {
      for (final unit in seed.codeUnits) {
        OtpWardInput.push(unit);
      }
      return editor.addFromInput(issuer: issuer, accountName: name, settings: const OtpWardSettings(), groupId: group);
    }

    final work = await editor.addGroup('工作');
    final github = await add('GitHub', 'alice', 'JBSWY3DPEHPK3PXP', group: work);
    await add('Microsoft', 'alice@example.com', 'MFRGGZDFMZTWQ2LK', group: work);
    await add('Epic Games', 'alice_games', 'GEZDGNBVGY3TQOJQGEZA');
    await editor.update(github, const OtpEdit(pinned: true));
    // 第 7 步：图标。模拟器的网络算不计流量的，解锁时已经开始自动下载；这里再明确要一次（用流量也下），等两个包都到
    for (final (issuer, name, secret) in [
      ('Steam', 'alice_steam', 'JBSWY3DPEHPK3PXQ'),
      ('Riot Games', 'alice#0001', 'JBSWY3DPEHPK3PXR'),
      ('miHoYo', 'alice', 'JBSWY3DPEHPK3PXS'),
      ('Bilibili', 'alice', 'JBSWY3DPEHPK3PXT'),
    ]) {
      await add(issuer, name, secret);
    }
    await container.read(otpIconSyncProvider.notifier).refresh(force: true, wifiOnly: false);
    await waitFor(
      () => container.read(otpIconsProvider).value?.packs.length == 2,
      what: 'icon packs downloaded',
      timeout: const Duration(minutes: 3),
    );
    expect(container.read(otpIconSyncProvider).phase, OtpIconSyncPhase.upToDate);
    // 图标从文件里读、SVG 解析好再拍
    await Future<void>.delayed(const Duration(seconds: 2));
    await tester.pumpAndSettle();
    // 默认不直接显示：点一下那一行才显示
    await shot('otp-10-list');
    await tester.tap(find.byKey(Key('otp-row-$github')));
    await tester.pumpAndSettle();
    expect(find.byKey(Key('otp-code-$github')), findsOneWidget);
    // 复制完才出提示条（要等平台通道回来），再等它淡入完
    await Future<void>.delayed(const Duration(milliseconds: 600));
    await tester.pump();
    await shot('otp-10a-revealed');
    log('SNNIGHT yes');
    await Future<void>.delayed(const Duration(seconds: 2));
    await tester.pumpAndSettle();
    await shot('otp-10b-list-dark');
    log('SNNIGHT no');
    await Future<void>.delayed(const Duration(seconds: 2));
    await tester.pumpAndSettle();

    // 「+」菜单
    await tap(tester, find.byKey(const Key('otp-add')));
    await shot('otp-11-add-menu');
    await tap(tester, find.text('取消').last);

    // 粘贴链接：认出来就清空剪贴板；发行方是 Cloudflare 时提醒
    await Clipboard.setData(
      const ClipboardData(
        text: 'otpauth://totp/Cloudflare:ops%40example.com?secret=KRSXG5CTMVRXEZLUKN2XAZLB&issuer=Cloudflare',
      ),
    );
    await tap(tester, find.byKey(const Key('otp-add')));
    await tap(tester, find.byKey(const Key('otp-add-paste')));
    await waitFor(() => present('otp-scanned'), what: 'scanned page');
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('otp-cloudflare')), findsOneWidget);
    expect((await Clipboard.getData(Clipboard.kTextPlain))?.text ?? '', isEmpty, reason: 'the pasted link is cleared');
    await shot('otp-12-scanned');
    await tap(tester, find.byKey(const Key('otp-add-submit')));
    await waitFor(() => !present('otp-scanned'), what: 'added from the clipboard');

    // 手动输入：自带键盘
    await tap(tester, find.byKey(const Key('otp-add')));
    await tap(tester, find.byKey(const Key('otp-add-manual')));
    await tester.enterText(find.byKey(const Key('otp-field-issuer')), 'Dropbox');
    await tester.enterText(find.byKey(const Key('otp-field-account')), 'alice@example.com');
    // 系统键盘弹出、页面跟着缩的动画做完再点密钥那一格（点早了会点空）；点空了再点一次
    await Future<void>.delayed(const Duration(seconds: 1));
    await tester.pumpAndSettle();
    await tap(tester, find.byKey(const Key('otp-field-secret')));
    if (!present('otp-key-N')) await tap(tester, find.byKey(const Key('otp-field-secret')));
    await waitFor(() => present('otp-key-N'), what: 'in-app keyboard');
    await tester.pumpAndSettle();
    for (final char in 'NB2HI4DTHIXS6ZDP'.split('')) {
      await tester.tap(find.byKey(Key('otp-key-$char')));
      await tester.pump();
    }
    await tester.pumpAndSettle();
    await shot('otp-13-manual');
    await tap(tester, find.byKey(const Key('otp-add-submit')));
    await waitFor(() => !present('otp-manual'), what: 'added by hand');
    await tester.pumpAndSettle();

    // 编辑页（长按进来）
    await tester.longPress(find.byKey(Key('otp-row-$github')));
    await tester.pumpAndSettle();
    await shot('otp-14-item');
    // 第 7 步：换图标。按发行方找到的在前，下面是两个包的全部
    await tap(tester, find.byKey(const Key('otp-field-icon')));
    await Future<void>.delayed(const Duration(seconds: 2));
    await tester.pumpAndSettle();
    await shot('otp-26-icon-picker');
    await tester.enterText(find.byKey(const Key('otp-icon-search')), 'game');
    await Future<void>.delayed(const Duration(seconds: 2));
    await tester.pumpAndSettle();
    await shot('otp-27-icon-search');
    Navigator.of(tester.element(find.byKey(const Key('otp-icon-picker')))).pop();
    await tester.pumpAndSettle();
    Navigator.of(tester.element(find.byKey(const Key('otp-item')))).pop();
    await tester.pumpAndSettle();

    // 左滑
    await tester.drag(find.byKey(Key('otp-row-$itemId')), const Offset(-400, 0));
    await tester.pumpAndSettle();
    await shot('otp-15-swipe');
    await tester.drag(find.byKey(Key('otp-row-$itemId')), const Offset(400, 0));
    await tester.pumpAndSettle();

    // ---- 第 5 步：整理。先删一条进「最近删除」，放一条同步通知
    final epic = container.read(otpListingProvider).accounts['']!.firstWhere((e) => e.id != itemId).id;
    await editor.delete(epic);
    await db
        .into(db.syncNotices)
        .insert(
          SyncNoticesCompanion.insert(
            kind: OtpNoticeKind.keptAfterDelete,
            entity: const Value(otpEntity),
            scope: const Value(otpScope),
            entityId: Value(github),
            title: '',
            createdAt: DateTime.now().millisecondsSinceEpoch,
          ),
        );
    // 通知、删掉的那一条是从本地库的流里来的：等界面跟上再拍
    await waitFor(() => present('otp-notices') && !present('otp-row-$epic'), what: 'notice shown');
    await tester.pumpAndSettle();
    await shot('otp-18-notice');
    await tap(tester, find.byKey(const Key('otp-more')));
    await shot('otp-19-more');
    await tap(tester, find.byKey(const Key('otp-reorder-start')));
    await shot('otp-20-reorder');
    await tap(tester, find.byKey(const Key('otp-reorder-done')));
    await tap(tester, find.byKey(const Key('otp-more')));
    await tap(tester, find.byKey(const Key('otp-manage-groups')));
    await shot('otp-21-groups');
    Navigator.of(tester.element(find.byKey(const Key('otp-groups-page')))).pop();
    await tester.pumpAndSettle();
    await tap(tester, find.byKey(const Key('otp-more')));
    await tap(tester, find.byKey(const Key('otp-recently-deleted')));
    await shot('otp-22-deleted');
    // 保留天数：调长不验证；调短先确认，再弹系统验证框
    await tap(tester, find.byKey(const Key('otp-change-retention')));
    await tester.enterText(find.byKey(const Key('otp-retention-days')), '365');
    await tester.pumpAndSettle();
    await shot('otp-23-retention');
    await tap(tester, find.byKey(const Key('otp-retention-save')));
    await waitFor(() => container.read(otpListingProvider).retentionDays == 365, what: 'retention 365');
    await tap(tester, find.byKey(const Key('otp-change-retention')));
    await tester.enterText(find.byKey(const Key('otp-retention-days')), '30');
    await tester.pumpAndSettle();
    await tap(tester, find.byKey(const Key('otp-retention-save')));
    // 输天数的对话框关上之后才弹确认：等它出来、动画做完
    await waitFor(() => present('otp-retention-shorten'), what: 'shorten dialog');
    await Future<void>.delayed(const Duration(milliseconds: 500));
    await tester.pumpAndSettle();
    await shot('otp-24-shorten');
    await tester.tap(find.byKey(const Key('otp-retention-shorten-confirm')));
    await waitForPrompt('otp-25-shorten-verify');
    await credential(tester);
    await waitFor(() => container.read(otpListingProvider).retentionDays == 30, what: 'retention 30');
    expect(container.read(otpSessionProvider).phase, OtpPhase.unlocked, reason: 'the prompt does not lock');
    await tester.pumpAndSettle();
    Navigator.of(tester.element(find.byKey(const Key('otp-deleted-page')))).pop();
    await tester.pumpAndSettle();

    // 设置 · 验证码器
    await openSettings(tester, 'otp');
    final showCodes = find.byKey(const Key('settings-otp-show-codes'));
    await tester.scrollUntilVisible(showCodes, 300, scrollable: find.byType(Scrollable).last);
    await Scrollable.ensureVisible(tester.element(showCodes), alignment: 0.4);
    await tester.pumpAndSettle();
    await shot('otp-16-settings');
    final retention = find.byKey(const Key('settings-otp-retention'));
    await tester.scrollUntilVisible(retention, 300, scrollable: find.byType(Scrollable).last);
    await Scrollable.ensureVisible(tester.element(retention), alignment: 0.4);
    await tester.pumpAndSettle();
    await shot('otp-16b-settings-retention');
    await tap(tester, find.byKey(const Key('settings-otp-icons-entry')));
    await shot('otp-28-settings-icons');
    Navigator.of(tester.element(find.byKey(const Key('settings-otp-icons')))).pop();
    await tester.pumpAndSettle();
    await tap(tester, find.byKey(const Key('tab-otp')));

    // 扫码：第一次问相机权限（权限框开着时不算离开，不上锁）；预览画在原生视图上
    await tap(tester, find.byKey(const Key('otp-add')));
    await tap(tester, find.byKey(const Key('otp-add-scan')));
    expect((await host('permission-allow', ['camera']))['found'], isTrue, reason: 'the camera permission is asked');
    await waitFor(() => present('otp-scan-hint'), what: 'camera opened');
    expect(container.read(otpSessionProvider).phase, OtpPhase.unlocked);
    await Future<void>.delayed(const Duration(seconds: 2));
    await tester.pumpAndSettle();
    await shot('otp-17-scan');
    // 模拟器的相机没有闪光灯，没有手电筒按钮
    if (present('otp-scan-torch')) await tap(tester, find.byKey(const Key('otp-scan-torch')));
    await tap(tester, find.byKey(const Key('otp-scan-close')));
    await waitFor(() => present('otp-home'), what: 'scanner closed');

    // ---- 手动上锁：根密钥清零
    await tap(tester, find.byKey(const Key('otp-lock')));
    await waitFor(() => present('otp-unlock'), what: 'locked');
    expect(OtpWard.status().rootLoaded, isFalse);
    expect(() => OtpWardItems.code(otpId, itemId, 1, row!.envelope, 59), throwsA(isA<OtpWardException>()));
    await tester.pumpAndSettle();
    await shot('otp-07-locked');

    // ---- 解锁：Keystore 解开的是同一把根密钥
    await tester.tap(find.byKey(const Key('otp-unlock-submit')));
    await waitForPrompt('otp-08-unlock-prompt');
    await credential(tester);
    await waitUnlocked(container, 'unlocked');
    expect(OtpWardItems.code(otpId, itemId, 1, row.envelope, 59).text, '94287082');
    await waitFor(() => container.read(otpSessionProvider).serverUnlocked, what: 'server unlocked');

    // ---- 回桌面：立即锁；回来自动弹验证框
    log('SNKEY KEYCODE_HOME');
    await waitFor(() => lifecycle != AppLifecycleState.resumed, what: 'home');
    // 到后台（hidden）比失去焦点晚一点，模拟器慢时可能过了 2 秒才到：等它锁上，最多 10 秒
    await waitFor(() => !OtpWard.status().rootLoaded, what: 'locked on leaving', timeout: const Duration(seconds: 10));
    final before = resumes;
    log('SNFRONT $package');
    await waitFor(() => resumes > before, what: 'front');
    await waitForPrompt('otp-09-auto-prompt');
    await credential(tester);
    await waitUnlocked(container, 'unlocked again');
    await tester.pumpAndSettle();

    // ---- 停用：服务端和本机的都删掉
    await tap(tester, find.byKey(const Key('otp-more')));
    await tap(tester, find.byKey(const Key('otp-disable')));
    await tap(tester, find.byKey(const Key('otp-disable-confirm')));
    await waitFor(() => present('reauth-dialog') || present('otp-intro'), what: 'disable');
    if (present('reauth-dialog')) {
      await tester.enterText(find.byKey(const Key('reauth-password')), password);
      await tap(tester, find.byKey(const Key('reauth-submit')));
      await waitFor(() => present('otp-intro'), what: 'disabled');
    }
    expect((await api((api) => api.otp.getOtp())).enabled, isFalse);
    expect(await db.otpItemList(), isEmpty);
    await tester.pumpAndSettle();
    await tap(tester, find.byKey(const Key('tab-notes')));
    await removeInstance(tester);
  });
}
