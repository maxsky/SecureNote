// 开源许可的一组里，同一前缀的包收成一行（`@codemirror`、`androidx`）。只看包名，规则和网页的一样
// （docs/15-mobile-client.md 第 9 节）。

/// 同一前缀至少有这么多个包才收成一行
const _minPackages = 3;

/// 列表里的一行：一个前缀（[packages] 是它下面的包，完整的包名），或者单独的一个包（[packages] 是 null）
typedef LicenseRow = ({String name, List<String>? packages});

/// 包名的前缀；null 是不和别的包成组
String? licensePrefix(String package) {
  // npm 的作用域
  if (package.startsWith('@') && package.contains('/')) return package.substring(0, package.indexOf('/'));
  // 「库: 它带的组件」
  if (package.indexOf(': ') case final colon when colon >= 0) return package.substring(0, colon);
  // Maven 的「组:名字」
  if (package.indexOf(':') case final colon when colon >= 0) {
    final group = package.substring(0, colon);
    return group.startsWith('androidx') ? 'androidx' : group.split('.').take(2).join('.');
  }
  final prefix = package.split(RegExp('[-_]')).first;
  return prefix.isEmpty ? null : prefix;
}

/// 把一组的包名收拢成列表的各行，按名字排（不分大小写，不看开头的 `@`）；前缀里面的包保持 [packages] 的顺序
List<LicenseRow> licenseRows(Iterable<String> packages) {
  final byPrefix = <String, List<String>>{};
  final rows = <LicenseRow>[];
  for (final package in packages) {
    if (licensePrefix(package) case final prefix?) {
      (byPrefix[prefix] ??= []).add(package);
    } else {
      rows.add((name: package, packages: null));
    }
  }
  for (final MapEntry(key: prefix, value: members) in byPrefix.entries) {
    if (members.length >= _minPackages) {
      rows.add((name: prefix, packages: members));
    } else {
      rows.addAll([for (final package in members) (name: package, packages: null)]);
    }
  }
  String sortKey(LicenseRow row) => (row.name.startsWith('@') ? row.name.substring(1) : row.name).toLowerCase();
  return rows..sort((a, b) => sortKey(a).compareTo(sortKey(b)));
}
