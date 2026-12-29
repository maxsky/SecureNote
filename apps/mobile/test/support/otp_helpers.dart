// 验证码器部件测试共用的：登录一个支持验证码器的实例、走完启用（otp_test.dart、otp_items_test.dart）。
import 'package:cupertino_ui/cupertino_ui.dart';
import 'package:flutter_test/flutter_test.dart';

import 'app_harness.dart';
import 'fake_instance.dart';
import 'fake_otp.dart';
import 'library_helpers.dart';

/// 登录着的实例，支持验证码器（[capable]）
Future<(Harness, OtpServer)> pumpOtp(
  WidgetTester tester, {
  bool capable = true,
  void Function(Harness h, OtpServer otp)? prepare,
}) async {
  late OtpServer otp;
  final h = await pumpLoggedIn(
    tester,
    prepare: (h) {
      h.server.routes['GET $origin/api/v1/meta'] = (request, _) => json(
        200,
        metaJson(
          capabilities: [if (capable) 'otp'],
          title: request.headers['Authorization'] == null ? 'SecureNote' : 'My notes',
        ),
      );
      h.server.routes['POST $origin/api/v1/auth/reauth'] = (_, _) => json(200, {'reauth_at': 1790000000000});
      otp = OtpServer(h.server);
      prepare?.call(h, otp);
    },
  );
  return (h, otp);
}

Future<void> typeGroup(WidgetTester tester, List<String> keys) async {
  for (final key in keys) {
    await tester.tap(find.byKey(Key('otp-key-$key')));
    await tester.pump();
  }
  await tester.pumpAndSettle();
}

/// 从「验证码」标签走完启用，停在解锁后的页面
Future<void> enable(WidgetTester tester, Harness h) async {
  await tapKey(tester, 'tab-otp');
  await tapKey(tester, 'otp-enable');
  expect(find.byKey(const Key('otp-recovery-key')), findsOneWidget);
  await tapKey(tester, 'otp-enable-next');
  for (var i = 0; i < 3; i++) {
    final label = find.byWidgetPredicate(
      (w) => w.key is ValueKey<String> && (w.key! as ValueKey<String>).value.startsWith('otp-confirm-group-'),
    );
    final group = int.parse((tester.widget(label).key! as ValueKey<String>).value.split('-').last);
    await typeGroup(tester, fakeGroup(group));
  }
  await tapKey(tester, 'otp-enable-finish-submit');
}
