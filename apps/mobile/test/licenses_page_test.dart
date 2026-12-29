// 开源许可的分组页、包列表页：只有这两页自己的界面（从设置一路点到全文的在 licenses_test.dart）。
import 'package:cupertino_ui/cupertino_ui.dart';
import 'package:flutter/foundation.dart' show LicenseEntryWithLineBreaks, LicenseRegistry;
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:securenote/core/licenses/license_groups.dart';
import 'package:securenote/features/settings/licenses_page.dart';
import 'package:securenote/l10n/app_localizations.dart';

Future<void> _pump(WidgetTester tester, Widget page, {String locale = 'zh'}) async {
  await tester.pumpWidget(
    ProviderScope(
      child: CupertinoApp(
        locale: Locale(locale),
        localizationsDelegates: AppLocalizations.localizationsDelegates,
        supportedLocales: AppLocalizations.supportedLocales,
        home: page,
      ),
    ),
  );
  await tester.pumpAndSettle();
}

/// 自上而下各行的标题和右边的个数
List<(String, String)> _rows(WidgetTester tester) => [
  for (final tile in tester.widgetList<CupertinoListTile>(find.byType(CupertinoListTile)))
    ((tile.title as Text).data!, (tile.additionalInfo! as Text).data!),
];

void main() {
  setUp(LicenseRegistry.reset);
  tearDown(LicenseRegistry.reset);

  testWidgets('LICENSE 格式不规整时多出来的空包名不列成一行，也不算进个数（sodium 的分隔线后多一个空行）', (tester) async {
    LicenseRegistry.addLicense(() => Stream.value(const LicenseEntryWithLineBreaks(['', 'libsodium'], 'ISC License')));
    await _pump(tester, const LicensesPage());
    expect(_rows(tester), [('Flutter 和 Dart', '1')]);
    await _pump(tester, const LicenseGroupPage(group: LicenseGroup.flutter));
    expect(find.byKey(const Key('license-libsodium')), findsOneWidget);
    expect(find.byKey(const Key('license-')), findsNothing);
  });

  testWidgets('分组页：组按约定的顺序，右边是包数（同一个包几份只算一个），空的组不显示', (tester) async {
    LicenseRegistry.addLicense(
      () => Stream.fromIterable(const [
        GroupedLicenseEntry(LicenseGroup.ui, ['vue'], 'MIT'),
        GroupedLicenseEntry(LicenseGroup.code, ['crelt', 'style-mod'], 'MIT'),
        GroupedLicenseEntry(LicenseGroup.code, ['crelt'], 'NOTICE'),
        LicenseEntryWithLineBreaks(['go_router'], 'BSD'),
      ]),
    );
    await _pump(tester, const LicensesPage());
    expect(_rows(tester), [('Flutter 和 Dart', '1'), ('代码编辑', '2'), ('界面和基础库', '1')]);
  });

  testWidgets('七个组的名字：中文、英文', (tester) async {
    LicenseRegistry.addLicense(
      () => Stream.fromIterable([
        for (final group in LicenseGroup.values.reversed) GroupedLicenseEntry(group, const ['a'], 'MIT'),
      ]),
    );
    await _pump(tester, const LicensesPage());
    expect(
      [for (final (title, _) in _rows(tester)) title],
      ['Flutter 和 Dart', '安卓库', '加密和原生库', '代码编辑', '富文本', '图表和公式', '界面和基础库'],
    );
    await _pump(tester, const LicensesPage(), locale: 'en');
    expect(
      [for (final (title, _) in _rows(tester)) title],
      [
        'Flutter and Dart',
        'Android libraries',
        'Encryption and native libraries',
        'Code editing',
        'Rich text',
        'Diagrams and math',
        'Interface and utilities',
      ],
    );
  });

  testWidgets('有一份声明读不到时跳过它，别的照样列出来', (tester) async {
    LicenseRegistry.addLicense(() => Stream.error(StateError('missing asset')));
    LicenseRegistry.addLicense(() => Stream.value(const LicenseEntryWithLineBreaks(['go_router'], 'BSD')));
    await _pump(tester, const LicensesPage());
    expect(_rows(tester), [('Flutter 和 Dart', '1')]);
  });
}
