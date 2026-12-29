// 口令强度的粗略估算，用来在设置二级密码时给一个提示（docs/06-crypto-spec.md 第 6 节）。
//
// 这不是严谨的熵计算，也不查字典：只看长度、用了哪几类字符、有没有成串的重复和顺序字符，
// 以及是不是最常见的那几个口令。目的是拦住「12345678」「password」这一类，不是给口令打分。

export type PasswordStrengthLevel = 'weak' | 'fair' | 'strong';

export interface PasswordStrength {
    level: PasswordStrengthLevel;
    /** 估算的强度，单位是比特。只用来排序和画进度条，不要当真 */
    bits: number;
    /** 0–100，给进度条用 */
    percent: number;
}

/** 低于这个数算「偏弱」，继续使用需要二次确认 */
const FAIR_BITS = 40;
const STRONG_BITS = 64;
/** 进度条在这个数上画满 */
const FULL_BITS = 80;

/** 最常见的口令（及其变体的主干）。命中就是「偏弱」，不管它多长 */
const COMMON = new Set([
    'password',
    'passw0rd',
    'p@ssword',
    'p@ssw0rd',
    'qwerty',
    'qwertyuiop',
    'asdfghjkl',
    'zxcvbnm',
    '1q2w3e4r',
    '1qaz2wsx',
    'iloveyou',
    'letmein',
    'welcome',
    'admin',
    'administrator',
    'woaini',
    'securenote',
]);

/** 键盘上相邻的几行，用来认出「qwerty」「asdf」这一类 */
const KEYBOARD_ROWS = ['qwertyuiop', 'asdfghjkl', 'zxcvbnm', '1234567890'];

const codeOf = (char: string): number => char.codePointAt(0) ?? 0;

/** 两个字符在键盘的同一行上相邻。 */
function adjacentOnKeyboard(a: string, b: string): boolean {
    const x = a.toLowerCase();
    const y = b.toLowerCase();
    return KEYBOARD_ROWS.some((row) => {
        const i = row.indexOf(x);
        return i >= 0 && (row[i + 1] === y || row[i - 1] === y);
    });
}

/**
 * 「有效长度」：成串的相同字符、顺序字符（abc、321）、键盘上相邻的字符，
 * 每一串里第一个算一个字符，后面的每个只算四分之一。
 */
function effectiveLength(chars: readonly string[]): number {
    let length = 0;
    for (let i = 0; i < chars.length; i++) {
        const current = chars[i]!;
        const previous = chars[i - 1];
        const predictable =
            previous !== undefined &&
            (current === previous ||
                Math.abs(codeOf(current) - codeOf(previous)) === 1 ||
                adjacentOnKeyboard(previous, current));
        length += predictable ? 0.25 : 1;
    }
    return length;
}

/** 用到的字符种类合起来有多少种可能。 */
function poolSize(chars: readonly string[]): number {
    let lower = false;
    let upper = false;
    let digit = false;
    let symbol = false;
    let other = false;
    for (const char of chars) {
        if (/[a-z]/.test(char)) lower = true;
        else if (/[A-Z]/.test(char)) upper = true;
        else if (/[0-9]/.test(char)) digit = true;
        else if (codeOf(char) < 128) symbol = true;
        else other = true;
    }
    // 非 ASCII 的字符（中文等）可选的范围大得多，保守地按几千个常用字算
    return (lower ? 26 : 0) + (upper ? 26 : 0) + (digit ? 10 : 0) + (symbol ? 33 : 0) + (other ? 3000 : 0);
}

export function estimatePasswordStrength(password: string): PasswordStrength {
    const chars = [...password];
    if (chars.length === 0) return { level: 'weak', bits: 0, percent: 0 };

    let bits = effectiveLength(chars) * Math.log2(Math.max(2, poolSize(chars)));
    // 去掉结尾的数字和符号之后是常见口令：「password123!」并不比「password」强多少
    const stem = password.toLowerCase().replace(/[^a-z@]+$/, '');
    if (COMMON.has(password.toLowerCase()) || COMMON.has(stem)) bits = Math.min(bits, 20);

    const level: PasswordStrengthLevel = bits < FAIR_BITS ? 'weak' : bits < STRONG_BITS ? 'fair' : 'strong';
    return { level, bits, percent: Math.round(Math.min(1, bits / FULL_BITS) * 100) };
}
