// 同级排序用的键（分数索引），照搬 Web 的 apps/web/app/utils/helper/sort-key.ts，
// 用 packages/shared/vectors/sort-key.json 的向量核对（docs/08-data-model.md 第 5 节）。
//
// 每个条目有一个字符串键，按字符串比较的顺序就是显示的顺序。挪动一个条目只给它换一个介于前后两者之间的键。
// - 插到两个之间：把键看成 62 进制的小数，取中点；
// - 排到最后：计数器递增（a1、a2 … az、b11 …），字母表示位数，数字不用 0。

/// 数字、大写字母、小写字母。它们的字符编码是递增的，所以按字符串比较等于按数值比较
const _digits = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
const _last = _digits.length - 1;
const _firstCounter = 'a1';
final _a = 'a'.codeUnitAt(0);

/// 生成一个介于 [a] 和 [b] 之间的键。a 为 null 表示「排在最前」，b 为 null 表示「排在最后」。
/// 要求 a < b，否则抛 [ArgumentError]。生成的键不以 0 结尾。
String keyBetween(String? a, String? b) {
  if (a != null && b != null && a.compareTo(b) >= 0) {
    throw ArgumentError('Sort keys out of order: $a >= $b');
  }
  if (b == null) return a == null ? _firstCounter : _keyAfter(a);
  return _midpoint(a ?? '', b);
}

/// 按排序键比较。键相同时（两台设备同时在同一处插入）用 id 分出先后，顺序稳定。
int compareBySortKey(({String sortKey, String id}) a, ({String sortKey, String id}) b) {
  final byKey = a.sortKey.compareTo(b.sortKey);
  return byKey != 0 ? byKey : a.id.compareTo(b.id);
}

String _keyAfter(String a) {
  final next = _incrementCounter(a);
  if (next != null) return next;
  // a 不是计数器的写法（是某次插入时取中点得到的）。在计数器的范围之前时，从计数器的第一个开始
  return a.compareTo(_firstCounter) < 0 ? _firstCounter : _midpoint(a, null);
}

/// a 以一个计数器开头时返回下一个计数器，否则返回 null。
String? _incrementCounter(String a) {
  if (a.isEmpty) return null;
  final length = a.codeUnitAt(0) - _a + 1;
  if (length < 1 || length > 25 || a.length < 1 + length) return null;
  final digits = [for (final char in a.substring(1, 1 + length).split('')) _digits.indexOf(char)];
  if (digits.any((digit) => digit < 1)) return null;

  // 从最低位开始加 1，满了就进位。数字的范围是 1 到 z，没有 0
  for (var i = digits.length - 1; i >= 0; i--) {
    if (digits[i] < _last) {
      digits[i] += 1;
      return a[0] + digits.map((digit) => _digits[digit]).join();
    }
    digits[i] = 1;
  }
  // 这个位数用完了：多一位，从头开始
  return String.fromCharCode(a.codeUnitAt(0) + 1) + _digits[1] * (length + 1);
}

String _slice(String text, int start) => start >= text.length ? '' : text.substring(start);

String _midpoint(String a, String? b) {
  if (b != null) {
    // 跳过相同的前缀。a 比 b 短的部分当作 0
    var n = 0;
    while (n < b.length && (n < a.length ? a[n] : '0') == b[n]) {
      n++;
    }
    if (n > 0) return b.substring(0, n) + _midpoint(_slice(a, n), b.substring(n));
  }
  final digitA = a.isNotEmpty ? _digits.indexOf(a[0]) : 0;
  // b 被前缀用完时是空串，和 JavaScript 的 indexOf(undefined) 一样当作 -1（比如 a1 和 a10 之间是 a100V）
  final digitB = b == null ? _digits.length : (b.isEmpty ? -1 : _digits.indexOf(b[0]));
  if (digitB - digitA > 1) {
    // 两个首位之间还有空位：取中间的那个（和 JavaScript 的 Math.round 一样，0.5 进位）
    return _digits[(0.5 * (digitA + digitB)).round()];
  }
  // 首位相邻：b 还有后续的位时，b 的首位本身就在两者之间
  if (b != null && b.length > 1) return b.substring(0, 1);
  // 否则保留 a 的首位，在后面的位上继续找
  return _digits[digitA] + _midpoint(_slice(a, 1), null);
}
