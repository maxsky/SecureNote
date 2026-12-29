// 验证码器的图标（M13 阶段 7 第 7 步，2026-12-15 定的）：只下整包，Wi-Fi 下解锁后自动下载，用流量时等「现在下载」；
// 「下载图标包」只在这台手机上，关掉删掉下载的；按发行方在本机匹配，aegis-icons 在前；可以换成首字母或包里的别的；可以导入 Aegis 格式的包。
// 图标包的文件读写、核对哈希和解开是真的（在临时目录、别的 isolate 里），用 settleIcons 等它们做完。
import 'dart:async';
import 'dart:typed_data';

import 'package:cupertino_ui/cupertino_ui.dart';
import 'package:dio/dio.dart' show ResponseBody;
import 'package:flutter_test/flutter_test.dart';
import 'package:securenote/domain/otp/icons/otp_icons.dart';
import 'package:securenote/domain/otp/otp_items.dart';
import 'package:securenote/domain/otp/otp_ward.dart';
import 'package:securenote/features/otp/otp_icon.dart';

import 'support/app_harness.dart';
import 'support/fake_icons.dart';
import 'support/fake_instance.dart';
import 'support/otp_helpers.dart';

const _seed = 'JBSWY3DPEHPK3PXP';

/// 下载过几次 aegis-icons
var aegisDownloads = 0;

/// 实例上的两个接口：版本列表、整包下载。[aegisHash] 给错的哈希模拟上游被换了内容；[aegisSize] 是实例给的
/// aegis-icons 的大小（不给时是真的大小）。返回两个包合计多少字节
int serveIcons(Harness h, {String? aegisHash, int? aegisSize}) {
  final aegis = sampleAegis();
  final simple = sampleSimpleIcons();
  h.server.routes['GET $origin/api/v1/otp/icons'] = (_, _) => json(200, {
    'packs': [
      {
        'id': 'aegis-icons',
        'name': 'aegis-icons',
        'version': '2026-07-01',
        'format': 'aegis',
        'size': aegisSize ?? aegis.length,
        'sha256': aegisHash ?? sha256Hex(aegis),
      },
      {
        'id': 'simple-icons',
        'name': 'Simple Icons',
        'version': '16.41.0',
        'format': 'simple-icons',
        'size': simple.length,
        'sha256': sha256Hex(simple),
      },
    ],
  });
  aegisDownloads = 0;
  for (final (id, bytes) in [('aegis-icons', aegis), ('simple-icons', simple)]) {
    h.server.routes['GET $origin/api/v1/otp/icons/$id'] = (_, _) {
      if (id == 'aegis-icons') aegisDownloads++;
      return ResponseBody.fromBytes(
        bytes,
        200,
        headers: {
          'content-type': ['application/octet-stream'],
          'content-length': ['${bytes.length}'],
        },
      );
    };
  }
  return aegis.length + simple.length;
}

/// 等图标包的文件读写、解开做完（部件测试的假时钟下真的读写不会自己完成）。给了 [until] 就等到它成立
Future<void> settleIcons(WidgetTester tester, Harness h, {bool Function()? until}) async {
  for (var i = 0; i < 300; i++) {
    await tester.runAsync(() => Future<void>.delayed(const Duration(milliseconds: 10)));
    // 假时钟也往前拨一点：dio 读流时有计时器
    await tester.pump(const Duration(milliseconds: 10));
    final done = until != null
        ? until()
        : i >= 15 && !h.container.read(otpIconSyncProvider).busy && h.container.read(otpIconsProvider).value != null;
    if (done) break;
  }
  if (until != null) expect(until(), isTrue, reason: 'settleIcons: condition not met');
  await tester.pumpAndSettle();
}

List<String> packIds(Harness h) => [for (final pack in h.container.read(otpIconsProvider).value?.packs ?? []) pack.id];

Future<String> addAccount(WidgetTester tester, Harness h, String issuer) async {
  final ward = h.otpWard;
  for (final unit in _seed.codeUnits) {
    ward.inputPush(unit);
  }
  final id = await h.container
      .read(otpEditorProvider)
      .addFromInput(issuer: issuer, accountName: 'alice', settings: const OtpWardSettings());
  await tester.pumpAndSettle();
  return id;
}

Finder rowOf(String id) => find.byKey(Key('otp-row-$id'));

/// 那一行显示的图标：包里的（`<包>:<名字>`），首字母是 null
String? iconOf(WidgetTester tester, String id) {
  final image = find.descendant(of: rowOf(id), matching: find.byType(OtpIconImage));
  if (image.evaluate().isEmpty) {
    expect(find.descendant(of: rowOf(id), matching: find.byType(OtpInitialIcon)), findsOneWidget);
    return null;
  }
  return tester.widget<OtpIconImage>(image).icon.field;
}

Future<void> openIconSettings(WidgetTester tester) async {
  await openSettings(tester, 'otp');
  final entry = find.byKey(const Key('settings-otp-icons-entry'));
  await tester.scrollUntilVisible(entry, 300, scrollable: find.byType(Scrollable).last);
  await tester.pumpAndSettle();
  await tester.tap(entry);
  await tester.pumpAndSettle();
}

void main() {
  testWidgets('Wi-Fi 下解锁后自动下载两个包，只要整包；GitHub 用 aegis-icons 的，Riot Games 用 Simple Icons 的，找不到的用首字母', (tester) async {
    final (h, _) = await pumpOtp(
      tester,
      prepare: (h, _) {
        serveIcons(h);
        h.attachments.unmeteredNetwork = true;
      },
    );
    await enable(tester, h);
    await settleIcons(tester, h);

    expect(h.container.read(otpIconSyncProvider).phase, OtpIconSyncPhase.upToDate);
    expect(h.container.read(otpIconsProvider).value!.packs.map((p) => p.id), ['aegis-icons', 'simple-icons']);
    final github = await addAccount(tester, h, 'GitHub');
    final riot = await addAccount(tester, h, 'Riot Games');
    final bank = await addAccount(tester, h, 'Some Bank');
    await settleIcons(tester, h);

    expect(iconOf(tester, github), 'aegis-icons:GitHub');
    expect(iconOf(tester, riot), 'simple-icons:riotgames');
    expect(iconOf(tester, bank), isNull);
    // 发给实例的只有版本列表和两个整包，没有任何发行方
    final iconCalls = [
      for (final call in h.server.calls)
        if (call.contains('/otp/icons')) call,
    ];
    expect(iconCalls, [
      'GET $origin/api/v1/otp/icons',
      'GET $origin/api/v1/otp/icons/aegis-icons',
      'GET $origin/api/v1/otp/icons/simple-icons',
    ]);
    expect(h.server.calls.where((call) => call.contains('GitHub') || call.contains('Riot')), isEmpty);

    // 设置里列出两个包的版本和个数
    await openIconSettings(tester);
    expect(find.byKey(const Key('settings-otp-icons-pack-aegis-icons')), findsOneWidget);
    expect(find.text('版本 16.41.0 · 5 个图标'), findsOneWidget);
    expect(find.byKey(const Key('settings-otp-icons-now')), findsNothing);
  });

  testWidgets('用流量时不自动下载：设置里写着连上 Wi-Fi 后下载和大小，点「现在下载」用流量下载', (tester) async {
    var total = 0;
    final (h, _) = await pumpOtp(tester, prepare: (h, _) => total = serveIcons(h));
    await enable(tester, h);
    await settleIcons(tester, h);
    final sync = h.container.read(otpIconSyncProvider);
    expect(sync.phase, OtpIconSyncPhase.waitingWifi);
    expect(sync.pendingBytes, total);
    expect(h.server.calls.where((call) => call.contains('/otp/icons/')), isEmpty);
    final github = await addAccount(tester, h, 'GitHub');
    expect(iconOf(tester, github), isNull);

    await openIconSettings(tester);
    expect(find.textContaining('连上 Wi-Fi 后下载，约'), findsOneWidget);
    await tester.tap(find.byKey(const Key('settings-otp-icons-now')));
    await settleIcons(tester, h, until: () => packIds(h).length == 2);
    expect(h.container.read(otpIconSyncProvider).phase, OtpIconSyncPhase.upToDate);
    expect(find.byKey(const Key('settings-otp-icons-pack-simple-icons')), findsOneWidget);

    await tapKey(tester, 'tab-otp');
    await settleIcons(tester, h);
    expect(iconOf(tester, github), 'aegis-icons:GitHub');
  });

  testWidgets('编辑页换图标：换成首字母、再换成搜到的别的图标，保存后写进条目的图标字段', (tester) async {
    final (h, _) = await pumpOtp(
      tester,
      prepare: (h, _) {
        serveIcons(h);
        h.attachments.unmeteredNetwork = true;
      },
    );
    await enable(tester, h);
    await settleIcons(tester, h);
    final id = await addAccount(tester, h, 'GitHub');

    await tester.longPress(rowOf(id));
    await tester.pumpAndSettle();
    expect(find.descendant(of: find.byKey(const Key('otp-field-icon')), matching: find.text('自动')), findsOneWidget);
    await tapKey(tester, 'otp-field-icon');
    await settleIcons(tester, h);
    // 按发行方找到的排在前面
    expect(find.text('按发行方找到的'), findsOneWidget);
    await tapKey(tester, 'otp-icon-letter');
    expect(find.descendant(of: find.byKey(const Key('otp-field-icon')), matching: find.text('首字母')), findsOneWidget);
    await tapKey(tester, 'otp-item-save');
    expect(h.container.read(otpDetailsProvider(id))!.icon, 'letter');
    expect(iconOf(tester, id), isNull);

    await tester.longPress(rowOf(id));
    await tester.pumpAndSettle();
    await tapKey(tester, 'otp-field-icon');
    await tester.enterText(find.byKey(const Key('otp-icon-search')), 'key');
    await tester.pumpAndSettle();
    await tapKey(tester, 'otp-icon-aegis-icons:Key');
    expect(find.descendant(of: find.byKey(const Key('otp-field-icon')), matching: find.text('Key')), findsOneWidget);
    await tapKey(tester, 'otp-item-save');
    expect(h.container.read(otpDetailsProvider(id))!.icon, 'aegis-icons:Key');
    await settleIcons(tester, h);
    expect(iconOf(tester, id), 'aegis-icons:Key');
  });

  testWidgets('关掉「下载图标包」删掉下载的；导入的 Aegis 包排在最前，删了回到首字母', (tester) async {
    final (h, _) = await pumpOtp(
      tester,
      prepare: (h, _) {
        serveIcons(h);
        h.attachments.unmeteredNetwork = true;
      },
    );
    await enable(tester, h);
    await settleIcons(tester, h);
    final id = await addAccount(tester, h, 'GitHub');

    await openIconSettings(tester);
    await tester.tap(find.byKey(const Key('settings-otp-icons-download')));
    await settleIcons(tester, h, until: () => packIds(h).isEmpty);
    expect(h.container.read(otpIconsProvider).value!.packs, isEmpty);
    expect(
      h.iconsDir.listSync(recursive: true).whereType<Object>().where((f) => '$f'.contains('aegis-icons')),
      isEmpty,
    );
    expect(find.byKey(const Key('settings-otp-icons-pack-aegis-icons')), findsNothing);

    h.attachments.next = [
      h.attachments.file(
        'my-icons.zip',
        aegisZip(
          [
            ('icons/Hub.svg', 'Hub', ['GitHub']),
          ],
          uuid: 'aaaaaaaa-0001',
          name: 'My icons',
          version: 2,
        ),
      ),
    ];
    await tester.tap(find.byKey(const Key('settings-otp-icons-import')));
    await settleIcons(tester, h, until: () => packIds(h).isNotEmpty);
    expect(find.text('My icons'), findsOneWidget);
    expect(find.text('已导入 My icons，1 个图标'), findsOneWidget);

    // 不是图标包的文件：说明，不导入
    h.attachments.next = [
      h.attachments.file('notes.zip', Uint8List.fromList([1, 2, 3])),
    ];
    await tester.tap(find.byKey(const Key('settings-otp-icons-import')));
    await settleIcons(tester, h);
    expect(find.text('notes.zip 不是 Aegis 格式的图标包'), findsOneWidget);

    await tapKey(tester, 'tab-otp');
    await settleIcons(tester, h);
    expect(iconOf(tester, id), 'import-aaaaaaaa-0001:Hub');

    await tapKey(tester, 'tab-settings');
    await tapKey(tester, 'settings-otp-icons-remove-import-aaaaaaaa-0001');
    await tester.tap(find.byKey(const Key('settings-otp-icons-remove-confirm')));
    await settleIcons(tester, h, until: () => packIds(h).isEmpty);
    expect(find.text('My icons'), findsNothing);
    await tapKey(tester, 'tab-otp');
    expect(iconOf(tester, id), isNull);
  });

  testWidgets('PNG 图标按显示的大小解码；上锁时连同 Flutter 图片缓存里的一起清掉', (tester) async {
    final (h, _) = await pumpOtp(tester);
    await enable(tester, h);
    final id = await addAccount(tester, h, 'GitHub');
    await openIconSettings(tester);
    h.attachments.next = [
      h.attachments.file(
        'png-icons.zip',
        aegisZip(
          [
            ('icons/Hub.png', 'Hub', ['GitHub']),
          ],
          uuid: 'aaaaaaaa-0002',
          name: 'PNG icons',
          extraBytes: {'icons/Hub.png': pngHeader(64, 64)},
        ),
      ),
    ];
    await tester.tap(find.byKey(const Key('settings-otp-icons-import')));
    await settleIcons(tester, h, until: () => packIds(h).isNotEmpty);
    await tapKey(tester, 'tab-otp');
    await settleIcons(tester, h);
    expect(iconOf(tester, id), 'import-aaaaaaaa-0002:Hub');
    final image = tester.widget<Image>(find.descendant(of: rowOf(id), matching: find.byType(Image)));
    expect(image.image, isA<ResizeImage>().having((r) => r.width, 'width', lessThanOrEqualTo(40 * 3)));
    final cache = h.container.read(otpIconCacheProvider);
    expect(cache.trackedImages, 1);
    await tapKey(tester, 'otp-lock');
    expect(cache.trackedImages, 0);
  });

  testWidgets('实例给的大小比收到的小：收到超过的就断开，不用；大得不像图标包的不下；设置里照对不上说明', (tester) async {
    final (h, _) = await pumpOtp(
      tester,
      prepare: (h, _) {
        serveIcons(h, aegisSize: sampleAegis().length - 10);
        h.attachments.unmeteredNetwork = true;
      },
    );
    await enable(tester, h);
    await settleIcons(tester, h);
    var sync = h.container.read(otpIconSyncProvider);
    expect((sync.phase, sync.failure), (OtpIconSyncPhase.failed, OtpIconFailure.integrity));
    expect(aegisDownloads, 1);
    expect(packIds(h), isNot(contains('aegis-icons')));

    // 大得不像图标包的：不下，别的照常下
    serveIcons(h, aegisSize: OtpIconSync.maxDownloadBytes + 1);
    unawaited(h.container.read(otpIconSyncProvider.notifier).refresh(force: true));
    await settleIcons(
      tester,
      h,
      until: () => packIds(h).contains('simple-icons') && !h.container.read(otpIconSyncProvider).busy,
    );
    sync = h.container.read(otpIconSyncProvider);
    expect((sync.phase, sync.failure), (OtpIconSyncPhase.failed, OtpIconFailure.integrity));
    expect(aegisDownloads, 0);
    expect(packIds(h), ['simple-icons']);
  });

  testWidgets('下载的图标包和实例给的哈希对不上：不用，设置里说明', (tester) async {
    final (h, _) = await pumpOtp(
      tester,
      prepare: (h, _) {
        serveIcons(h, aegisHash: '0' * 64);
        h.attachments.unmeteredNetwork = true;
      },
    );
    await enable(tester, h);
    await settleIcons(tester, h);
    final sync = h.container.read(otpIconSyncProvider);
    expect((sync.phase, sync.failure), (OtpIconSyncPhase.failed, OtpIconFailure.integrity));
    expect(h.container.read(otpIconsProvider).value!.packs.where((p) => p.id == 'aegis-icons'), isEmpty);

    await openIconSettings(tester);
    expect(find.text('下载的图标包和实例给的校验值对不上，没有使用。'), findsOneWidget);
    expect(find.byKey(const Key('settings-otp-icons-now')), findsOneWidget);
  });
}
