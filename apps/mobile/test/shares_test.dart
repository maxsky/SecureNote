// 阶段 7½ 的分享（docs/12-sharing.md 第 8 节）：笔记页导航栏上的分享按钮和分享面板、设置 · 分享。
// 和移动 Web 一样，多一个「发送给…」；设置里只有列表和撤销，限额和熔断在 Web 里改（D37）。
import 'dart:async';
import 'dart:convert';

import 'package:cupertino_ui/cupertino_ui.dart';
import 'package:drift/drift.dart' hide Column, isNull, isNotNull;
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:securenote/domain/shares/shares.dart';
import 'package:securenote/domain/sync/sync_controller.dart';
import 'package:sn_api/sn_api.dart';
import 'package:sn_store/sn_store.dart';

import 'support/app_harness.dart';
import 'support/fake_instance.dart';
import 'support/fake_shares.dart';
import 'support/library_helpers.dart';

/// 剪贴板（平台那一侧的 securenote/clipboard，标成敏感地复制）：记下复制的文字。[systemConfirms] 是系统自己会不会
/// 提示「已复制」（Android 13 起会）
List<String> mockClipboard(WidgetTester tester, {bool systemConfirms = false}) {
  final copied = <String>[];
  const channel = MethodChannel('securenote/clipboard');
  final messenger = tester.binding.defaultBinaryMessenger;
  messenger.setMockMethodCallHandler(channel, (call) async {
    if (call.method == 'copySensitive') copied.add(call.arguments as String);
    return systemConfirms;
  });
  addTearDown(() => messenger.setMockMethodCallHandler(channel, null));
  return copied;
}

/// 设置 · 分享：设置页按需建，先滚到「管理分享」
Future<void> openSharesPage(WidgetTester tester) async {
  await openSettings(tester, 'shares');
}

String fieldText(WidgetTester tester, String key) => tester
    .widget<EditableText>(find.descendant(of: find.byKey(Key(key)), matching: find.byType(EditableText)))
    .controller
    .text;

void main() {
  group('表单和失败的换算（和 Web 的 share-form.ts 一样）', () {
    test('有效期：快捷选项、自定义按小时或天；超过最长有效期的不列出', () {
      expect(ttlHours(const ShareForm()), 168);
      expect(ttlHours(const ShareForm(preset: TtlPreset.custom, customValue: 5, customUnit: TtlUnit.hours)), 5);
      expect(ttlHours(const ShareForm(preset: TtlPreset.custom, customValue: 2)), 48);
      expect(ttlHours(const ShareForm(preset: TtlPreset.custom, customValue: null)), isNull);
      expect(ttlHours(const ShareForm(preset: TtlPreset.custom, customValue: 0)), isNull);
      expect(availablePresets(null), TtlPreset.values);
      expect(availablePresets(48), [TtlPreset.hour, TtlPreset.day, TtlPreset.custom]);
    });

    test('校验：密码按字符数算，访问次数小于 1 当作不限', () {
      expect(toShareRequest(const ShareForm(password: '密码ab'), null).request!.toJson(), {
        'expires_in_hours': 168,
        'password': '密码ab',
      });
      expect(toShareRequest(const ShareForm(password: '密码a'), null).error, ShareFormError.passwordTooShort);
      expect(toShareRequest(const ShareForm(maxViews: 0), null).request!.toJson(), {'expires_in_hours': 168});
      expect(toShareRequest(const ShareForm(), 24).error, ShareFormError.ttlTooLong);
      expect(
        toShareRequest(const ShareForm(preset: TtlPreset.custom, customValue: null), null).error,
        ShareFormError.ttlRequired,
      );
    });

    test('服务端的错误', () {
      ApiException api(int status, String code, [Map<String, Object?> details = const {}]) =>
          ApiException(ApiFailureKind.api, status: status, code: code, details: details);
      expect(shareFailureOf(ApiException(ApiFailureKind.network)).kind, ShareFailureKind.offline);
      expect(shareFailureOf(ApiException(ApiFailureKind.unauthenticated)).kind, ShareFailureKind.session);
      final tooMany = shareFailureOf(api(409, 'too_many_shares', {'max': 3}));
      expect((tooMany.kind, tooMany.max), (ShareFailureKind.tooMany, 3));
      expect(shareFailureOf(api(403, 'shares_disabled')).kind, ShareFailureKind.disabled);
      final ttl = shareFailureOf(api(400, 'invalid_request', {'max_hours': 48}));
      expect((ttl.kind, ttl.max), (ShareFailureKind.ttlTooLong, 48));
      expect(shareFailureOf(api(400, 'invalid_request')).kind, ShareFailureKind.inTrash);
      expect(shareFailureOf(api(400, 'invalid_request', {'issues': []})).kind, ShareFailureKind.other);
      expect(shareFailureOf(api(404, 'not_found')).kind, ShareFailureKind.notOnServer);
      expect(shareFailureOf(StateError('x')).kind, ShareFailureKind.other);
    });
  });

  testWidgets('笔记页导航栏上有分享按钮：创建带密码的分享，链接记在这台设备上，可以复制、发送给…；点空白处关掉，再打开先列出已有的链接', (tester) async {
    late ShareServer shares;
    final h = await pumpLoggedIn(tester, prepare: (h) => shares = ShareServer(h.server));
    final copied = mockClipboard(tester);
    await openWelcome(tester);
    await tapKey(tester, 'note-share');
    expect(find.byKey(const Key('share-sheet')), findsOneWidget);
    expect(find.text('分享「欢迎」'), findsOneWidget);
    // 还没有分享：没有列表，直接是表单
    expect(find.byKey(const Key('share-list')), findsNothing);
    expect(find.byKey(const Key('share-form')), findsOneWidget);
    expect(find.text('最长 90 天（可在 Web 的设置 · 分享里调整）'), findsOneWidget);

    await tester.enterText(find.byKey(const Key('share-password')), 'abcd');
    await tapKey(tester, 'share-create');
    expect(shares.creates.single, {'expires_in_hours': 168, 'password': 'abcd'});
    final id = shares.shares.single['id']! as String;
    expect(find.text('分享链接已创建。访问密码不在链接里，记得另外告诉对方。'), findsOneWidget);
    expect(find.text('$origin/s/tok1'), findsOneWidget);
    expect(find.text('刚创建'), findsOneWidget);
    expect(find.textContaining('到期 已访问：0'), findsOneWidget);
    expect(find.byKey(Key('share-lock-$id-on')), findsOneWidget);
    expect(find.textContaining('完整链接只存在本机'), findsOneWidget);
    // 表单收起，要再建点「新建一个分享链接」
    expect(find.byKey(const Key('share-form')), findsNothing);
    expect(find.byKey(const Key('share-new')), findsOneWidget);
    expect(await storeOf(h).knownShareLinks(noteId: syncNoteId, now: 0), {id: '$origin/s/tok1'});

    await tapKey(tester, 'share-copy-$id');
    expect(copied, ['$origin/s/tok1']);
    expect(find.text('链接已复制'), findsOneWidget);
    await tapKey(tester, 'share-send-$id');
    expect(h.shared, ['$origin/s/tok1']);

    // Android 13 起系统自己提示「已复制」，App 不再提示
    await tester.pump(const Duration(seconds: 3));
    final confirmed = mockClipboard(tester, systemConfirms: true);
    await tapKey(tester, 'share-copy-$id');
    expect(confirmed, ['$origin/s/tok1']);
    expect(find.text('链接已复制'), findsNothing);

    // 点空白处关掉（链接记着，不怕误触）
    await tester.tapAt(const Offset(200, 20));
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('share-sheet')), findsNothing);

    // 再打开：先列出已有的链接，可以直接用；也可以新建
    await tapKey(tester, 'note-share');
    expect(find.text('这篇笔记已有分享链接，可以直接复制或发送，也可以新建一个'), findsOneWidget);
    expect(find.text('$origin/s/tok1'), findsOneWidget);
    expect(find.text('刚创建'), findsNothing);
    expect(find.byKey(const Key('share-form')), findsNothing);
    await tapKey(tester, 'share-new');
    expect(find.byKey(const Key('share-form')), findsOneWidget);
    await tapKey(tester, 'share-close');
    expect(find.byKey(const Key('share-sheet')), findsNothing);
  });

  testWidgets('表单：超过最长有效期的选项不列出；自定义没填、密码太短在本机拦下；服务端的错误说成人话', (tester) async {
    late ShareServer shares;
    await pumpLoggedIn(tester, prepare: (h) => shares = ShareServer(h.server, maxTtlHours: 48));
    await openWelcome(tester);
    await tapKey(tester, 'note-share');
    expect(find.byKey(const Key('share-ttl-week')), findsNothing);
    expect(find.byKey(const Key('share-ttl-month')), findsNothing);
    expect(find.text('最长 2 天（可在 Web 的设置 · 分享里调整）'), findsOneWidget);

    await tapKey(tester, 'share-ttl-custom');
    await tester.enterText(find.byKey(const Key('share-ttl-value')), '');
    await tapKey(tester, 'share-create');
    expect(find.text('请填写有效期。'), findsOneWidget);
    await tester.enterText(find.byKey(const Key('share-ttl-value')), '3');
    await tapKey(tester, 'share-create');
    expect(find.text('有效期最长 2 天。'), findsOneWidget);
    await tapKey(tester, 'share-ttl-unit-hours');
    await tester.enterText(find.byKey(const Key('share-password')), 'ab');
    await tapKey(tester, 'share-create');
    expect(find.text('访问密码至少 4 个字符。'), findsOneWidget);
    expect(shares.creates, isEmpty);

    await tester.enterText(find.byKey(const Key('share-password')), '');
    await tester.enterText(find.byKey(const Key('share-max-views')), '5');
    shares.failNext = (status: 409, code: 'too_many_shares', details: {'max': 3});
    await tapKey(tester, 'share-create');
    expect(shares.creates.single, {'expires_in_hours': 3, 'max_views': 5});
    expect(find.text('有效分享已达上限（3 个）。请撤销不用的，或在 Web 的设置 · 分享里调高上限。'), findsOneWidget);

    await tapKey(tester, 'share-create');
    expect(find.byKey(const Key('share-form-error')), findsNothing);
    expect(find.byKey(const Key('share-form')), findsNothing);
    expect(find.textContaining('到期 已访问：0 / 5'), findsOneWidget);
    expect(find.byKey(Key('share-lock-${shares.shares.single['id']}-off')), findsOneWidget);
  });

  testWidgets('默认的 7 天超过最长有效期时换成能选的最长一项', (tester) async {
    late ShareServer shares;
    await pumpLoggedIn(tester, prepare: (h) => shares = ShareServer(h.server, maxTtlHours: 48));
    await openWelcome(tester);
    await tapKey(tester, 'note-share');
    await tapKey(tester, 'share-create');
    expect(shares.creates.single, {'expires_in_hours': 24});
  });

  testWidgets('别处建的分享没有完整链接，直接给表单；撤销刚建的：链接失效、这台设备上也不再记着，又直接给表单', (tester) async {
    late ShareServer shares;
    final h = await pumpLoggedIn(
      tester,
      prepare: (h) =>
          shares = ShareServer(h.server)
            ..add(noteId: syncNoteId, title: '欢迎', maxViews: 10, views: 10, exhausted: true),
    );
    await openWelcome(tester);
    await tapKey(tester, 'note-share');
    final old = shares.shares.single['id']! as String;
    expect(find.textContaining('到期 已访问：10 / 10（已到上限）'), findsOneWidget);
    expect(find.byKey(Key('share-elsewhere-$old')), findsOneWidget);
    expect(find.text('这篇笔记的分享'), findsOneWidget);
    expect(find.byKey(const Key('share-form')), findsOneWidget);

    await tapKey(tester, 'share-create');
    final fresh = shares.shares.last['id']! as String;
    expect(find.byKey(Key('share-link-$fresh')), findsOneWidget);
    expect(find.byKey(const Key('share-form')), findsNothing);
    // 这台设备上建的排在前面
    expect(
      tester.getTopLeft(find.byKey(Key('share-item-$fresh'))).dy,
      lessThan(tester.getTopLeft(find.byKey(Key('share-item-$old'))).dy),
    );

    await tapKey(tester, 'share-revoke-$fresh');
    expect(find.text('撤销后链接立即失效，无法恢复。已打开页面的人刷新后也看不到了。'), findsOneWidget);
    await tapKey(tester, 'share-revoke-confirm');
    expect(shares.shares.map((s) => s['id']), [old]);
    expect(find.byKey(Key('share-item-$fresh')), findsNothing);
    expect(find.byKey(Key('share-item-$old')), findsOneWidget);
    expect(find.text('已撤销'), findsOneWidget);
    expect(await storeOf(h).knownShareLinks(now: 0), isEmpty);
    expect(find.byKey(const Key('share-form')), findsOneWidget);
  });

  testWidgets('服务器上已经没有的分享（在别处撤销了），这台设备上记着的链接也删掉', (tester) async {
    late ShareServer shares;
    final h = await pumpLoggedIn(tester, prepare: (h) => shares = ShareServer(h.server));
    await openWelcome(tester);
    await tapKey(tester, 'note-share');
    await tapKey(tester, 'share-create');
    final id = shares.shares.single['id']! as String;
    await tapKey(tester, 'share-close');
    shares.shares.clear();
    await tapKey(tester, 'note-share');
    expect(find.byKey(Key('share-item-$id')), findsNothing);
    expect(find.byKey(const Key('share-form')), findsOneWidget);
    expect(await storeOf(h).knownShareLinks(now: 0), isEmpty);
  });

  testWidgets('要联网：连不上时说明、可以重试；笔记还没传到服务器时没有分享按钮（D46），传上去之后就可以', (tester) async {
    late ShareServer shares;
    final h = await pumpLoggedIn(tester, prepare: (h) => shares = ShareServer(h.server));
    final listRoute = h.server.routes.remove('GET $origin/api/v1/shares')!;
    await openWelcome(tester);
    await tapKey(tester, 'note-share');
    expect(find.text('连接服务器失败，请联网后重试。'), findsOneWidget);
    expect(find.byKey(const Key('share-create')), findsNothing);
    h.server.routes['GET $origin/api/v1/shares'] = listRoute;
    await tapKey(tester, 'share-retry');
    expect(find.byKey(const Key('share-load-error')), findsNothing);
    expect(find.byKey(const Key('share-create')), findsOneWidget);
    await tapKey(tester, 'share-close');
    await back(tester);
    await back(tester);

    // 本地新建的一篇：推上去了，但还没拉回服务器上的样子（假的服务端不回这一篇）
    final db = storeOf(h);
    final id = await LocalLibrary(db).createNote(title: '新的', body: const NoteBody.emptyMarkdown());
    await tester.pumpAndSettle();
    await tapKey(tester, 'note-$id');
    expect(find.byKey(const Key('note-share')), findsNothing, reason: '分享要等上传之后（D46），和网页一样');

    // 同步拉回来之后就能分享
    shares.allowCreate(id, title: '新的');
    await (db.update(
      db.notes,
    )..where((t) => t.id.equals(id))).write(NotesCompanion(server: Value(jsonEncode({'id': id}))));
    await tester.pumpAndSettle();
    await tapKey(tester, 'note-share');
    expect(find.byKey(const Key('share-not-synced')), findsNothing);
    await tapKey(tester, 'share-create');
    expect(find.text('刚创建'), findsOneWidget);
  });

  testWidgets('实例不能分享（meta 里没有 shares）时没有分享按钮，能分享之后有；在回收站里没有', (tester) async {
    final h = await pumpLoggedIn(tester);
    await openWelcome(tester);
    expect(find.byKey(const Key('note-more')), findsOneWidget);
    expect(find.byKey(const Key('note-share')), findsNothing);

    ShareServer(h.server);
    final db = storeOf(h);
    await db.writeState(const SyncStateCompanion(metaCheckedAt: Value(null)));
    unawaited(h.container.read(syncControllerProvider.notifier).syncNow());
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('note-share')), findsOneWidget);

    await (db.update(db.notes)..where((t) => t.id.equals(syncNoteId))).write(const NotesCompanion(deletedAt: Value(5)));
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('note-share')), findsNothing);
  });

  testWidgets('设置 · 分享：列出所有分享，勾选后批量撤销；点笔记的名字打开那篇；限额和熔断指去 Web', (tester) async {
    late ShareServer shares;
    await pumpLoggedIn(
      tester,
      prepare: (h) {
        shares = ShareServer(h.server)
          ..add(noteId: syncNoteId, title: '欢迎', password: true)
          ..add(noteId: syncNoteId, title: '欢迎', maxViews: 5, views: 2)
          ..add(noteId: 'gone', title: '', hours: 1);
      },
    );
    final ids = [for (final share in shares.shares) share['id']! as String];
    await openSharesPage(tester);
    expect(find.text('当前有效 3 个，上限 20 个'), findsOneWidget);
    expect(find.text('无标题'), findsOneWidget);
    expect(find.textContaining('密码 有'), findsOneWidget);
    expect(find.textContaining('访问次数 2 / 5 · 今日请求 4'), findsOneWidget);
    expect(find.byKey(const Key('shares-limits-in-web')), findsOneWidget);
    expect(find.byKey(const Key('shares-disabled')), findsNothing);
    expect(tester.widget<CupertinoButton>(find.byKey(const Key('shares-revoke-selected'))).onPressed, isNull);

    await tapKey(tester, 'shares-check-${ids[0]}');
    await tapKey(tester, 'shares-check-${ids[2]}');
    expect(find.text('撤销选中的 2 个'), findsOneWidget);
    await tapKey(tester, 'shares-revoke-selected');
    expect(find.text('选中的 2 个分享链接将立即失效，无法恢复。'), findsOneWidget);
    await tapKey(tester, 'shares-revoke-confirm');
    expect(shares.shares.map((s) => s['id']), [ids[1]]);
    expect(find.text('已撤销 2 个'), findsOneWidget);
    expect(find.text('当前有效 1 个，上限 20 个'), findsOneWidget);
    expect(find.text('撤销选中的 0 个'), findsOneWidget);

    await tapKey(tester, 'shares-open-${ids[1]}');
    expect(find.byKey(const Key('note-more')), findsOneWidget);
    expect(find.text('第一篇'), findsWidgets);
  });

  testWidgets('设置 · 分享：「分享页每日请求预算」是 0 时说明停用了；连不上时说明、可以重试', (tester) async {
    final h = await pumpLoggedIn(tester, prepare: (h) => ShareServer(h.server, dailyShareRequests: 0));
    final listRoute = h.server.routes.remove('GET $origin/api/v1/shares')!;
    await openSharesPage(tester);
    expect(find.text('连接服务器失败，请联网后重试。'), findsOneWidget);
    h.server.routes['GET $origin/api/v1/shares'] = listRoute;
    await tapKey(tester, 'shares-retry');
    expect(find.byKey(const Key('shares-error')), findsNothing);
    expect(find.byKey(const Key('shares-disabled')), findsOneWidget);
    expect(find.text('还没有分享过笔记'), findsOneWidget);
  });
}
