// 验证码器的整理（M13 阶段 7 第 5 步）：最近删除（恢复、彻底删除和全部彻底删除要确认、再验证身份，到期自动彻底删除）、
// 保留天数（调短要确认、再验证身份）、
// 分组管理（改名、删除）、调整顺序（拖动）、同步通知（知道了、重新上传）。
// OTPWard 和平台是假的（test/support/fake_otp.dart）：信封是 JSON。
import 'package:cupertino_ui/cupertino_ui.dart';
import 'package:drift/drift.dart' show Value;
import 'package:flutter_test/flutter_test.dart';
import 'package:securenote/core/platform/device_auth.dart' show AuthOutcome;
import 'package:securenote/domain/otp/otp_items.dart';
import 'package:securenote/domain/otp/otp_ward.dart';
import 'package:securenote/domain/sync/sync_controller.dart' show currentStoreProvider;
import 'package:sn_store/sn_store.dart';

import 'support/app_harness.dart';
import 'support/fake_otp.dart';
import 'support/otp_helpers.dart';

const _day = Duration.millisecondsPerDay;

void main() {
  FakeOtpWard wardOf(Harness h) => h.container.read(otpWardProvider) as FakeOtpWard;
  OtpEditor editorOf(Harness h) => h.container.read(otpEditorProvider);
  OtpListing listingOf(Harness h) => h.container.read(otpListingProvider);

  Future<String> addAccount(Harness h, String issuer, {String groupId = ''}) async {
    final ward = wardOf(h);
    for (final unit in 'JBSWY3DPEHPK3PXP'.codeUnits) {
      ward.inputPush(unit);
    }
    return editorOf(h).addFromInput(
      issuer: issuer,
      accountName: '${issuer.toLowerCase()}@example.com',
      settings: const OtpWardSettings(),
      groupId: groupId,
    );
  }

  /// 删除时间改到 [days] 天前
  Future<void> deletedDaysAgo(Harness h, String id, int days) =>
      editorOf(h).update(id, OtpEdit(deletedAt: DateTime.now().millisecondsSinceEpoch - days * _day));

  Future<void> openMore(WidgetTester tester, String key) async {
    await tapKey(tester, 'otp-more');
    await tapKey(tester, key);
  }

  testWidgets('最近删除：写着还有几天；恢复回到列表；彻底删除、全部彻底删除都要确认，再验证一次身份', (tester) async {
    final (h, _) = await pumpOtp(tester);
    await enable(tester, h);
    final a = await addAccount(h, 'Alpha');
    final b = await addAccount(h, 'Bravo');
    final c = await addAccount(h, 'Charlie');
    for (final id in [a, b, c]) {
      await editorOf(h).delete(id);
    }
    await deletedDaysAgo(h, b, 40);
    await tester.pumpAndSettle();

    await openMore(tester, 'otp-recently-deleted');
    expect(find.byKey(const Key('otp-deleted-page')), findsOneWidget);
    expect(find.text('Alpha'), findsOneWidget);
    expect(find.byKey(Key('otp-days-left-$a')), findsOneWidget);
    expect(tester.widget<Text>(find.byKey(Key('otp-days-left-$a'))).data, '90 天后彻底删除');
    expect(tester.widget<Text>(find.byKey(Key('otp-days-left-$b'))).data, '50 天后彻底删除');
    expect(find.text('删除的账号和分组在这里保留 90 天，之后彻底删除。'), findsOneWidget);

    // 点一下：恢复
    await tester.tap(find.text('Alpha'));
    await tester.pumpAndSettle();
    await tapKey(tester, 'otp-restore');
    expect(find.text('已恢复'), findsOneWidget);
    expect(listingOf(h).deleted.map((e) => e.id), isNot(contains(a)));

    // 彻底删除：取消了不删；确认后不在了
    await tester.tap(find.text('Bravo'));
    await tester.pumpAndSettle();
    await tapKey(tester, 'otp-purge');
    expect(find.text('彻底删除这一条？'), findsOneWidget);
    await tester.tap(find.text('取消').last);
    await tester.pumpAndSettle();
    expect(listingOf(h).deleted, hasLength(2));
    // 确认之后还要验证身份：验证框被取消就不删
    await tester.tap(find.text('Bravo'));
    await tester.pumpAndSettle();
    await tapKey(tester, 'otp-purge');
    h.auth.outcomes.add(AuthOutcome.canceled);
    await tapKey(tester, 'otp-purge-confirm');
    expect(h.auth.prompts, ['彻底删除']);
    expect(find.text('没有通过验证，什么都没改'), findsOneWidget);
    expect(listingOf(h).deleted, hasLength(2));
    await tester.tap(find.text('Bravo'));
    await tester.pumpAndSettle();
    await tapKey(tester, 'otp-purge');
    await tapKey(tester, 'otp-purge-confirm');
    expect(h.auth.prompts, hasLength(2));
    expect(listingOf(h).deleted.map((e) => e.id), [c]);

    // 全部彻底删除：同样确认、再验证
    await tapKey(tester, 'otp-purge-all');
    expect(find.text('彻底删除全部 1 条？'), findsOneWidget);
    await tapKey(tester, 'otp-purge-confirm');
    expect(h.auth.prompts, hasLength(3));
    expect(listingOf(h).deleted, isEmpty);
    expect(find.text('「最近删除」是空的'), findsOneWidget);
  });

  testWidgets('到期自动彻底删除：删除满 90 天的，打开验证码器时就彻底删除；不满的留着', (tester) async {
    final (h, _) = await pumpOtp(tester);
    await enable(tester, h);
    final old = await addAccount(h, 'Old');
    final recent = await addAccount(h, 'Recent');
    await editorOf(h).delete(recent);
    await editorOf(h).delete(old);
    await deletedDaysAgo(h, old, 91);
    await tester.pumpAndSettle();
    expect(listingOf(h).deleted.map((e) => e.id), [recent]);
    // 服务端还没有的直接删掉了
    final db = await h.container.read(currentStoreProvider.future);
    expect(await db!.otpItem(old), isNull);
  });

  testWidgets('保留天数：调长直接改，所有手机共用（设置记录）；调短先说明有几条会马上删、确认，再验证身份，没通过不改', (tester) async {
    final (h, _) = await pumpOtp(tester);
    await enable(tester, h);
    final a = await addAccount(h, 'Alpha');
    await editorOf(h).delete(a);
    await deletedDaysAgo(h, a, 60);
    await tester.pumpAndSettle();

    await openSettings(tester, 'otp');
    await tester.scrollUntilVisible(find.byKey(const Key('settings-otp-retention')), 300);
    expect(find.text('90 天'), findsOneWidget);

    // 调长：不用验证
    await scrollAndTap(tester, 'settings-otp-retention');
    await tester.enterText(find.byKey(const Key('otp-retention-days')), '29');
    await tester.pump();
    expect(find.text('请填 30 到 3650 之间的整数'), findsOneWidget);
    await tester.enterText(find.byKey(const Key('otp-retention-days')), '365');
    await tester.pump();
    await tapKey(tester, 'otp-retention-save');
    expect(find.text('「最近删除」改成保留 365 天'), findsOneWidget);
    expect(h.auth.prompts, isEmpty);
    expect(listingOf(h).retentionDays, 365);
    expect(listingOf(h).settings, hasLength(1));
    expect(find.text('365 天'), findsOneWidget);

    // 调短到 30 天：说明 60 天前删的那条会马上彻底删除；验证被取消就不改
    await scrollAndTap(tester, 'settings-otp-retention');
    await tester.enterText(find.byKey(const Key('otp-retention-days')), '30');
    await tester.pump();
    await tapKey(tester, 'otp-retention-save');
    expect(find.text('改成只保留 30 天？'), findsOneWidget);
    expect(find.text('「最近删除」里超过 30 天的 1 条会马上彻底删除，无法恢复。'), findsOneWidget);
    h.auth.outcomes.add(AuthOutcome.canceled);
    await tapKey(tester, 'otp-retention-shorten-confirm');
    expect(h.auth.prompts, ['改短保留天数']);
    expect(find.text('没有通过验证，什么都没改'), findsOneWidget);
    expect(listingOf(h).retentionDays, 365);
    expect(listingOf(h).deleted, hasLength(1));

    // 再来一次，验证通过：改成 30 天，那一条随之彻底删除；还是同一条设置记录
    await scrollAndTap(tester, 'settings-otp-retention');
    await tester.enterText(find.byKey(const Key('otp-retention-days')), '30');
    await tester.pump();
    await tapKey(tester, 'otp-retention-save');
    await tapKey(tester, 'otp-retention-shorten-confirm');
    await tester.pumpAndSettle();
    expect(find.text('「最近删除」改成保留 30 天'), findsOneWidget);
    expect(listingOf(h).retentionDays, 30);
    expect(listingOf(h).settings, hasLength(1));
    expect(listingOf(h).deleted, isEmpty);
  });

  testWidgets('分组管理：新建、改名、删除（里面的账号回到未分组，分组进最近删除）', (tester) async {
    final (h, _) = await pumpOtp(tester);
    await enable(tester, h);
    final work = await editorOf(h).addGroup('工作');
    await addAccount(h, 'Alpha', groupId: work);
    await tester.pumpAndSettle();

    await openMore(tester, 'otp-manage-groups');
    expect(find.byKey(const Key('otp-groups-page')), findsOneWidget);
    expect(find.text('工作'), findsOneWidget);
    expect(find.text('1 个账号'), findsOneWidget);

    // 点一下改名
    await tester.tap(find.text('工作'));
    await tester.pumpAndSettle();
    await tester.enterText(find.byKey(const Key('otp-group-name')), '公司');
    await tester.pump();
    await tapKey(tester, 'otp-group-create');
    expect(find.text('分组已改名'), findsOneWidget);
    expect(find.text('公司'), findsOneWidget);

    // 左滑删除：说明账号回到未分组
    await tester.drag(find.text('公司'), const Offset(-400, 0));
    await tester.pumpAndSettle();
    await tester.tap(find.text('删除').last);
    await tester.pumpAndSettle();
    expect(find.text('里面的 1 个账号回到「未分组」，分组先放进「最近删除」。'), findsOneWidget);
    await tapKey(tester, 'otp-group-delete-confirm');
    expect(listingOf(h).groups, isEmpty);
    expect(listingOf(h).accounts['']!, hasLength(1));
    expect(listingOf(h).deleted.single.isGroup, isTrue);
    expect(find.text('还没有分组'), findsOneWidget);
  });

  testWidgets('调整顺序：按住把手拖动，存成排序键；完成后回到列表', (tester) async {
    final (h, _) = await pumpOtp(tester);
    await enable(tester, h);
    final a = await addAccount(h, 'Alpha');
    final b = await addAccount(h, 'Bravo');
    final c = await addAccount(h, 'Charlie');
    await tester.pumpAndSettle();
    expect(listingOf(h).accounts['']!.map((e) => e.id), [a, b, c]);

    await openMore(tester, 'otp-reorder-start');
    expect(find.byKey(const Key('otp-reorder')), findsOneWidget);
    expect(find.text('按住右边的把手拖动，调整同一处里的顺序。要换分组，在账号的编辑页里改。'), findsOneWidget);
    // Charlie 拖到最前
    final handle = find.descendant(
      of: find.byKey(ValueKey('otp-reorder-$c')),
      matching: find.byType(ReorderableDragStartListener),
    );
    final gesture = await tester.startGesture(tester.getCenter(handle));
    await tester.pump(const Duration(milliseconds: 100));
    for (var i = 0; i < 10; i++) {
      await gesture.moveBy(const Offset(0, -20));
      await tester.pump(const Duration(milliseconds: 16));
    }
    await gesture.up();
    await tester.pumpAndSettle();
    expect(listingOf(h).accounts['']!.map((e) => e.id), [c, a, b]);

    await tapKey(tester, 'otp-reorder-done');
    expect(find.byKey(const Key('otp-reorder')), findsNothing);
    expect(find.byKey(const Key('otp-search')), findsOneWidget);
  });

  testWidgets('同步通知：列表上面一条条说明；知道了就不再显示；服务端删了本机没删的可以重新上传（换一个 id）', (tester) async {
    final (h, _) = await pumpOtp(tester);
    await enable(tester, h);
    final a = await addAccount(h, 'Alpha');
    final b = await addAccount(h, 'Bravo');
    final db = (await h.container.read(currentStoreProvider.future))!;
    Future<void> notice(String kind, String id) => db
        .into(db.syncNotices)
        .insert(
          SyncNoticesCompanion.insert(
            kind: kind,
            entity: const Value(otpEntity),
            scope: const Value(otpScope),
            entityId: Value(id),
            title: '',
            createdAt: DateTime.now().millisecondsSinceEpoch,
          ),
        );
    await notice(OtpNoticeKind.keptAfterDelete, b);
    await notice(OtpNoticeKind.serverDeleted, a);
    await tester.pumpAndSettle();

    expect(find.text('「Bravo」在一台手机上删了、在另一台上又改过，已经保留。'), findsOneWidget);
    expect(find.textContaining('服务端彻底删除了「Alpha」'), findsOneWidget);

    // 知道了（新的在前：Bravo 那条在后面）
    await tester.tap(find.text('知道了').last);
    await tester.pumpAndSettle();
    expect(find.text('「Bravo」在一台手机上删了、在另一台上又改过，已经保留。'), findsNothing);
    expect(find.textContaining('服务端彻底删除了「Alpha」'), findsOneWidget);

    // 重新上传：同一份换一个 id，旧的那一行不在了
    await tester.tap(find.text('重新上传'));
    await tester.pumpAndSettle();
    expect(find.text('已重新上传'), findsOneWidget);
    expect(await db.otpItem(a), isNull);
    final ids = [for (final list in listingOf(h).accounts.values) ...list.map((e) => e.id)];
    expect(ids, hasLength(2));
    expect(ids, isNot(contains(a)));
    expect(find.text('Alpha'), findsOneWidget);
    expect(find.byKey(const Key('otp-notices')), findsNothing);
  });
}
