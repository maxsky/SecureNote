// 开源许可的分组（设置 · 关于 · 开源许可，docs/15-mobile-client.md 第 9 节）。组的键和顺序和网页共用一套，
// npm 包归哪组由收集插件写在声明里（packages/shared/build/licenses/groups.ts），这里只认键。
import 'package:flutter/foundation.dart';

/// 按这个顺序显示
enum LicenseGroup {
  /// pub 包和 Flutter 引擎：不在别的声明里的都在这里
  flutter,

  /// Android 的 Maven 库
  android,

  /// SQLite3MultipleCiphers 和 OTPWard 里的 Rust 包
  native,

  // 编辑页离线包里的 npm 包
  code,
  richtext,
  diagrams,
  ui;

  /// 声明里（和路由里）的键；没有或不认识的归 [ui]
  static LicenseGroup parse(Object? key) => values.firstWhere((g) => g.name == key, orElse: () => ui);
}

/// 知道归哪组的一条声明
class GroupedLicenseEntry extends LicenseEntryWithLineBreaks {
  const GroupedLicenseEntry(this.group, super.packages, super.text);

  final LicenseGroup group;
}

/// 组 → 包名 → 它的许可（一个包可以有几份：双许可、附带的 NOTICE）。组按 [LicenseGroup] 的顺序，没有包的组不在里面；
/// 组里按包名排
typedef LicenseCatalog = Map<LicenseGroup, Map<String, List<LicenseEntry>>>;

/// 把 [entries] 分组。同名的包在几个组里时各组只有自己的那几份。
/// [otpWard] 是 OTPWard 的声明：它自己登记，登记的条目不带组，按包名和全文认出来
LicenseCatalog groupLicenses(
  Iterable<LicenseEntry> entries, {
  Iterable<LicenseEntryWithLineBreaks> otpWard = const [],
}) {
  (String, String) identity(LicenseEntryWithLineBreaks entry) => (entry.packages.join('\n'), entry.text);
  final native = {for (final entry in otpWard) identity(entry)};
  final groups = {for (final group in LicenseGroup.values) group: <String, List<LicenseEntry>>{}};
  for (final entry in entries) {
    final group = switch (entry) {
      GroupedLicenseEntry(:final group) => group,
      LicenseEntryWithLineBreaks() when native.contains(identity(entry)) => LicenseGroup.native,
      _ => LicenseGroup.flutter,
    };
    for (final package in entry.packages) {
      // 有的包的 LICENSE 格式不规整（sodium 的分隔线后多一个空行），Flutter 收进来时多出一个空的包名：不列成一行
      if (package.trim().isEmpty) continue;
      (groups[group]![package] ??= []).add(entry);
    }
  }
  return {
    for (final MapEntry(key: group, value: packages) in groups.entries)
      if (packages.isNotEmpty)
        group: {
          for (final name in packages.keys.toList()..sort((a, b) => a.toLowerCase().compareTo(b.toLowerCase())))
            name: packages[name]!,
        },
  };
}
