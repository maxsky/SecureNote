// 新旧版本兼容的冒烟测试（M12 阶段 3，docs/17-testing.md 第 10 节），由 tool/compat.py 跑：它起某个版本的实例，
// 把这个文件拷进某个版本的 App 一起构建（旧版本在临时的工作树里），经 tool/screens.py 截图、让电脑上的「Web」造数据：
//   uv run --no-project python3.13 tool/compat.py [--server-ref <版本>] [--app-ref <版本>] [--expect ...]
// 所以这里只用各个版本都有的东西：App 的入口、界面上的 key 和提示文字、tool/screens.py 的标记（SNSHOT、SNWEB），
// 不引用 App 内部的代码。改这个文件时，要能和基准版本（docs/17-testing.md 第 10 节）的 App 一起编译。
//
// SN_COMPAT_EXPECT 说这一轮应该看到什么：
//   works           连接、登录；「Web」在普通区写的那篇同步下来，摘要是它的正文，打开能看；新建一个文件夹，推到服务端；
//                   私密笔记本用二级密码解锁，「Web」写的两篇同步下来、摘要解开了，打开带图的那篇
//   server-too-old  连接时提示先更新实例，不出现登录页
//   app-too-old     连接时提示先更新 App，不出现登录页
// 界面语言跟系统，提示按中英文两种文字找。
import 'dart:convert';
import 'dart:io';

import 'package:cupertino_ui/cupertino_ui.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:integration_test/integration_test.dart';
import 'package:path_provider/path_provider.dart';
import 'package:securenote/main.dart' as app;

const baseUrl = String.fromEnvironment('SN_BASE_URL');
const expectation = String.fromEnvironment('SN_COMPAT_EXPECT', defaultValue: 'works');
const package = 'cc.maxsky.securenote';

/// 和 tool/test-password.ts 的 TEST_PASSWORD 一致
const password = 'correct horse battery staple 中文口令';

/// 连接页上两种「版本不对」的提示里不变的那部分（中文、英文）
final serverTooOld = RegExp('实例的版本太旧|instance is too old');
final appTooOld = RegExp('需要更新版本的 App|needs a newer version of the app');

void log(String line) {
  // ignore: avoid_print
  print(line);
}

bool present(Finder finder) => finder.evaluate().isNotEmpty;

Finder byKey(String key) => find.byKey(Key(key));

/// 从首页进「最新」：放进文件夹的笔记不在首页上，那里列着全部。首页上没有这一行的版本不用进。
/// 返回进去了没有
Future<bool> openRecent(WidgetTester tester) async {
  if (!present(byKey('library-recent'))) return false;
  // 登录后首页是滑进来的，转场没走完时这一行还在屏幕外
  await settle(tester);
  await tap(tester, byKey('library-recent'));
  return true;
}

/// 一直 pump，直到条件成立
Future<void> pumpUntil(
  WidgetTester tester,
  bool Function() done, {
  required String what,
  Duration timeout = const Duration(seconds: 90),
}) async {
  final deadline = DateTime.now().add(timeout);
  while (DateTime.now().isBefore(deadline)) {
    await tester.pump(const Duration(milliseconds: 200));
    if (done()) return;
  }
  fail('timed out: $what');
}

/// 让转场动画走完。不用 pumpAndSettle：同步时的转圈一直在动，等不到「静止」
Future<void> settle(WidgetTester tester) async {
  for (var i = 0; i < 8; i++) {
    await tester.pump(const Duration(milliseconds: 150));
  }
}

Future<void> tap(WidgetTester tester, Finder finder) async {
  await tester.tap(finder);
  await settle(tester);
}

/// 截一张图：打印标记，等 tool/screens.py 截完
Future<void> shot(WidgetTester tester, String name) async {
  await settle(tester);
  log('SNSHOT $name');
  await Future<void>.delayed(const Duration(seconds: 2));
}

/// 让电脑上的「Web」（tool/web-actor.ts）做一件事，读它写回来的结果，读完就删
Future<Map<String, Object?>> web(String command) async {
  final file = File('${(await getTemporaryDirectory()).path}/web/$command.json');
  if (file.existsSync()) file.deleteSync();
  log('SNWEB $package $command');
  final deadline = DateTime.now().add(const Duration(minutes: 3));
  while (!file.existsSync()) {
    if (DateTime.now().isAfter(deadline)) fail('web $command: no answer (run the test through tool/compat.py)');
    await Future<void>.delayed(const Duration(milliseconds: 250));
  }
  final result = (jsonDecode(file.readAsStringSync()) as Map).cast<String, Object?>();
  file.deleteSync();
  if (result['error'] case final error?) fail('web-actor $command: $error');
  return result;
}

Map<String, Object?> mapOf(Object? value) => (value! as Map).cast<String, Object?>();

/// 打开 App，在连接页填上实例的地址，点「下一步」
Future<void> connect(WidgetTester tester) async {
  await app.main();
  await pumpUntil(tester, () => present(byKey('connect-address')), what: 'the connect page');
  await tester.enterText(byKey('connect-address'), baseUrl);
  await tester.tap(byKey('connect-next'));
}

/// 连接时提示版本不对：一直不出现登录页
Future<void> refused(WidgetTester tester, RegExp message, String name) async {
  await connect(tester);
  await pumpUntil(tester, () => present(find.textContaining(message)), what: 'the message for $name');
  // 再等一会儿，确认不会接着走到登录页
  final until = DateTime.now().add(const Duration(seconds: 3));
  while (DateTime.now().isBefore(until)) {
    await tester.pump(const Duration(milliseconds: 200));
    expect(present(byKey('login-password')), isFalse, reason: 'no login page when $name');
  }
  await shot(tester, 'compat-$name');
}

Future<void> works(WidgetTester tester) async {
  final seed = await web('compat-seed');
  final note = mapOf(seed['note']);
  final vault = mapOf(seed['vault']);
  final vaultFolder = mapOf(vault['folder']);
  final [checkup, card] = [for (final item in vault['notes']! as List) mapOf(item)];

  // ---- 连接、登录
  await connect(tester);
  await pumpUntil(tester, () => present(byKey('login-password')), what: 'the login page');
  await shot(tester, 'compat-1-login');
  await tester.enterText(byKey('login-password'), password);
  await tester.tap(byKey('login-submit'));

  // ---- 普通区：「Web」写的那篇同步下来，摘要是它的正文；打开
  final row = byKey('note-${note['id']}');
  final text = note['text']! as String;
  await pumpUntil(
    tester,
    () => present(row) || present(byKey('library-recent')),
    what: 'the library',
    timeout: const Duration(minutes: 2),
  );
  final inRecent = await openRecent(tester);
  await pumpUntil(
    tester,
    () => present(find.descendant(of: row, matching: find.textContaining(text))),
    what: 'the note written on the web',
    timeout: const Duration(minutes: 2),
  );
  await shot(tester, 'compat-2-library');
  await tap(tester, row);
  await pumpUntil(tester, () => present(byKey('note-webview')), what: 'the note page');
  await Future<void>.delayed(const Duration(seconds: 3));
  await shot(tester, 'compat-3-note');
  await tap(tester, find.byType(CupertinoNavigationBarBackButton).last);
  if (inRecent) await tap(tester, find.byType(CupertinoNavigationBarBackButton).last);

  // ---- 新建一个文件夹，推到服务端（电脑上的「Web」读得到）
  final folderName = '手机建的 ${DateTime.now().millisecondsSinceEpoch}';
  await tap(tester, byKey('library-more'));
  await tap(tester, byKey('library-new-folder'));
  await tester.enterText(byKey('name-dialog-field'), folderName);
  await tap(tester, byKey('name-dialog-confirm'));
  final pushedBy = DateTime.now().add(const Duration(minutes: 1));
  while (true) {
    final folders = [for (final folder in (await web('dump'))['folders']! as List) mapOf(folder)['name']];
    if (folders.contains(folderName)) break;
    if (DateTime.now().isAfter(pushedBy)) fail('the folder made on the phone never reached the server');
    await tester.pump(const Duration(seconds: 3));
  }
  await shot(tester, 'compat-4-folder');

  // ---- 私密笔记本：二级密码解锁，「Web」写的两篇同步下来、摘要解开了；打开带图的那篇
  // 入口在笔记首页导航栏左边的盾牌（D53）；更早的 App 底部有「私密」标签
  if (present(byKey('tab-vault'))) {
    await tap(tester, byKey('tab-vault'));
  } else {
    await tester.scrollUntilVisible(byKey('library-vault'), 200, scrollable: find.byType(Scrollable).first);
    await tap(tester, byKey('library-vault'));
  }
  await pumpUntil(tester, () => present(byKey('vault-password')), what: 'the vault unlock page');
  await tester.enterText(byKey('vault-password'), vault['vault_password']! as String);
  FocusManager.instance.primaryFocus?.unfocus();
  await tester.tap(byKey('vault-unlock-submit'));
  final cardLine = (card['lines']! as List).first as String;
  await pumpUntil(
    tester,
    () =>
        present(byKey('folder-${vaultFolder['id']}')) &&
        present(find.descendant(of: byKey('note-${card['id']}'), matching: find.textContaining(cardLine))),
    what: 'the vault synced and decrypted',
    timeout: const Duration(minutes: 2),
  );
  await shot(tester, 'compat-5-vault');
  await tap(tester, byKey('folder-${vaultFolder['id']}'));
  await pumpUntil(tester, () => present(byKey('note-${checkup['id']}')), what: 'the vault folder');
  await tap(tester, byKey('note-${checkup['id']}'));
  await pumpUntil(tester, () => present(byKey('note-webview')), what: 'the vault note page');
  // 图要先下载密文、解密，再显示出来
  await Future<void>.delayed(const Duration(seconds: 5));
  await shot(tester, 'compat-6-vault-note');
}

void main() {
  IntegrationTestWidgetsFlutterBinding.ensureInitialized().framePolicy =
      LiveTestWidgetsFlutterBindingFramePolicy.fullyLive;

  testWidgets('新旧版本兼容：$expectation', (tester) async {
    expect(baseUrl, isNotEmpty, reason: 'pass --dart-define=SN_BASE_URL=...');
    switch (expectation) {
      case 'works':
        await works(tester);
      case 'server-too-old':
        await refused(tester, serverTooOld, 'server-too-old');
      case 'app-too-old':
        await refused(tester, appTooOld, 'app-too-old');
      default:
        fail('unknown SN_COMPAT_EXPECT: $expectation');
    }
  });
}
