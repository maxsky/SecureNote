// 连接实例、登录、移除（docs/15-mobile-client.md 第 3 节），对本机起的真实实例跑（tool/test-instance.ts）：
//   node --import tsx apps/mobile/tool/test-instance.ts --port 8791 [--turnstile <密钥文件>]
//   adb reverse tcp:8791 tcp:8791
//   flutter test integration_test/connect_test.dart -d emulator-5554 \
//     --dart-define=SN_BASE_URL=http://localhost:8791 [--dart-define=SN_EXPECT_TURNSTILE=true]
// 实例开着人机验证时，登录前会打开 WebView 里的小页面；真实的托管模式小部件在模拟器上无感通过。
import 'dart:io';

import 'package:cupertino_ui/cupertino_ui.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:integration_test/integration_test.dart';
import 'package:path_provider/path_provider.dart';
import 'package:securenote/main.dart' as app;

const baseUrl = String.fromEnvironment('SN_BASE_URL');
const expectTurnstile = bool.fromEnvironment('SN_EXPECT_TURNSTILE');

/// 和 tool/test-instance.ts 的 TEST_PASSWORD 一致
const password = 'correct horse battery staple 中文口令';

/// 一直 pump，直到 [finder] 出现；顺带记下中途有没有出现过 [watch]
Future<bool> pumpUntil(
  WidgetTester tester,
  Finder finder, {
  Finder? watch,
  Duration timeout = const Duration(seconds: 90),
}) async {
  var seen = false;
  final deadline = DateTime.now().add(timeout);
  while (DateTime.now().isBefore(deadline)) {
    await tester.pump(const Duration(milliseconds: 200));
    if (watch != null && watch.evaluate().isNotEmpty) seen = true;
    if (finder.evaluate().isNotEmpty) return seen;
  }
  fail('timed out waiting for $finder');
}

void main() {
  IntegrationTestWidgetsFlutterBinding.ensureInitialized();

  testWidgets('连接本机的实例并登录${expectTurnstile ? '（过人机验证）' : ''}，再移除它', (tester) async {
    expect(baseUrl, isNotEmpty, reason: 'pass --dart-define=SN_BASE_URL=...');
    await app.main();
    await tester.pumpAndSettle();
    // 第一次打开是连接页（界面语言跟系统，所以按 key 找控件）
    expect(find.byKey(const Key('connect-address')), findsOneWidget);

    await tester.enterText(find.byKey(const Key('connect-address')), baseUrl);
    await tester.tap(find.byKey(const Key('connect-next')));
    await pumpUntil(tester, find.byKey(const Key('login-password')));
    expect(find.text(baseUrl), findsWidgets);

    await tester.enterText(find.byKey(const Key('login-password')), password);
    final started = DateTime.now();
    await tester.tap(find.byKey(const Key('login-submit')));
    final sawTurnstile = await pumpUntil(
      tester,
      find.byKey(const Key('library-more')),
      watch: find.byKey(const Key('turnstile-page')),
    );
    // ignore: avoid_print
    print('SNTEST login took ${DateTime.now().difference(started).inMilliseconds} ms, turnstile: $sawTurnstile');
    expect(sawTurnstile, expectTurnstile);

    // 机密在安全存储里，清单和实例目录在 App 的私有目录里
    final storage = const FlutterSecureStorage();
    final all = await storage.readAll();
    final sessionKeys = all.keys.where((key) => key.endsWith('.session_token')).toList();
    expect(sessionKeys, hasLength(1));
    final id = sessionKeys.single.split('.')[1];
    expect(all['instance.$id.device_token'], isNotEmpty);
    final support = await getApplicationSupportDirectory();
    expect(File('${support.path}/instances.json').readAsStringSync(), contains(id));
    expect(Directory('${support.path}/instances/$id').existsSync(), isTrue);

    // 移除（首页的「更多」里的实例列表）：服务端吊销会话，本地全删，回到连接页。先等首页的转场动画结束，不然点不中
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const Key('library-more')));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const Key('library-instances')));
    await tester.pumpAndSettle();
    await tester.drag(find.byKey(Key('instance-$id')), const Offset(-300, 0));
    await tester.pumpAndSettle();
    await tester.tap(find.textContaining(RegExp('移除|Remove')).last);
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const Key('instances-remove-confirm')));
    await pumpUntil(tester, find.byKey(const Key('connect-address')));
    expect((await storage.readAll()).keys.where((key) => key.contains(id)), isEmpty);
    expect(Directory('${support.path}/instances/$id').existsSync(), isFalse);
  });
}
