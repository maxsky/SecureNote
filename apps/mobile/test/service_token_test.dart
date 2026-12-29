// 改登记过的实例的 Cloudflare Access 服务令牌（features/instances/service_token_page.dart，docs/15 第 3.1 节）：
// 实例列表里左滑、读屏的自定义操作进来；保存、清除之前先探测，没通过时旧的不动。
import 'package:cupertino_ui/cupertino_ui.dart';
import 'package:flutter/semantics.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:securenote/data/instances/instance_store.dart';
import 'package:securenote/domain/instances/instances_controller.dart';
import 'package:url_launcher_platform_interface/url_launcher_platform_interface.dart';

import 'support/app_harness.dart';
import 'support/fake_instance.dart';
import 'support/fake_url_launcher.dart';
import 'support/library_helpers.dart';

const _id = 'instance.$instanceId.access_client_id';
const _secret = 'instance.$instanceId.access_client_secret';

void main() {
  /// 登录着的实例，前面有 Access，只放行 [allowed]（client id → secret；null 时没有 Access）。[saved]：存着的令牌
  Future<Harness> pump(WidgetTester tester, {AccessToken? saved, Map<String, String>? Function()? allowed}) =>
      pumpLoggedIn(
        tester,
        prepare: (h) async {
          if (saved != null) {
            await h.secrets.write(_id, saved.clientId);
            await h.secrets.write(_secret, saved.clientSecret);
          }
          h.server.routes['GET $origin/api/v1/meta'] = (request, _) {
            final tokens = allowed?.call();
            final id = request.headers['CF-Access-Client-Id'];
            if (tokens != null && (id == null || tokens[id] != request.headers['CF-Access-Client-Secret'])) {
              return text(403, 'Forbidden');
            }
            return json(200, metaJson(title: 'My notes'));
          };
        },
      );

  Future<void> openPage(WidgetTester tester) async {
    await openInstances(tester);
    await tester.drag(find.byKey(const Key('instance-$instanceId')), const Offset(-300, 0));
    await tester.pumpAndSettle();
    await tester.tap(find.text('服务令牌'));
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('service-token-page')), findsOneWidget);
  }

  Future<void> fill(WidgetTester tester, String id, String secret) async {
    await tester.enterText(find.byKey(const Key('service-token-id')), id);
    await tester.enterText(find.byKey(const Key('service-token-secret')), secret);
  }

  testWidgets('保存：去掉两头的空白，探测通过才写进去；之后的请求马上带上新的请求头，不用重新登录，本地数据不动', (tester) async {
    final h = await pump(tester);
    await openPage(tester);
    expect(find.text('已设置'), findsNothing);
    expect(find.byKey(const Key('service-token-clear')), findsNothing);
    // 只填一项
    await tester.enterText(find.byKey(const Key('service-token-id')), 'new.access');
    await tapKey(tester, 'service-token-save');
    expect(find.text('Client ID 和 Client Secret 要一起填。'), findsOneWidget);
    // 只有空白的算没填
    await tester.enterText(find.byKey(const Key('service-token-secret')), '  ');
    await tapKey(tester, 'service-token-save');
    expect(find.text('Client ID 和 Client Secret 要一起填。'), findsOneWidget);
    expect(h.secrets.values.containsKey(_id), isFalse);

    await fill(tester, ' new.access ', ' new-secret\n');
    final before = h.server.requests.length;
    await tapKey(tester, 'service-token-save');
    expect(find.text('已保存'), findsOneWidget);
    expect(find.byKey(const Key('service-token-page')), findsNothing);
    expect((h.secrets.values[_id], h.secrets.values[_secret]), ('new.access', 'new-secret'));
    final after = h.server.requests.sublist(before);
    expect(after.map((r) => r.options.path), contains('/api/v1/sync/head'), reason: '马上同步一次');
    for (final request in after) {
      expect(request.options.headers['CF-Access-Client-Id'], 'new.access', reason: request.options.path);
      expect(request.options.headers['CF-Access-Client-Secret'], 'new-secret');
    }
    expect(h.secrets.values['instance.$instanceId.session_token'], 'session');
    expect(h.registry.saved.current?.needsLogin, isFalse);
    expect(h.opened, [instanceId]);
    expect(h.erased, isEmpty);
  });

  testWidgets('已设置的：Client ID 作提示，Client Secret 只说已设置；探测没通过时说明原因，旧的不动', (tester) async {
    var tokens = {'old.access': 'old-secret'};
    final h = await pump(tester, saved: const AccessToken('old.access', 'old-secret'), allowed: () => tokens);
    await openPage(tester);
    expect(find.text('old.access'), findsOneWidget);
    expect(find.text('已设置'), findsOneWidget);
    expect(find.textContaining('old-secret', findRichText: true), findsNothing);
    (String?, String?) saved() => (h.secrets.values[_id], h.secrets.values[_secret]);

    await fill(tester, 'new.access', 'typo');
    await tapKey(tester, 'service-token-save');
    expect(find.textContaining('没有放行这个服务令牌'), findsOneWidget);
    expect(saved(), ('old.access', 'old-secret'));

    // 地址背后换成了另一个实例
    final meta = h.server.routes['GET $origin/api/v1/meta']!;
    h.server.routes['GET $origin/api/v1/meta'] = (_, _) => json(200, metaJson(id: otherInstanceId));
    await tapKey(tester, 'service-token-save');
    expect(find.textContaining('已换成另一个实例'), findsOneWidget);
    expect(saved(), ('old.access', 'old-secret'));

    // 断网
    h.server.routes.remove('GET $origin/api/v1/meta');
    await tapKey(tester, 'service-token-save');
    expect(find.byKey(const Key('form-error')), findsOneWidget);
    expect(saved(), ('old.access', 'old-secret'));
    expect(find.byKey(const Key('service-token-page')), findsOneWidget);

    // 在 Cloudflare 换了令牌：填的留着，再点一次就好
    h.server.routes['GET $origin/api/v1/meta'] = meta;
    tokens = {'new.access': 'typo'};
    await tapKey(tester, 'service-token-save');
    expect(saved(), ('new.access', 'typo'));
  });

  testWidgets('清除：先确认，不带令牌探测；Access 还拦着就不清，撤掉之后才清', (tester) async {
    Map<String, String>? tokens = {'old.access': 'old-secret'};
    final h = await pump(tester, saved: const AccessToken('old.access', 'old-secret'), allowed: () => tokens);
    await openPage(tester);
    await tapKey(tester, 'service-token-clear');
    expect(find.text('清除服务令牌？'), findsOneWidget);
    await tester.tap(find.text('取消'));
    await tester.pumpAndSettle();
    expect(h.secrets.values[_id], 'old.access');

    await tapKey(tester, 'service-token-clear');
    await tapKey(tester, 'service-token-clear-confirm');
    expect(find.text('Cloudflare Access 还要求服务令牌，不能清除。'), findsOneWidget);
    expect((h.secrets.values[_id], h.secrets.values[_secret]), ('old.access', 'old-secret'));

    tokens = null;
    await tapKey(tester, 'service-token-clear');
    await tapKey(tester, 'service-token-clear-confirm');
    expect(find.text('已清除'), findsOneWidget);
    expect(h.secrets.values.keys.where((key) => key.contains('access_client')), isEmpty);
    expect(h.secrets.values['instance.$instanceId.session_token'], 'session');
    expect(h.server.requests.last.options.headers.containsKey('CF-Access-Client-Id'), isFalse);
  });

  testWidgets('探测的时候实例被移除了：不写它的机密', (tester) async {
    final h = await pump(tester);
    await openPage(tester);
    await fill(tester, 'new.access', 'new-secret');
    final meta = h.server.routes['GET $origin/api/v1/meta']!;
    h.server.routes['GET $origin/api/v1/meta'] = (request, body) {
      h.container.read(instancesProvider.notifier).forget(instanceId);
      return meta(request, body);
    };
    await tapKey(tester, 'service-token-save');
    expect(h.registry.saved.records, isEmpty);
    expect(h.secrets.values.keys.where((key) => key.contains('access_client')), isEmpty);
  });

  testWidgets('「⋯」里也有「服务令牌」和「移除」', (tester) async {
    await pump(tester);
    await openInstances(tester);
    await tapKey(tester, 'instance-more-$instanceId');
    expect(find.byKey(const Key('instance-remove')), findsOneWidget);
    await tapKey(tester, 'instance-token');
    expect(find.byKey(const Key('service-token-page')), findsOneWidget);
  });

  testWidgets('左滑的按钮：图标离上边、文字离下边都留着空', (tester) async {
    await pump(tester);
    await openInstances(tester);
    final row = find.byKey(const Key('instance-$instanceId'));
    final height = tester.getSize(row).height;
    final top = tester.getTopLeft(row).dy;
    await tester.drag(row, const Offset(-300, 0));
    await tester.pumpAndSettle();
    for (final (icon, label) in [(LucideIcons.keyRound, '服务令牌'), (LucideIcons.trash2, '移除')]) {
      expect(tester.getTopLeft(find.byIcon(icon)).dy - top, greaterThanOrEqualTo(6), reason: label);
      expect(top + height - tester.getBottomLeft(find.text(label)).dy, greaterThanOrEqualTo(6), reason: label);
    }
  });

  testWidgets('读屏：实例那一行有自定义操作「服务令牌」「移除」；「如何获取」打开官网的帮助', (tester) async {
    final original = UrlLauncherPlatform.instance;
    addTearDown(() => UrlLauncherPlatform.instance = original);
    final launcher = FakeUrlLauncher(customTabs: true);
    UrlLauncherPlatform.instance = launcher;
    await pump(tester);
    await openInstances(tester);
    final row = tester.widget<Semantics>(
      find.byWidgetPredicate((widget) => widget is Semantics && widget.properties.customSemanticsActions != null),
    );
    final actions = row.properties.customSemanticsActions!;
    expect(actions.keys.map((action) => action.label), ['服务令牌', '移除']);
    actions[const CustomSemanticsAction(label: '服务令牌')]!();
    await tester.pumpAndSettle();
    await tapKey(tester, 'service-token-help');
    expect(launcher.opened.single.$1, 'https://securenote.maxsky.cc/zh/help/access/');
  });
}
