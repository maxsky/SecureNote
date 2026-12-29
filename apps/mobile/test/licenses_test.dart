// 设置 · 关于 · 开源许可（M13 阶段 9）：LicenseRegistry 里的声明分好组，点开一组看包，再点开看许可文字。
import 'package:cupertino_ui/cupertino_ui.dart';

import 'dart:convert';
import 'dart:io';
import 'dart:typed_data';

import 'package:flutter/foundation.dart' show FlutterError, LicenseEntryWithLineBreaks, LicenseRegistry;
import 'package:flutter/services.dart' show CachingAssetBundle;
import 'package:flutter_test/flutter_test.dart';
import 'package:securenote/core/licenses/app_licenses.dart';
import 'package:securenote/core/licenses/license_groups.dart';

import 'support/app_harness.dart';
import 'support/library_helpers.dart';

void main() {
  setUp(LicenseRegistry.reset);
  tearDown(LicenseRegistry.reset);

  testWidgets('设置 · 关于 · 开源许可：分组 → 包列表 → 全文；同名的包在两组里各看各的全文；一级级返回', (tester) async {
    LicenseRegistry.addLicense(
      () => Stream.fromIterable(const [
        LicenseEntryWithLineBreaks(['subtle'], 'Copyright (c) 2016-2017 Isis Agora Lovecruft\n\nRedistribution'),
        LicenseEntryWithLineBreaks(['curve25519-dalek', 'subtle'], 'BSD 3-Clause License'),
        GroupedLicenseEntry(LicenseGroup.native, ['subtle'], 'Apache License'),
        // 路径里有斜杠的包名
        GroupedLicenseEntry(LicenseGroup.code, ['@codemirror/view'], 'MIT License'),
      ]),
    );
    await pumpLoggedIn(tester);
    await openSettings(tester, 'about');
    await scrollAndTap(tester, 'settings-licenses');
    expect(find.byKey(const Key('licenses-page')), findsOneWidget);
    expect(find.textContaining('GNU AGPL 3.0'), findsOneWidget);
    // 分组页不列包
    expect(find.text('subtle'), findsNothing);

    await tapKey(tester, 'license-group-flutter');
    expect(find.byKey(const Key('license-group-page')), findsOneWidget);
    expect(find.text('@codemirror/view'), findsNothing);
    await scrollAndTap(tester, 'license-subtle');
    expect(find.byKey(const Key('license-detail')), findsOneWidget);
    // 这一组里的两份许可都在，另一组的不在
    expect(find.text('Copyright (c) 2016-2017 Isis Agora Lovecruft'), findsOneWidget);
    expect(find.text('BSD 3-Clause License'), findsOneWidget);
    expect(find.text('Apache License'), findsNothing);

    await back(tester);
    expect(find.byKey(const Key('license-group-page')), findsOneWidget);
    await back(tester);
    expect(find.byKey(const Key('licenses-page')), findsOneWidget);

    await tapKey(tester, 'license-group-native');
    await tapKey(tester, 'license-subtle');
    expect(find.text('Apache License'), findsOneWidget);
    expect(find.text('BSD 3-Clause License'), findsNothing);
    await back(tester);
    await back(tester);

    await tapKey(tester, 'license-group-code');
    await tapKey(tester, 'license-@codemirror/view');
    expect(find.text('MIT License'), findsOneWidget);
  });

  testWidgets('同一前缀的包收成一行：前缀 → 包 → 全文；名字里的 @、斜杠、冒号、空格都打得开；和前缀同名的包也在里面', (tester) async {
    LicenseRegistry.addLicense(
      () => Stream.fromIterable(const [
        GroupedLicenseEntry(LicenseGroup.native, [
          'SQLite3 Multiple Ciphers',
          'SQLite3 Multiple Ciphers: libaegis',
          'SQLite3 Multiple Ciphers: SHA-2',
        ], 'MIT License'),
        GroupedLicenseEntry(LicenseGroup.code, ['@lezer/common', '@lezer/lr', '@lezer/json', 'crelt'], 'Lezer License'),
      ]),
    );
    await pumpLoggedIn(tester);
    await openSettings(tester, 'about');
    await scrollAndTap(tester, 'settings-licenses');
    await tapKey(tester, 'license-group-code');
    expect(find.byKey(const Key('license-crelt')), findsOneWidget);
    expect(find.text('@lezer/lr'), findsNothing);
    final row = tester.widget<CupertinoListTile>(find.byKey(const Key('license-prefix-@lezer')));
    expect((row.additionalInfo! as Text).data, '3');
    await tapKey(tester, 'license-prefix-@lezer');
    expect(find.byKey(const Key('license-prefix-page')), findsOneWidget);
    expect(find.byKey(const Key('license-crelt')), findsNothing);
    await tapKey(tester, 'license-@lezer/lr');
    expect(find.text('Lezer License'), findsOneWidget);
    await back(tester);
    expect(find.byKey(const Key('license-prefix-page')), findsOneWidget);
    await back(tester);
    expect(find.byKey(const Key('license-group-page')), findsOneWidget);
    await back(tester);

    // 整组就是一个前缀时照样显示那一行
    await tapKey(tester, 'license-group-native');
    expect(find.byType(CupertinoListTile), findsOneWidget);
    await tapKey(tester, 'license-prefix-SQLite3 Multiple Ciphers');
    expect(find.byKey(const Key('license-SQLite3 Multiple Ciphers')), findsOneWidget);
    await tapKey(tester, 'license-SQLite3 Multiple Ciphers: libaegis');
    expect(find.byKey(const Key('license-detail')), findsOneWidget);
    expect(find.text('MIT License'), findsOneWidget);
  });

  test('分组：OTPWard 登记的条目归加密和原生库；同一个包在 Flutter 的声明里的那份留在 Flutter 组，全文都不丢', () {
    const fromPub = LicenseEntryWithLineBreaks(['libsodium', 'sodium'], 'ISC License (pub)');
    const fromOtpWard = LicenseEntryWithLineBreaks(['libsodium'], 'ISC License (rust)');
    final catalog = groupLicenses(
      const [fromPub, fromOtpWard],
      otpWard: const [
        GroupedLicenseEntry(LicenseGroup.native, ['libsodium'], 'ISC License (rust)'),
        // 声明里有、没登记的不会多出来
        GroupedLicenseEntry(LicenseGroup.native, ['subtle'], 'BSD'),
      ],
    );
    expect(catalog, {
      LicenseGroup.flutter: {
        'libsodium': [fromPub],
        'sodium': [fromPub],
      },
      LicenseGroup.native: {
        'libsodium': [fromOtpWard],
      },
    });
    expect(groupLicenses(const []), isEmpty);
  });

  test('分组：组里按包名的 ASCII 排，大写在小写前面', () {
    final catalog = groupLicenses(const [
      LicenseEntryWithLineBreaks(['b', 'C', 'a'], 'MIT'),
    ]);
    expect(catalog[LicenseGroup.flutter]!.keys, ['C', 'a', 'b']);
  });

  test('编辑页离线包的声明：按每项的 group 归组，没有、不认识、类型不对的归界面和基础库', () async {
    Map<String, Object?> item(String package, [Object? group]) => {
      'packages': [package],
      'text': 'MIT',
      'group': ?group,
    };
    final bundle = _Bundle({
      AppLicenses.editor: jsonEncode([
        item('crelt', 'code'),
        item('marked', 'richtext'),
        item('katex', 'diagrams'),
        item('vue', 'ui'),
        item('no-group'),
        item('unknown', 'something-new'),
        item('number', 7),
      ]),
    });
    final entries = await AppLicenses.entries(bundle).toList();
    expect(
      {for (final e in entries) e.packages.single: e.group},
      {
        'crelt': LicenseGroup.code,
        'marked': LicenseGroup.richtext,
        'katex': LicenseGroup.diagrams,
        'vue': LicenseGroup.ui,
        'no-group': LicenseGroup.ui,
        'unknown': LicenseGroup.ui,
        'number': LicenseGroup.ui,
      },
    );
  });

  test('App 自己登记的声明：Maven 库、SQLite3MultipleCiphers 两份入库的都解析得出，编辑页离线包的读不到时跳过', () async {
    final bundle = _Bundle({
      AppLicenses.android: jsonEncode([
        {
          'packages': ['androidx.core:core', 'org.jetbrains.kotlin:kotlin-stdlib'],
          'text': 'Apache License',
        },
      ]),
      AppLicenses.native: jsonEncode([
        {
          'packages': ['SQLite3 Multiple Ciphers'],
          'text': 'MIT License',
        },
        {'packages': 'not a list', 'text': 'x'},
      ]),
    });
    final entries = await AppLicenses.entries(bundle).toList();
    expect(
      [for (final e in entries) (e.group, e.packages.join(' '))],
      [
        (LicenseGroup.android, 'androidx.core:core org.jetbrains.kotlin:kotlin-stdlib'),
        (LicenseGroup.native, 'SQLite3 Multiple Ciphers'),
      ],
    );
    expect(AppLicenses.parse('not json', null), isEmpty);
  });

  test('入库的两份声明格式对：每项有包名和全文', () {
    for (final path in ['assets/licenses/native.json', 'assets/licenses/android.json']) {
      final file = File(path);
      if (!file.existsSync()) continue;
      final text = file.readAsStringSync();
      final entries = AppLicenses.parse(text, null);
      expect(entries, isNotEmpty, reason: path);
      expect(entries.length, (jsonDecode(text) as List).length, reason: path);
    }
  });
}

class _Bundle extends CachingAssetBundle {
  _Bundle(this.files);

  final Map<String, String> files;

  @override
  Future<ByteData> load(String key) async {
    final text = files[key];
    if (text == null) throw FlutterError('missing $key');
    return ByteData.sublistView(utf8.encode(text));
  }
}
