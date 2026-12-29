// 开源许可的一组里按前缀收拢（core/licenses/license_prefixes.dart）。规则和网页的一样，两边的用例覆盖同一张表。
import 'dart:convert';
import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:securenote/core/licenses/license_prefixes.dart';

void main() {
  test('前缀怎么取：自上而下第一条对上的', () {
    const cases = {
      // npm 的作用域
      '@codemirror/view': '@codemirror',
      '@marijn/find-cluster-break': '@marijn',
      // 冒号加空格
      'SQLite3 Multiple Ciphers: libaegis': 'SQLite3 Multiple Ciphers',
      'SQLite3 Multiple Ciphers: SHA-2': 'SQLite3 Multiple Ciphers',
      'SQLite3 Multiple Ciphers': 'SQLite3 Multiple Ciphers',
      // Maven
      'androidx.camera:camera-core': 'androidx',
      'androidx.core:core': 'androidx',
      'com.google.guava:guava': 'com.google',
      'org.jetbrains:annotations': 'org.jetbrains',
      'junit:junit': 'junit',
      // 第一个 - 或 _ 之前
      'd3-array': 'd3',
      'cytoscape': 'cytoscape',
      'cytoscape-fcose': 'cytoscape',
      'path_provider-linux': 'path',
      '_fe_analyzer_shared': null,
      '-x': null,
    };
    expect({for (final package in cases.keys) package: licensePrefix(package)}, cases);
  });

  test('2 个不收、3 个收；收起来的里面是完整的包名，顺序不变', () {
    expect(licenseRows(['d3-array', 'd3-color']), [
      (name: 'd3-array', packages: null),
      (name: 'd3-color', packages: null),
    ]);
    final [row] = licenseRows(['cytoscape', 'cytoscape-cose-bilkent', 'cytoscape-fcose']);
    expect(row.name, 'cytoscape');
    expect(row.packages, ['cytoscape', 'cytoscape-cose-bilkent', 'cytoscape-fcose']);
    expect(licenseRows(const []), isEmpty);
  });

  test('前缀行和单独的包混在一起排：@ 开头的在前，别的按 ASCII（大写在小写前）；取不出前缀的单独列', () {
    final rows = licenseRows([
      'style-mod',
      '_x',
      'crelt',
      '@lezer/c',
      '3d',
      '@lezer/a',
      '_y',
      'Marked',
      '@lezer/b',
      '_z',
      '@Zod/x',
    ]);
    expect(
      [for (final row in rows) row.name],
      ['@Zod/x', '@lezer', '3d', 'Marked', '_x', '_y', '_z', 'crelt', 'style-mod'],
    );
  });

  test('入库的安卓库声明：AndroidX 的收成一行，一个不少', () {
    final packages = {
      for (final entry in jsonDecode(File('assets/licenses/android.json').readAsStringSync()) as List<Object?>)
        ...((entry! as Map<String, Object?>)['packages']! as List<Object?>).cast<String>(),
    };
    final rows = licenseRows(packages);
    expect([
      for (final row in rows) ...row.packages ?? [row.name],
    ], unorderedEquals(packages));
    final androidx = rows.singleWhere((row) => row.name == 'androidx');
    expect(androidx.packages, [
      for (final package in packages)
        if (package.startsWith('androidx')) package,
    ]);
  });
}
