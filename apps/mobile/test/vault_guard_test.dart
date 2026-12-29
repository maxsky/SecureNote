// M11 阶段 7：私密页面的保护（docs/15-mobile-client.md 第 6.2、6.3 节）。截屏保护和无障碍敏感跟着私密页面、离开前台时
// 盖一层、息屏立即上锁、截屏前先询问、进入前检查无障碍服务（可信的读屏、普通的服务要再验证、冒充的不给「继续」）、
// 私密笔记本里的输入框关掉输入法的个性化学习。窗口和无障碍服务的平台是假的（support/fake_guard.dart）；
// 加解密、服务端核对二级密码的规则是真的（support/fake_vault.dart，派生换成快的）。
import 'dart:async';

import 'package:cupertino_ui/cupertino_ui.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:securenote/core/platform/device_auth.dart';
import 'package:securenote/data/settings/app_settings.dart';
import 'package:securenote/domain/vault/a11y_gate.dart';
import 'package:securenote/domain/vault/private_window.dart';
import 'package:securenote/domain/vault/vault_session.dart';
import 'package:sn_crypto/sn_crypto.dart';

import 'support/app_harness.dart';
import 'support/fake_guard.dart';
import 'support/fake_vault.dart';
import 'support/library_helpers.dart';

const vaultFolderId = '0192f3a4-0000-7000-8000-0000000c00f1';
const vaultNoteId = '0192f3a4-0000-7000-8000-0000000c000a';
const vaultPassword = 'vault pass 123';

void main() {
  late SnCrypto crypto;

  setUpAll(() async {
    crypto = await SnCrypto.init();
  });

  /// 登录着的实例，Web 上建好了私密笔记本（一个文件夹、一篇笔记）
  Future<(Harness, VaultServer)> pumpVault(WidgetTester tester, {AppSettings settings = const AppSettings()}) async {
    late VaultServer vault;
    final h = await pumpLoggedIn(
      tester,
      crypto: crypto,
      settings: settings,
      prepare: (h) async {
        vault = VaultServer(h.server, crypto);
        await vault.seed(password: vaultPassword);
        vault.webFolder(vaultFolderId, '日记');
        vault.webNote(vaultNoteId, title: '体检报告', markdown: '血压正常', folderId: vaultFolderId);
      },
    );
    return (h, vault);
  }

  Future<void> unlock(WidgetTester tester) async {
    await openVault(tester);
    // 二级密码框（SecretField）不参与自动填充
    expect(
      tester
          .widget<CupertinoTextField>(
            find.descendant(of: find.byKey(const Key('vault-password')), matching: find.byType(CupertinoTextField)),
          )
          .autofillHints,
      isNull,
    );
    await tester.enterText(find.byKey(const Key('vault-password')), vaultPassword);
    await tapKey(tester, 'vault-unlock-submit');
    expect(find.byKey(const Key('vault-banner')), findsOneWidget);
  }

  /// 让路由的变化、去掉保护前的等待都走完
  Future<void> settle(WidgetTester tester) async {
    await tester.pump(const Duration(seconds: 1));
    await tester.pumpAndSettle();
  }

  void lifecycle(WidgetTester tester, List<AppLifecycleState> states) {
    for (final state in states) {
      tester.binding.handleAppLifecycleStateChanged(state);
    }
  }

  Finder prompt() => find.byKey(const Key('vault-a11y-prompt'));

  testWidgets('截屏保护和无障碍敏感跟着私密页面：进私密笔记本就打开，私密笔记页上开着，回到首页稍后关掉；首页上没有', (tester) async {
    final (h, _) = await pumpVault(tester);
    await settle(tester);
    expect(h.window.secure, isFalse);
    expect(h.a11y.sensitive, isFalse);

    await openVault(tester);
    await settle(tester);
    expect(h.window.secure, isTrue, reason: '解锁页也是私密页面');
    expect(h.a11y.sensitive, isTrue);
    await tester.enterText(find.byKey(const Key('vault-password')), vaultPassword);
    await tapKey(tester, 'vault-unlock-submit');
    await tapKey(tester, 'folder-$vaultFolderId');
    await tapKey(tester, 'note-$vaultNoteId');
    await settle(tester);
    expect(h.window.secure, isTrue);
    await back(tester);
    await back(tester);

    // 点「笔记」回到首页：退场的动画里还保护着，稍后才去掉
    await tester.tap(find.byKey(const Key('tab-notes')));
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 100));
    expect(h.window.secure, isTrue);
    await settle(tester);
    expect(h.window.secure, isFalse);
    expect(h.a11y.sensitive, isFalse);
    // 解锁着也不影响别的页面
    expect(h.window.secureCalls.where((on) => on), hasLength(1));

    // 从首页点进去、按返回出来：一样
    await tapKey(tester, 'library-vault');
    await settle(tester);
    expect(h.window.secure, isTrue);
    await back(tester);
    await settle(tester);
    expect(h.window.secure, isFalse);
    expect(h.a11y.sensitive, isFalse);

    // 设置里的修改二级密码也是私密页面（设置页本身不是）
    await openSettings(tester, 'security');
    await settle(tester);
    expect(h.window.secure, isFalse);
    await scrollAndTap(tester, 'settings-vault-password');
    await settle(tester);
    expect(h.window.secure, isTrue);
    expect(h.a11y.sensitive, isTrue);
    await back(tester);
    await settle(tester);
    expect(h.window.secure, isFalse);
  });

  testWidgets('离开前台：私密页面盖一层（拉下通知栏这类 inactive 也盖），回来揭开；普通页面不盖；App 自己打开的指纹框开着时到 inactive 不盖', (tester) async {
    final (h, _) = await pumpVault(tester);
    await settle(tester);
    lifecycle(tester, [AppLifecycleState.inactive]);
    await tester.pump();
    expect(find.byKey(const Key('vault-cover')), findsNothing);
    lifecycle(tester, [AppLifecycleState.resumed]);
    await tester.pump();

    await unlock(tester);
    lifecycle(tester, [AppLifecycleState.inactive]);
    await tester.pump();
    expect(find.byKey(const Key('vault-cover')), findsOneWidget);
    lifecycle(tester, [AppLifecycleState.hidden]);
    await tester.pump(const Duration(seconds: 10));
    lifecycle(tester, [AppLifecycleState.inactive, AppLifecycleState.resumed]);
    // 回来时先做完上锁的判断再揭开：第一帧还盖着
    await tester.pump();
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('vault-cover')), findsNothing);
    expect(find.text('日记'), findsOneWidget);

    // 截屏的询问里点了允许、指纹框开着（App 自己打开的系统界面）：到 inactive 不盖，到 hidden 照样盖
    final hold = h.auth.hold = Completer<AuthOutcome>();
    h.window.capture();
    await tester.pumpAndSettle();
    await tapKey(tester, 'screenshot-allow-once');
    lifecycle(tester, [AppLifecycleState.inactive]);
    await tester.pump();
    expect(find.byKey(const Key('vault-cover')), findsNothing);
    // 到了 hidden 不再画新的帧（所以要在 inactive 时就盖）：看状态，回来的第一帧是盖着的
    lifecycle(tester, [AppLifecycleState.hidden]);
    await tester.pump();
    expect(h.container.read(privateWindowProvider).covered, isTrue);
    lifecycle(tester, [AppLifecycleState.inactive, AppLifecycleState.resumed]);
    hold.complete(AuthOutcome.canceled);
    h.auth.hold = null;
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('vault-cover')), findsNothing);
    expect(h.window.secure, isTrue);
  });

  testWidgets('息屏立即上锁（离开多久后上锁设成 15 分钟也一样）：回来时遮罩等上锁做完才揭开，解锁页写着原因', (tester) async {
    final (h, vault) = await pumpVault(tester);
    await unlock(tester);
    await tapKey(tester, 'folder-$vaultFolderId');
    await tapKey(tester, 'note-$vaultNoteId');
    lifecycle(tester, [AppLifecycleState.inactive, AppLifecycleState.hidden]);
    h.window.turnScreenOff();
    await tester.pump();
    await tester.pump(const Duration(seconds: 2));
    expect(h.container.read(a11yGateProvider).covering, isFalse);
    lifecycle(tester, [AppLifecycleState.inactive, AppLifecycleState.resumed]);
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('vault-unlock')), findsOneWidget);
    expect(find.text('息屏时已自动上锁。'), findsOneWidget);
    expect(find.byKey(const Key('vault-cover')), findsNothing);
    expect(vault.unlocked, isFalse);

    // 上着锁时息屏：什么都不做。之后解开手机（息屏时本地库关着，解锁后才打开，D44）
    h.window.turnScreenOff();
    h.window.unlockPhone();
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('vault-unlock')), findsOneWidget);

    // 解锁到一半（派生密钥、等服务端）息屏：解开之后马上锁上
    await tester.enterText(find.byKey(const Key('vault-password')), vaultPassword);
    await tester.tap(find.byKey(const Key('vault-unlock-submit')));
    h.window.turnScreenOff();
    h.window.unlockPhone();
    await tester.pumpAndSettle();
    expect(h.container.read(vaultSessionProvider).handle, isNull);
    expect(find.text('息屏时已自动上锁。'), findsOneWidget);
    // 之后照常解锁
    await tester.enterText(find.byKey(const Key('vault-password')), vaultPassword);
    await tapKey(tester, 'vault-unlock-submit');
    expect(find.byKey(const Key('vault-banner')), findsOneWidget);
  });

  testWidgets('截屏前先询问：普通页面上截屏不问；私密页面上截屏，允许一次要先验证，放开期间去掉保护、关掉缩略图，截完一张恢复', (tester) async {
    final (h, _) = await pumpVault(tester);
    await settle(tester);
    h.window.capture();
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('screenshot-ask')), findsNothing);

    await unlock(tester);
    await settle(tester);
    // 截屏的预览让 App 失去焦点：照样盖着（这时进最近任务没有新的生命周期变化），询问画在遮罩上面
    lifecycle(tester, [AppLifecycleState.inactive]);
    await tester.pump();
    expect(find.byKey(const Key('vault-cover')), findsOneWidget);
    h.window.capture();
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('vault-cover')), findsOneWidget);
    expect(find.text('截图为敏感操作，是否允许？').hitTestable(), findsOneWidget);
    lifecycle(tester, [AppLifecycleState.resumed]);
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('vault-cover')), findsNothing);
    expect(find.text('刚才那张截图是黑的，允许之后请再截一次。放开期间录屏也能录到内容。'), findsOneWidget);
    await tapKey(tester, 'screenshot-allow-once');
    expect(h.auth.prompts.last, '允许截屏');
    expect(h.window.secure, isFalse);
    expect(h.window.recentsScreenshot, isFalse);
    expect(find.text('截屏已允许（一张）'), findsOneWidget);

    // 放开期间失去焦点不盖（连着截时不能截到遮罩）
    lifecycle(tester, [AppLifecycleState.inactive]);
    await tester.pump();
    expect(find.byKey(const Key('vault-cover')), findsNothing);
    // 截了一张：恢复保护，截屏的预览还开着（inactive）就马上盖上
    h.window.capture();
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('vault-cover')), findsOneWidget);
    lifecycle(tester, [AppLifecycleState.resumed]);
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('vault-cover')), findsNothing);
    expect(h.window.secure, isTrue);
    expect(h.window.recentsScreenshot, isTrue);
    expect(find.byKey(const Key('screenshot-allowed')), findsNothing);
    expect(find.byKey(const Key('screenshot-ask')), findsNothing);

    // 允许一次最长 1 分钟
    h.window.capture();
    await tester.pumpAndSettle();
    await tapKey(tester, 'screenshot-allow-once');
    expect(h.window.secure, isFalse);
    await tester.pump(const Duration(seconds: 61));
    await tester.pumpAndSettle();
    expect(h.window.secure, isTrue);

    // 取消、验证时取消：不放开
    h.window.capture();
    await tester.pumpAndSettle();
    await tapKey(tester, 'screenshot-cancel');
    h.window.capture();
    await tester.pumpAndSettle();
    h.auth.outcomes.add(AuthOutcome.canceled);
    await tapKey(tester, 'screenshot-allow-five');
    expect(h.window.secure, isTrue);
    expect(find.byKey(const Key('screenshot-allowed')), findsNothing);

    // 手机没有锁屏密码：说明，不放开
    h.auth.secure = false;
    h.window.capture();
    await tester.pumpAndSettle();
    await tapKey(tester, 'screenshot-allow-once');
    expect(find.text('这台手机没有设置锁屏密码，不能放开截屏。'), findsOneWidget);
    expect(h.window.secure, isTrue);
  });

  testWidgets('允许 5 分钟：条上显示还剩多久，期间截屏不再问；可以提前结束；上锁时立刻结束', (tester) async {
    final (h, _) = await pumpVault(tester);
    await unlock(tester);
    await settle(tester);
    h.window.capture();
    await tester.pumpAndSettle();
    await tapKey(tester, 'screenshot-allow-five');
    expect(find.text('截屏已允许 5:00'), findsOneWidget);
    await tester.pump(const Duration(minutes: 1));
    expect(find.text('截屏已允许 4:00'), findsOneWidget);
    h.window.capture();
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('screenshot-ask')), findsNothing);
    expect(h.window.secure, isFalse);
    await tapKey(tester, 'screenshot-end');
    expect(h.window.secure, isTrue);
    expect(find.byKey(const Key('screenshot-allowed')), findsNothing);

    h.window.capture();
    await tester.pumpAndSettle();
    await tapKey(tester, 'screenshot-allow-five');
    expect(h.window.secure, isFalse);
    await tapKey(tester, 'vault-lock');
    expect(find.byKey(const Key('vault-unlock')), findsOneWidget);
    expect(h.window.secure, isTrue);
    expect(h.window.recentsScreenshot, isTrue);
    expect(h.container.read(privateWindowProvider).allowance, isNull);

    // 5 分钟到了也结束
    await unlock(tester);
    h.window.capture();
    await tester.pumpAndSettle();
    await tapKey(tester, 'screenshot-allow-five');
    await tester.pump(const Duration(minutes: 5, seconds: 1));
    await tester.pumpAndSettle();
    expect(h.window.secure, isTrue);
  });

  testWidgets('无障碍：没有服务时不问；只开着可信的读屏时问一次，「继续」不用验证，解锁页上写着；回首页再进来不再问，上锁之后再进来又问', (tester) async {
    final (h, _) = await pumpVault(tester);
    await openVault(tester);
    expect(prompt(), findsNothing);
    expect(find.byKey(const Key('vault-a11y-warning')), findsNothing);
    await tapKey(tester, 'tab-notes');

    h.a11y.set([talkBack]);
    await tester.pumpAndSettle();
    await openVault(tester);
    expect(prompt(), findsOneWidget);
    expect(find.text('已开启无障碍服务'), findsOneWidget);
    expect(find.text('· TalkBack（Android 无障碍套件）（声明为辅助工具）'), findsOneWidget);
    // 盖着：下面的解锁页点不到
    expect(find.byKey(const Key('vault-a11y-cover')), findsOneWidget);
    await tapKey(tester, 'vault-a11y-continue');
    expect(h.auth.biometricPrompts, isEmpty);
    expect(prompt(), findsNothing);
    expect(find.text('已开启无障碍服务：TalkBack（Android 无障碍套件）。私密笔记本里的内容可能被它们读到。'), findsOneWidget);
    await tester.enterText(find.byKey(const Key('vault-password')), vaultPassword);
    await tapKey(tester, 'vault-unlock-submit');
    expect(find.byKey(const Key('vault-banner')), findsOneWidget);

    await tapKey(tester, 'tab-notes');
    await openVault(tester);
    expect(prompt(), findsNothing);
    expect(find.text('日记'), findsOneWidget);

    await tapKey(tester, 'vault-lock');
    await tapKey(tester, 'tab-notes');
    await openVault(tester);
    expect(prompt(), findsOneWidget);
  });

  testWidgets('不可信的服务：解锁着时「继续」要再验证指纹（只认指纹，按钮是「改用二级密码」）；改用二级密码，不对时提示，对了进去', (tester) async {
    final (h, vault) = await pumpVault(tester);
    await unlock(tester);
    await tapKey(tester, 'tab-settings');
    h.a11y.set([probe]);
    await tester.pumpAndSettle();
    await tapKey(tester, 'tab-notes');
    expect(prompt(), findsOneWidget);
    expect(find.text('· 探针（普通服务）（无障碍探针）'), findsOneWidget);

    h.auth.biometricOutcomes.add(AuthOutcome.canceled);
    await tapKey(tester, 'vault-a11y-continue');
    final texts = h.auth.biometricPrompts.single;
    expect(texts.title, '验证后进入私密笔记本');
    expect(texts.cancel, '改用二级密码');
    expect(texts.reason, '已开启无障碍服务：探针（普通服务）（无障碍探针）。私密笔记本里的内容可能被它们读到。');
    expect(find.byKey(const Key('vault-a11y-password')), findsOneWidget);
    expect(find.byKey(const Key('vault-a11y-cover')), findsOneWidget);
    // 二级密码框不参与自动填充
    expect(tester.widget<CupertinoTextField>(find.byKey(const Key('vault-a11y-password-field'))).autofillHints, isNull);

    await tester.enterText(find.byKey(const Key('vault-a11y-password-field')), 'wrong password');
    await tapKey(tester, 'vault-a11y-password-submit');
    expect(find.byKey(const Key('vault-a11y-password-error')), findsOneWidget);
    expect(find.byKey(const Key('vault-a11y-cover')), findsOneWidget);
    await tester.enterText(find.byKey(const Key('vault-a11y-password-field')), vaultPassword);
    await tapKey(tester, 'vault-a11y-password-submit');
    expect(find.byKey(const Key('vault-a11y-cover')), findsNothing);
    expect(find.text('日记'), findsOneWidget);
    expect(vault.unlocked, isTrue);
  });

  testWidgets('开着指纹解锁、上着锁时开着服务：问着的时候不自动弹指纹框；「继续」之后才弹，指纹框上也写着开着哪些服务', (tester) async {
    final (h, _) = await pumpVault(tester);
    await unlock(tester);
    await openSettings(tester, 'security');
    await scrollAndTap(tester, 'settings-vault-fingerprint');
    expect(h.vaultKey.prompts, hasLength(1));
    await tapKey(tester, 'tab-notes');
    await tapKey(tester, 'vault-lock');
    await tapKey(tester, 'tab-notes');
    h.a11y.set([probe]);
    await tester.pumpAndSettle();
    await openVault(tester);
    expect(prompt(), findsOneWidget);
    expect(h.vaultKey.prompts, hasLength(1));
    await tapKey(tester, 'vault-a11y-continue');
    expect(h.vaultKey.prompts, hasLength(2));
    expect(h.vaultKey.prompts.last.title, '解锁私密笔记本');
    expect(h.vaultKey.prompts.last.description, '已开启无障碍服务：探针（普通服务）（无障碍探针）。私密笔记本里的内容可能被它们读到。');
    // 锁着时解锁就是验证这一步：没有另外弹只认指纹的框
    expect(h.auth.biometricPrompts, isEmpty);
    expect(find.byKey(const Key('vault-banner')), findsOneWidget);
  });

  testWidgets('冒充辅助工具的服务：不给「继续」；查看这个 App、去关闭打开系统的页面，回来时关掉了就直接进去；取消回到原来的页面', (tester) async {
    final (h, _) = await pumpVault(tester);
    h.a11y.set([impostorTool]);
    await tester.pumpAndSettle();
    await openVault(tester);
    expect(find.byKey(const Key('vault-a11y-impostor')), findsOneWidget);
    expect(find.text('发现可疑的无障碍服务'), findsOneWidget);
    expect(find.byKey(const Key('vault-a11y-continue')), findsNothing);

    // 取消：回到笔记首页
    await tapKey(tester, 'vault-a11y-cancel');
    await settle(tester);
    expect(find.byKey(const Key('vault-a11y-impostor')), findsNothing);
    expect(find.byKey(const Key('library-vault')), findsOneWidget);
    expect(h.window.secure, isFalse);

    // 从设置的「去解锁」进来的：取消也回到笔记首页（回到设置的话「笔记」标签里还开着私密笔记本，切回去又问）
    await openSettings(tester, 'security');
    await scrollAndTap(tester, 'settings-vault-unlock');
    expect(find.byKey(const Key('vault-a11y-impostor')), findsOneWidget);
    await tapKey(tester, 'vault-a11y-cancel');
    await settle(tester);
    expect(find.byKey(const Key('vault-a11y-impostor')), findsNothing);
    expect(find.byKey(const Key('library-vault')), findsOneWidget);
    await tapKey(tester, 'tab-settings');
    await tapKey(tester, 'tab-notes');
    expect(find.byKey(const Key('vault-a11y-impostor')), findsNothing);
    expect(find.byKey(const Key('library-vault')), findsOneWidget);

    // 按返回键也是取消
    await openVault(tester);
    expect(find.byKey(const Key('vault-a11y-impostor')), findsOneWidget);
    await tester.binding.handlePopRoute();
    await settle(tester);
    expect(find.byKey(const Key('vault-a11y-impostor')), findsNothing);

    await openVault(tester);
    await tapKey(tester, 'vault-a11y-details');
    expect(h.a11y.detailsOpened, ['dev.securenote.probe']);
    lifecycle(tester, [AppLifecycleState.inactive, AppLifecycleState.hidden]);
    await tester.pump();
    lifecycle(tester, [AppLifecycleState.inactive, AppLifecycleState.resumed]);
    await tester.pumpAndSettle();
    // 回来时还开着：再问
    expect(find.byKey(const Key('vault-a11y-impostor')), findsOneWidget);

    await tapKey(tester, 'vault-a11y-settings');
    expect(h.a11y.settingsOpened, 1);
    lifecycle(tester, [AppLifecycleState.inactive, AppLifecycleState.hidden]);
    await tester.pump();
    // 在系统设置里关掉了（Android 12 及更早的系统可能没有通知，回到前台时再查）
    h.a11y.set(const [], notify: false);
    lifecycle(tester, [AppLifecycleState.inactive, AppLifecycleState.resumed]);
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('vault-a11y-impostor')), findsNothing);
    expect(find.byKey(const Key('vault-unlock')), findsOneWidget);
    expect(find.byKey(const Key('vault-a11y-warning')), findsNothing);
  });

  testWidgets('私密笔记本开着时又开了服务：先盖住再问，按指纹验证后接着看；关掉再开同一个不问，又开了新的再问', (tester) async {
    final (h, _) = await pumpVault(tester);
    await unlock(tester);
    h.a11y.set([probe]);
    await tester.pumpAndSettle();
    expect(prompt(), findsOneWidget);
    expect(find.text('日记').hitTestable(), findsNothing);
    await tapKey(tester, 'vault-a11y-continue');
    expect(h.auth.biometricPrompts, hasLength(1));
    expect(prompt(), findsNothing);
    expect(find.text('日记'), findsOneWidget);

    h.a11y.set(const []);
    await tester.pumpAndSettle();
    h.a11y.set([probe]);
    await tester.pumpAndSettle();
    expect(prompt(), findsNothing);

    h.a11y.set([probe, talkBack]);
    await tester.pumpAndSettle();
    expect(prompt(), findsOneWidget);
    await tapKey(tester, 'vault-a11y-continue');
    expect(h.auth.biometricPrompts, hasLength(2));
    expect(find.text('日记'), findsOneWidget);

    // 没有录指纹：直接问二级密码
    h.auth.biometrics = false;
    await tapKey(tester, 'vault-lock');
    await tapKey(tester, 'tab-notes');
    await openVault(tester);
    await tapKey(tester, 'vault-a11y-continue');
    // 锁着：解锁就是验证这一步，不另外问
    expect(find.byKey(const Key('vault-a11y-password')), findsNothing);
    expect(find.byKey(const Key('vault-unlock')), findsOneWidget);
    await tester.enterText(find.byKey(const Key('vault-password')), vaultPassword);
    await tapKey(tester, 'vault-unlock-submit');
    // 解锁着又开了冒充的：盖住，不给「继续」
    h.a11y.set([probe, talkBack, impostorTool]);
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('vault-a11y-impostor')), findsOneWidget);
    expect(find.text('日记').hitTestable(), findsNothing);
  });

  testWidgets('私密笔记本里新建文件夹的名称框关掉输入法的个性化学习，普通区的不关', (tester) async {
    await pumpVault(tester);
    await unlock(tester);
    await tapKey(tester, 'library-more');
    await tapKey(tester, 'library-new-folder');
    expect(
      tester.widget<CupertinoTextField>(find.byKey(const Key('name-dialog-field'))).enableIMEPersonalizedLearning,
      isFalse,
    );
    await tester.tap(find.text('取消').last);
    await tester.pumpAndSettle();
    await tapKey(tester, 'tab-notes');
    await tapKey(tester, 'library-more');
    await tapKey(tester, 'library-new-folder');
    expect(
      tester.widget<CupertinoTextField>(find.byKey(const Key('name-dialog-field'))).enableIMEPersonalizedLearning,
      isTrue,
    );
  });

  testWidgets('最近任务里的缩略图：开着应用锁时关掉，没开时留着', (tester) async {
    final (h, _) = await pumpVault(tester, settings: const AppSettings(appLock: true));
    await settle(tester);
    expect(h.window.recentsScreenshot, isFalse);
    expect(h.window.secure, isFalse);
  });

  testWidgets('最近任务里的缩略图：没开应用锁时留着', (tester) async {
    final (h, _) = await pumpVault(tester);
    await settle(tester);
    expect(h.window.recentsScreenshot, isTrue);
  });
}
