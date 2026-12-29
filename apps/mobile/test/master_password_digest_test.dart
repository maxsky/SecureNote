// 主密码的摘要（docs/06-crypto-spec.md 第 6 节）：怎么比、什么时候记下、什么时候丢掉。
import 'dart:async';

import 'package:cupertino_ui/cupertino_ui.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:securenote/data/instances/instance_store.dart';
import 'package:securenote/domain/auth/master_password_digest.dart';
import 'package:securenote/domain/instances/instances_controller.dart';
import 'package:sn_crypto/sn_crypto.dart';

import 'support/app_harness.dart';
import 'support/fake_instance.dart';

const master = 'correct horse';

void main() {
  test('用登录的盐和参数派生一遍再比；每份摘要的随机盐不同，照样比得出来', () async {
    final asked = <(String, KdfParams)>[];
    Future<String> derive(String password, String salt, KdfParams kdf) async {
      asked.add((salt, kdf));
      return fakeAuth(password);
    }

    final digests = [
      for (var i = 0; i < 2; i++)
        MasterPasswordDigest.of(loginAuth: fakeAuth(master), salt: 'the-salt', kdf: KdfParams.defaults),
    ];
    for (final digest in digests) {
      expect(await digest.matches(master, derive), isTrue);
      expect(await digest.matches('$master ', derive), isFalse);
      expect(await digest.matches('', derive), isFalse);
    }
    expect(asked, everyElement(('the-salt', KdfParams.defaults)));
  });

  test('只给登录的那个实例用，丢掉别的实例的不影响它', () {
    final memo = MasterPasswordMemo();
    expect(memo.of(instanceId), isNull);
    final digest = MasterPasswordDigest.of(loginAuth: fakeAuth(master), salt: 's', kdf: KdfParams.defaults);
    memo.remember(instanceId, digest);
    expect(memo.of(instanceId), same(digest));
    expect(memo.of(otherInstanceId), isNull);
    memo.drop(otherInstanceId);
    expect(memo.of(instanceId), same(digest));
    memo.drop(instanceId);
    expect(memo.of(instanceId), isNull);
  });

  group('登录成功时记下', () {
    /// 登记着两个实例，用主密码重新登录当前的那个
    Future<(Harness, MasterPasswordDigest? Function())> login(WidgetTester tester) async {
      final h = await pumpApp(
        tester,
        harness: Harness(
          initial: const InstancesSnapshot()
              .upsert(record(otherInstanceId, 'Work'))
              .upsert(record(instanceId, 'Personal', needsLogin: true))
              .withCurrent(instanceId),
        ),
      );
      MasterPasswordDigest? kept() => h.container.read(masterPasswordMemoProvider).of(instanceId);
      expect(kept(), isNull);
      await tapKey(tester, 'home-needs-login');
      await tester.enterText(find.byKey(const Key('login-password')), master);
      await tapKey(tester, 'login-submit');
      expect(kept(), isNotNull);
      // 不落盘
      expect(h.secrets.values.values.where((value) => value.contains(fakeAuth(master))), isEmpty);
      return (h, kept);
    }

    for (final (name, action) in <(String, Future<void> Function(Instances))>[
      ('登出', (instances) => instances.logout(instanceId)),
      ('会话失效', (instances) => instances.markNeedsLogin(instanceId)),
      ('切换实例', (instances) => instances.switchTo(otherInstanceId)),
      ('移除实例', (instances) => instances.forget(instanceId)),
    ]) {
      testWidgets('$name时丢掉', (tester) async {
        final (h, kept) = await login(tester);
        // 假时钟下要靠 pump 才走得完，不能直接等
        unawaited(action(h.container.read(instancesProvider.notifier)));
        await tester.pumpAndSettle();
        expect(kept(), isNull);
      });
    }
  });
}
