// 检查更新（D57，domain/update/app_update.dart、features/update/update_prompt.dart、settings/update_section.dart）：
// 什么时候查、哪些版本提示、取消之后、下载交代了什么、进度和失败。平台那一侧是假的（support/fake_update.dart）。
import 'dart:io';

import 'package:clock/clock.dart';
import 'package:cupertino_ui/cupertino_ui.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:securenote/core/platform/update_platform.dart';
import 'package:securenote/data/settings/app_settings.dart';
import 'package:securenote/domain/lock/app_lock.dart';
import 'package:securenote/domain/update/app_update.dart';
import 'package:securenote/core/platform/device_auth.dart';

import 'support/app_harness.dart';
import 'support/fake_instance.dart';
import 'support/library_helpers.dart';

const _route = 'GET $origin/api/v1/app-update';
Finder get _dialog => find.byKey(const Key('update-dialog'));

Map<String, Object?> _release(String version, {int minSdk = 29}) => {
  'tag': 'v$version',
  'version': version,
  'build': 99,
  'date': '2027-01-10',
  'min_sdk': minSdk,
  'size': 18 * 1024 * 1024,
  'sha256': 'ab' * 32,
  'notes': {
    'zh': ['能检查更新了'],
    'en': ['Update checks'],
  },
};

Iterable<Uri> _checks(Harness h) =>
    h.server.requests.map((r) => r.options.uri).where((uri) => uri.path == '/api/v1/app-update');

/// 登录好的 App，实例上最新的是 [version]（null 是还没有发布过）
Future<Harness> _pump(
  WidgetTester tester,
  String? version, {
  AppSettings settings = const AppSettings(),
  int minSdk = 29,
  FakeHandler? answer,
  void Function(Harness h)? prepare,
}) => pumpLoggedIn(
  tester,
  settings: settings,
  prepare: (h) {
    h.server.routes[_route] =
        answer ?? (_, _) => json(200, {'release': version == null ? null : _release(version, minSdk: minSdk)});
    prepare?.call(h);
  },
);

/// 假时钟下网络的回应要靠 pump 才走得动：先发起，走完再取结果
Future<T> _settled<T>(WidgetTester tester, Future<T> Function() action) async {
  final future = action();
  await tester.pumpAndSettle();
  return future;
}

void main() {
  test('设置：默认 7 天，存得回来，不认识的天数按 7 天', () {
    expect(const AppSettings().updateCheckDays, 7);
    final at = DateTime(2026, 12, 24, 10);
    final saved = AppSettings.fromJson(
      const AppSettings().copyWith(updateCheckDays: 0, updateLastCheck: at, updateDismissed: '2.0.0').toJson(),
    );
    expect((saved.updateCheckDays, saved.updateLastCheck, saved.updateDismissed), (0, at, '2.0.0'));
    expect(AppSettings.fromJson(const {'update_check_days': 3}).updateCheckDays, 7);
    expect(AppSettings.fromJson(const {}).updateLastCheck, isNull);
  });

  test('平台报的状态：比例不越界，原因认得出', () {
    expect(UpdateProgress.fromMap(const {'phase': 'downloading', 'received': 5, 'total': 0}).percent, 0);
    expect(UpdateProgress.fromMap(const {'phase': 'downloading', 'received': 9, 'total': 5}).percent, 100);
    expect(UpdateProgress.fromMap(const {'phase': 'failed', 'reason': 'signature'}).failure, UpdateFailure.untrusted);
    expect(UpdateProgress.fromMap(const {'phase': 'failed', 'reason': 'new'}).failure, UpdateFailure.other);
    expect(UpdateProgress.fromMap(const {}).phase, UpdatePhase.idle);
  });

  testWidgets('打开 App 时查一次；有新版本弹窗，更新就经实例下载', (tester) async {
    final h = await _pump(tester, '9.0.0');
    expect(_dialog, findsOneWidget);
    expect(find.text('新版本 9.0.0'), findsOneWidget);
    expect(find.textContaining('能检查更新了'), findsOneWidget);
    expect(find.textContaining('Update checks'), findsNothing);
    await tapKey(tester, 'update-confirm');
    final request = h.update.started.single;
    expect(request.url, '$origin/api/v1/app-update/v9.0.0/apk');
    expect(request.headers['Authorization'], 'Bearer session');
    expect((request.version, request.size, request.sha256), ('9.0.0', 18 * 1024 * 1024, 'ab' * 32));
    expect(h.keepAlive.asks, 1);
    expect(_checks(h), hasLength(1));
  });

  testWidgets('取消：不下载，这个版本不再自动提示，立即检查还会弹', (tester) async {
    final h = await _pump(tester, '9.0.0');
    await tapKey(tester, 'update-cancel');
    expect(h.update.started, isEmpty);
    await withClock(Clock.fixed(DateTime.now().add(const Duration(days: 8))), () async {
      expect(await _settled(tester, () => h.container.read(updateCheckerProvider.notifier).checkIfDue()), isNull);
    });
    expect(_checks(h), hasLength(2));
    await openSettings(tester, 'about');
    await scrollAndTap(tester, 'settings-update-now');
    expect(_dialog, findsOneWidget);
  });

  testWidgets('没到时间、关闭了：不查；手机时间往回调过：照查', (tester) async {
    final recent = await _pump(
      tester,
      '9.0.0',
      settings: AppSettings(updateLastCheck: DateTime.now().subtract(const Duration(days: 6))),
    );
    expect(_checks(recent), isEmpty);
    final checker = recent.container.read(updateCheckerProvider.notifier);
    await withClock(Clock.fixed(DateTime.now().subtract(const Duration(days: 30))), () async {
      expect((await _settled(tester, () => checker.checkIfDue()))?.version, '9.0.0');
    });
  });

  testWidgets('关闭：不自动查', (tester) async {
    final h = await _pump(tester, '9.0.0', settings: const AppSettings(updateCheckDays: 0));
    expect(_checks(h), isEmpty);
  });

  testWidgets('一样的、更旧的、没有发布过：不弹', (tester) async {
    final h = await _pump(tester, '0.9.0');
    expect(_checks(h), hasLength(1));
    expect(_dialog, findsNothing);
    h.server.routes[_route] = (_, _) => json(200, {'release': null});
    expect(await _settled(tester, () => h.container.read(updateCheckerProvider.notifier).check()), isA<UpdateNone>());
    h.server.routes[_route] = (_, _) => json(200, {'release': _release(h.container.read(installedVersionProvider))});
    expect(await _settled(tester, () => h.container.read(updateCheckerProvider.notifier).check()), isA<UpdateNone>());
  });

  testWidgets('渠道按装着的版本：带 - 的查测试版', (tester) async {
    final h = await _pump(tester, null);
    final expected = h.container.read(installedVersionProvider).contains('-') ? 'beta' : 'stable';
    expect(_checks(h).single.queryParameters['channel'], expected);
  });

  testWidgets('这台手机的 Android 太旧：不弹，立即检查时说明', (tester) async {
    await _pump(tester, '9.0.0', minSdk: 99);
    expect(_dialog, findsNothing);
    await openSettings(tester, 'about');
    await scrollAndTap(tester, 'settings-update-now');
    expect(find.text('新版本 9.0.0 不支持这台手机的系统'), findsOneWidget);
  });

  testWidgets('自动检查没查成：不提示、不记时间，一天内不再试；立即检查按原因说', (tester) async {
    final h = await _pump(tester, null, answer: (_, _) => apiError(502, 'app_update_unavailable'));
    final checker = h.container.read(updateCheckerProvider.notifier);
    expect(await _settled(tester, () => checker.checkIfDue()), isNull);
    expect(_checks(h), hasLength(1));
    await openSettings(tester, 'about');
    await scrollAndTap(tester, 'settings-update-now');
    expect(find.text('实例查不到新版本，稍后再试'), findsOneWidget);
    h.server.routes[_route] = (_, _) => apiError(404, 'not_found');
    await scrollAndTap(tester, 'settings-update-now');
    expect(find.text('实例还不支持，先升级实例'), findsOneWidget);
    h.server.routes.remove(_route);
    await scrollAndTap(tester, 'settings-update-now');
    expect(find.text('连不上实例'), findsOneWidget);
    // 前面都没查成，过一天就再查
    h.server.routes[_route] = (_, _) => json(200, {'release': _release('9.0.0')});
    await withClock(Clock.fixed(DateTime.now().add(const Duration(days: 2))), () async {
      expect((await _settled(tester, () => checker.checkIfDue()))?.version, '9.0.0');
    });
  });

  testWidgets('开着应用锁：解锁之后才弹', (tester) async {
    final h = await _pump(
      tester,
      '9.0.0',
      settings: const AppSettings(appLock: true),
      prepare: (h) => h.auth.outcomes.add(AuthOutcome.canceled),
    );
    expect(h.container.read(appLockProvider).locked, isTrue);
    expect(_dialog, findsNothing);
    await tapKey(tester, 'app-lock-unlock');
    expect(_dialog, findsOneWidget);
  });

  testWidgets('关于页：选频率；下载时显示进度、能停；下好了点了安装；失败说原因', (tester) async {
    final h = await _pump(tester, null);
    await openSettings(tester, 'about');
    expect(find.text('每 7 天'), findsOneWidget);
    await scrollAndTap(tester, 'settings-update-days');
    await tapKey(tester, 'update-days-0');
    expect(h.container.read(updateCheckDaysProvider), 0);
    expect(find.text('关闭'), findsOneWidget);

    h.update.report(const UpdateProgress(phase: UpdatePhase.downloading, version: '9.0.0', received: 42, total: 100));
    await tester.pumpAndSettle();
    expect(find.text('下载中 42%'), findsOneWidget);
    await scrollAndTap(tester, 'settings-update-now');
    await tapKey(tester, 'update-stop-keep');
    expect(h.update.cancels, 0);
    await scrollAndTap(tester, 'settings-update-now');
    await tapKey(tester, 'update-stop');
    expect(h.update.cancels, 1);

    h.update.report(const UpdateProgress(phase: UpdatePhase.ready, version: '9.0.0', received: 100, total: 100));
    await tester.pumpAndSettle();
    expect(find.text('安装 9.0.0'), findsOneWidget);
    await scrollAndTap(tester, 'settings-update-now');
    expect(h.update.installs, 1);

    h.update.report(const UpdateProgress(phase: UpdatePhase.failed, failure: UpdateFailure.untrusted));
    await tester.pumpAndSettle();
    expect(find.text('安装包没通过核对，已删除'), findsOneWidget);
    expect(find.text('立即检查更新'), findsOneWidget);
  });

  test('设置存进文件再读回来', () async {
    final dir = Directory.systemTemp.createTempSync('sn-update-');
    addTearDown(() => dir.deleteSync(recursive: true));
    final store = AppSettingsStore(dir);
    await store.save(const AppSettings(updateCheckDays: 30, updateDismissed: '9.0.0'));
    final loaded = await store.load();
    expect((loaded.updateCheckDays, loaded.updateDismissed, loaded.updateLastCheck), (30, '9.0.0', null));
  });
}
