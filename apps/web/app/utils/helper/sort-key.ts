// 同级排序用的键（分数索引）。
//
// 每个条目有一个字符串键，按字符串比较的顺序就是显示的顺序。
// 把一个条目挪到另外两个之间，只需要给它生成一个介于两者之间的新键，别的条目都不用改。
// 这对同步很重要：调整顺序只写一行，而不是把后面所有条目的序号都改一遍。
//
// 两种生成方式：
// - 插到两个之间：把键看成 62 进制的小数，取中点。两个键之间永远还能再插入一个。
// - 排到最后（新建时最常见）：用一个计数器递增。如果也用取中点的办法，剩下的空间每次减半，
//   键会越来越长，连续新建几百个之后就超过服务端的长度上限了。
//
// 计数器的写法：一个字母表示位数（a 是 1 位，b 是 2 位……），后面是这么多位的数字，数字不用 0。
// 例如 a1、a2 … az、b11、b12 …。位数多的字母更靠后，所以按字符串比较仍然是递增的。
// 不用 0 是因为以 0 结尾的键前面插不进东西（没有比 0 更小的数字了）。

/** 数字、大写字母、小写字母。它们的字符编码正好是递增的，所以按字符串比较等于按数值比较 */
const DIGITS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
const LAST = DIGITS.length - 1;
/** 计数器的第一个键 */
const FIRST_COUNTER = 'a1';

/**
 * 生成一个介于 a 和 b 之间的键。a 为 null 表示「排在最前」，b 为 null 表示「排在最后」。
 * 要求 a < b。生成的键不会以 0 结尾。
 */
export function keyBetween(a: string | null, b: string | null): string {
    if (a !== null && b !== null && a >= b) throw new Error(`Sort keys out of order: ${a} >= ${b}`);
    if (b === null) return a === null ? FIRST_COUNTER : keyAfter(a);
    return midpoint(a ?? '', b);
}

/** 比 a 大的下一个键。 */
function keyAfter(a: string): string {
    const next = incrementCounter(a);
    if (next !== null) return next;
    // a 不是计数器的写法（它是某次插入时取中点得到的）。它在计数器的范围之前时，直接从计数器的第一个开始
    return a < FIRST_COUNTER ? FIRST_COUNTER : midpoint(a, null);
}

/** a 以一个计数器开头时，返回下一个计数器；否则返回 null。 */
function incrementCounter(a: string): string | null {
    const length = a.charCodeAt(0) - 'a'.charCodeAt(0) + 1;
    if (!(length >= 1 && length <= 25) || a.length < 1 + length) return null;
    const digits = [...a.slice(1, 1 + length)].map((char) => DIGITS.indexOf(char));
    if (digits.some((digit) => digit < 1)) return null;

    // 从最低位开始加 1，满了就进位。数字的范围是 1 到 z，没有 0
    for (let i = digits.length - 1; i >= 0; i--) {
        if (digits[i]! < LAST) {
            digits[i]! += 1;
            return a[0] + digits.map((digit) => DIGITS[digit]).join('');
        }
        digits[i] = 1;
    }
    // 这个位数用完了：多一位，从头开始
    return String.fromCharCode(a.charCodeAt(0) + 1) + DIGITS[1]!.repeat(length + 1);
}

function midpoint(a: string, b: string | null): string {
    if (b !== null) {
        // 跳过相同的前缀。a 比 b 短的部分当作 0
        let n = 0;
        while ((a[n] ?? '0') === b[n]) n++;
        if (n > 0) return b.slice(0, n) + midpoint(a.slice(n), b.slice(n));
    }
    const digitA = a ? DIGITS.indexOf(a[0]!) : 0;
    const digitB = b !== null ? DIGITS.indexOf(b[0]!) : DIGITS.length;
    if (digitB - digitA > 1) {
        // 两个首位之间还有空位：取中间的那个
        return DIGITS[Math.round(0.5 * (digitA + digitB))]!;
    }
    // 首位相邻：b 还有后续的位时，b 的首位本身就在两者之间
    if (b !== null && b.length > 1) return b.slice(0, 1);
    // 否则保留 a 的首位，在后面的位上继续找
    return DIGITS[digitA]! + midpoint(a.slice(1), null);
}

/** 按排序键比较。键相同时（两台设备同时在同一处插入）用 id 分出先后，保证顺序稳定。 */
export function compareBySortKey(a: { sort_key: string; id: string }, b: { sort_key: string; id: string }): number {
    if (a.sort_key !== b.sort_key) return a.sort_key < b.sort_key ? -1 : 1;
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}
