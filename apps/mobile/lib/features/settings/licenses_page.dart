// 设置 · 关于 · 开源许可：Flutter 的 LicenseRegistry 里
// 有构建时收集的 pub 包的许可，OTPWard 另外放进了链进原生库的 Rust 包的许可（`OtpWardLicenses.register`，main.dart），
// App 登记了 Maven 库、SQLite3MultipleCiphers 和编辑页离线包的（core/licenses/app_licenses.dart）：
// MIT、BSD-3-Clause、Apache-2.0 都要求随安装包带上声明，Flutter 看不到原生库里面的。
// 分组和各组的包数 → 一组的包，同一前缀的收成一行（core/licenses/license_prefixes.dart） → 前缀里的包 → 一个包的全部许可文字。Cupertino 风格，不用 Material 的 LicensePage。
import 'package:cupertino_ui/cupertino_ui.dart';
import 'package:flutter/foundation.dart' show LicenseParagraph;
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../core/licenses/license_groups.dart';
import '../../core/licenses/license_prefixes.dart';
import '../../core/licenses/licenses_provider.dart';
import '../../core/ui/grouped_list.dart';
import '../../l10n/app_localizations.dart';

String _groupTitle(AppLocalizations l10n, LicenseGroup group) => switch (group) {
  LicenseGroup.flutter => l10n.licenseGroupFlutter,
  LicenseGroup.android => l10n.licenseGroupAndroid,
  LicenseGroup.native => l10n.licenseGroupNative,
  LicenseGroup.code => l10n.licenseGroupCode,
  LicenseGroup.richtext => l10n.licenseGroupRichtext,
  LicenseGroup.diagrams => l10n.licenseGroupDiagrams,
  LicenseGroup.ui => l10n.licenseGroupUi,
};

/// 第一级：各组和里面有多少个包
class LicensesPage extends ConsumerWidget {
  const LicensesPage({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l10n = AppLocalizations.of(context);
    final background = CupertinoColors.secondarySystemGroupedBackground.resolveFrom(context);
    final catalog = ref.watch(licenseCatalogProvider).value;
    return CupertinoPageScaffold(
      key: const Key('licenses-page'),
      backgroundColor: CupertinoColors.systemGroupedBackground,
      navigationBar: CupertinoNavigationBar(middle: Text(l10n.settingsLicenses)),
      child: SafeArea(
        child: catalog == null
            ? const Center(child: CupertinoActivityIndicator())
            : ListView(
                children: [
                  CupertinoListSection.insetGrouped(
                    header: SectionText.header(l10n.licensesIntro),
                    children: [
                      for (final MapEntry(key: group, value: packages) in catalog.entries)
                        CupertinoListTile(
                          key: Key('license-group-${group.name}'),
                          backgroundColor: background,
                          title: Text(_groupTitle(l10n, group)),
                          additionalInfo: Text('${packages.length}'),
                          trailing: const CupertinoListTileChevron(),
                          onTap: () => context.push('/settings/licenses/${group.name}'),
                        ),
                    ],
                  ),
                ],
              ),
      ),
    );
  }
}

/// 第二级：一组里的包，同一前缀的收成一行；[prefix] 不是 null 时是再下一级，只列这个前缀的包
class LicenseGroupPage extends ConsumerWidget {
  const LicenseGroupPage({super.key, required this.group, this.prefix});

  final LicenseGroup group;
  final String? prefix;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final prefix = this.prefix;
    final background = CupertinoColors.secondarySystemGroupedBackground.resolveFrom(context);
    final packages = ref.watch(licenseCatalogProvider).value?[group];
    final grouped = packages == null ? null : licenseRows(packages.keys);
    final rows = prefix == null
        ? grouped
        : [
            for (final row in grouped ?? const <LicenseRow>[])
              if (row.name == prefix)
                for (final name in row.packages ?? const <String>[]) (name: name, packages: null),
          ];
    final base = '/settings/licenses/${group.name}';
    return CupertinoPageScaffold(
      key: Key(prefix == null ? 'license-group-page' : 'license-prefix-page'),
      backgroundColor: CupertinoColors.systemGroupedBackground,
      navigationBar: CupertinoNavigationBar(middle: Text(prefix ?? _groupTitle(AppLocalizations.of(context), group))),
      child: SafeArea(
        child: rows == null || rows.isEmpty
            ? const Center(child: CupertinoActivityIndicator())
            : ListView(
                children: [
                  CupertinoListSection.insetGrouped(
                    children: [
                      for (final (:name, :packages) in rows)
                        CupertinoListTile(
                          key: Key(packages == null ? 'license-$name' : 'license-prefix-$name'),
                          backgroundColor: background,
                          title: Text(name),
                          additionalInfo: packages == null ? null : Text('${packages.length}'),
                          trailing: const CupertinoListTileChevron(),
                          onTap: () => context.push(
                            packages == null
                                ? '$base/${Uri.encodeComponent(name)}'
                                : '$base/prefix/${Uri.encodeComponent(name)}',
                          ),
                        ),
                    ],
                  ),
                ],
              ),
      ),
    );
  }
}

/// 最后一级：一个包在这一组里的全部许可文字
class LicenseDetailPage extends ConsumerWidget {
  const LicenseDetailPage({super.key, required this.group, required this.package});

  final LicenseGroup group;
  final String package;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final entries = ref.watch(licenseCatalogProvider).value?[group]?[package];
    final secondary = CupertinoColors.secondaryLabel.resolveFrom(context);
    return CupertinoPageScaffold(
      key: const Key('license-detail'),
      backgroundColor: CupertinoColors.systemGroupedBackground,
      navigationBar: CupertinoNavigationBar(middle: Text(package)),
      child: SafeArea(
        child: entries == null
            ? const Center(child: CupertinoActivityIndicator())
            : ListView(
                padding: const EdgeInsets.fromLTRB(20, 16, 20, 32),
                children: [
                  for (final (i, entry) in entries.indexed) ...[
                    if (i > 0) Container(height: 1, margin: const EdgeInsets.symmetric(vertical: 20), color: secondary),
                    for (final paragraph in entry.paragraphs)
                      Padding(
                        padding: EdgeInsets.only(
                          left: paragraph.indent == LicenseParagraph.centeredIndent ? 0 : 12.0 * paragraph.indent,
                          bottom: 10,
                        ),
                        child: Text(
                          paragraph.text,
                          textAlign: paragraph.indent == LicenseParagraph.centeredIndent
                              ? TextAlign.center
                              : TextAlign.start,
                          style: const TextStyle(fontSize: 13, height: 1.45),
                        ),
                      ),
                  ],
                ],
              ),
      ),
    );
  }
}
