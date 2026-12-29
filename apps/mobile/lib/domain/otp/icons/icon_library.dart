// 按发行方找图标（M13 阶段 7）：全在本机、全在内存里，不发任何请求，也不把「哪个发行方配哪个图标」写到哪里。
// 包的先后：导入的（后导入的在前）→ 实例给的顺序（aegis-icons、Simple Icons）。前面的包里有的不再看后面的。
import 'icon_pack.dart';

/// 找到的一个图标
class OtpIconRef {
  const OtpIconRef(this.pack, this.entry);

  final OtpIconPack pack;
  final OtpIconEntry entry;

  /// 写进条目图标字段的值
  String get field => '${pack.id}:${entry.name}';

  @override
  bool operator ==(Object other) => other is OtpIconRef && other.pack.id == pack.id && other.entry.name == entry.name;

  @override
  int get hashCode => Object.hash(pack.id, entry.name);
}

/// 条目图标字段的两种固定写法（06 第 9.5 节，字段 9）：空串按发行方自动匹配，`letter` 用首字母
const otpIconAuto = '';
const otpIconLetter = 'letter';

class OtpIconLibrary {
  OtpIconLibrary(List<OtpIconPack> packs) : packs = List.unmodifiable(_ordered(packs)) {
    for (final pack in this.packs) {
      final suggested = <String, OtpIconEntry>{};
      final named = <String, OtpIconEntry>{};
      for (final entry in pack.entries) {
        named[entry.name] = entry;
        if (!entry.suggest) continue;
        for (final key in entry.keys) {
          suggested.putIfAbsent(key, () => entry);
        }
      }
      _suggested[pack.id] = suggested;
      _named[pack.id] = named;
    }
  }

  static final empty = OtpIconLibrary(const []);

  final List<OtpIconPack> packs;
  final Map<String, Map<String, OtpIconEntry>> _suggested = {};
  final Map<String, Map<String, OtpIconEntry>> _named = {};

  bool get isEmpty => packs.isEmpty;

  /// 条目该显示哪个图标：图标字段指定了包里的一个就用它（这台手机上没有那个包时退回自动匹配）；
  /// `letter` 和找不到的返回 null，显示首字母
  OtpIconRef? resolve(String issuer, String field) {
    if (field == otpIconLetter) return null;
    final colon = field.indexOf(':');
    if (colon > 0) {
      final packId = field.substring(0, colon);
      final entry = _named[packId]?[field.substring(colon + 1)];
      if (entry != null) return OtpIconRef(packs.firstWhere((p) => p.id == packId), entry);
    }
    return suggest(issuer);
  }

  /// 按发行方自动匹配：先整个名字，再像域名的取主域名（accounts.google.com → google），
  /// 再从后往前去掉词（Microsoft Azure → Microsoft、Huawei Cloud → Huawei）
  OtpIconRef? suggest(String issuer) {
    for (final key in candidateKeys(issuer)) {
      for (final pack in packs) {
        final entry = _suggested[pack.id]![key];
        if (entry != null) return OtpIconRef(pack, entry);
      }
    }
    return null;
  }

  /// 搜索（选图标的页面）：名字或匹配键里含有 [query] 的。整个相等的排最前，其次是开头相同的
  List<OtpIconRef> search(String query) {
    final key = normalizeIconKey(query);
    final exact = <OtpIconRef>[];
    final prefix = <OtpIconRef>[];
    final contains = <OtpIconRef>[];
    for (final pack in packs) {
      for (final entry in pack.entries) {
        if (key.isEmpty) {
          contains.add(OtpIconRef(pack, entry));
          continue;
        }
        final keys = [normalizeIconKey(entry.title), ...entry.keys];
        if (keys.contains(key)) {
          exact.add(OtpIconRef(pack, entry));
        } else if (keys.any((k) => k.startsWith(key))) {
          prefix.add(OtpIconRef(pack, entry));
        } else if (keys.any((k) => k.contains(key))) {
          contains.add(OtpIconRef(pack, entry));
        }
      }
    }
    return [...exact, ...prefix, ...contains];
  }

  static List<OtpIconPack> _ordered(List<OtpIconPack> packs) {
    final imported = packs.where((p) => p.imported).toList()..sort((a, b) => b.importedAt!.compareTo(a.importedAt!));
    // 下载的按实例给的先后；没有先后的（旧的索引）排在最后，保持原来的相对顺序
    final downloaded = packs.where((p) => !p.imported).toList();
    final ranked = [for (var i = 0; i < downloaded.length; i++) (i, downloaded[i])]
      ..sort((a, b) {
        final byRank = (a.$2.rank ?? 1 << 20).compareTo(b.$2.rank ?? 1 << 20);
        return byRank != 0 ? byRank : a.$1.compareTo(b.$1);
      });
    return [...imported, for (final (_, pack) in ranked) pack];
  }
}

/// 自动匹配依次试的键
List<String> candidateKeys(String issuer) {
  final trimmed = issuer.trim();
  final keys = <String>[];
  void add(String text) {
    final key = normalizeIconKey(text);
    if (key.length >= 2 || (key.isNotEmpty && keys.isEmpty)) {
      if (!keys.contains(key)) keys.add(key);
    }
  }

  add(trimmed);
  // 像域名：取倒数第二段（github.com → github，accounts.google.com → google，x.com → x）
  if (_domain.hasMatch(trimmed)) {
    final labels = trimmed.toLowerCase().split('.');
    final main = labels[labels.length - 2];
    final key = normalizeIconKey(main);
    if (key.isNotEmpty && !keys.contains(key)) keys.add(key);
  }
  final words = trimmed.split(_wordBreak).where((w) => w.isNotEmpty).toList();
  for (var n = words.length - 1; n >= 1; n--) {
    add(words.take(n).join());
  }
  return keys;
}

final _domain = RegExp(r'^[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}$', caseSensitive: false);
final _wordBreak = RegExp(r'[\s\-_/|·•:()（）\[\]]+');
