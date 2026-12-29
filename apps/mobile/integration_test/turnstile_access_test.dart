// 实例前面有 Cloudflare Access 时的人机验证页（docs/15-mobile-client.md 第 3.3 节）：
//   flutter test integration_test/turnstile_access_test.dart -d emulator-5554
// 实例的地址用一个不存在的域名：只要页面向实例发了请求就过不了。站点密钥是 Cloudflare 公开的测试密钥（总是通过），
// 要能连上 challenges.cloudflare.com。真实的主机名核对用不了测试密钥，要在真实的实例上看。
import 'package:cupertino_ui/cupertino_ui.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:integration_test/integration_test.dart';
import 'package:securenote/features/connect/turnstile_page.dart';
import 'package:securenote/l10n/app_localizations.dart';

void main() {
  IntegrationTestWidgetsFlutterBinding.ensureInitialized();

  testWidgets('不向实例发请求也能拿到令牌', (tester) async {
    TurnstileResult? result;
    await tester.pumpWidget(
      CupertinoApp(
        localizationsDelegates: AppLocalizations.localizationsDelegates,
        supportedLocales: AppLocalizations.supportedLocales,
        home: Builder(
          builder: (context) => CupertinoButton(
            child: const Text('go'),
            onPressed: () async => result = await runTurnstile(
              context,
              origin: 'https://note.example.invalid',
              siteKey: '1x00000000000000000000AA',
              behindAccess: true,
            ),
          ),
        ),
      ),
    );
    await tester.tap(find.text('go'));
    for (var i = 0; i < 150 && result == null; i++) {
      await tester.pump(const Duration(milliseconds: 200));
    }
    expect(result, isA<TurnstilePassed>());
    expect((result! as TurnstilePassed).token, isNotEmpty);
  });
}
