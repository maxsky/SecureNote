// 恢复密钥的显示格式。规范见 docs/06-crypto-spec.md 第 4.1 节。
// 这个文件只用 WebCrypto 的 SHA-256，不引用 libsodium，主线程可以直接用（见 lite.ts）。
//
// 编码规则（App 端必须逐字符一致，由 packages/shared/vectors/recovery.json 保证）：
//
//   1. 载荷 = 32 字节的恢复密钥 ‖ 2 字节校验和。校验和是对那 32 字节做 SHA-256 后取前 2 字节。
//   2. 把 34 字节（272 位）看成一串比特，高位在前，每 5 位取一个 Crockford Base32 字符。
//   3. 272 不是 5 的倍数：最后一个字符只有 2 位有效数据，低 3 位补 0（与 RFC 4648 的做法相同）。
//      共 55 个字符。所以最后一个字符只可能是 0、8、G、R 之一。
//   4. 显示时每 5 个字符一组，用短横线连接：11 组，连短横线共 65 个字符，字母一律大写。
//
// 解码时放宽输入、收紧结果：空白和短横线出现在哪里都忽略，大小写不分，
// 按 Crockford 的约定把 O 当作 0、把 I 和 L 当作 1；但末尾 3 个填充位必须是 0，校验和必须对得上。
import { InvalidRecoveryKeyError } from './errors';
import { KEY_BYTES } from './random';

/** 恢复密钥的长度（字节）。 */
export const RECOVERY_KEY_BYTES = KEY_BYTES;

/** 显示格式里的字符数（不含短横线）。 */
export const RECOVERY_KEY_CHARS = 55;

/** 显示时每组的字符数。 */
export const RECOVERY_KEY_GROUP_CHARS = 5;

const CHECKSUM_BYTES = 2;
const PAYLOAD_BYTES = RECOVERY_KEY_BYTES + CHECKSUM_BYTES;

/** Crockford Base32 的字符表：去掉了容易看错的 I、L、O、U。 */
const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

/**
 * 解码用的对照表。只列 ASCII 字符，不对输入调用 toUpperCase()：
 * 那样会把土耳其语的 ı 之类的字符也折算成合法字母。
 */
const DECODE_TABLE: ReadonlyMap<string, number> = (() => {
    const table = new Map<string, number>();
    for (let value = 0; value < ALPHABET.length; value++) {
        const symbol = ALPHABET.charAt(value);
        table.set(symbol, value);
        table.set(symbol.toLowerCase(), value);
    }
    for (const alias of ['O', 'o']) table.set(alias, 0);
    for (const alias of ['I', 'i', 'L', 'l']) table.set(alias, 1);
    return table;
})();

/** 输入里可以忽略的字符：任何空白，以及 ASCII 短横线。 */
const IGNORED_PATTERN = /[\s-]/;

/** 校验和：对 32 字节的密钥做 SHA-256，取前 2 字节。 */
async function checksumOf(key: Uint8Array): Promise<Uint8Array<ArrayBuffer>> {
    // WebCrypto 要一块自己的缓冲区；复制出来的那份用完清零
    const copy = new Uint8Array(key);
    try {
        const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', copy));
        return digest.slice(0, CHECKSUM_BYTES);
    } finally {
        copy.fill(0);
    }
}

/**
 * 恢复密钥 → 显示用的字符串，形如 `XXXXX-XXXXX-…-XXXXX`（11 组）。
 * 密钥不是 32 字节时抛出 TypeError。
 */
export async function formatRecoveryKey(key: Uint8Array): Promise<string> {
    if (key.length !== RECOVERY_KEY_BYTES) {
        throw new TypeError(`The recovery key must be ${RECOVERY_KEY_BYTES} bytes`);
    }
    const payload = new Uint8Array(PAYLOAD_BYTES);
    try {
        payload.set(key);
        payload.set(await checksumOf(key), RECOVERY_KEY_BYTES);

        const groups: string[] = [];
        let group = '';
        let buffer = 0;
        let bits = 0;
        const push = (value: number): void => {
            group += ALPHABET.charAt(value);
            if (group.length === RECOVERY_KEY_GROUP_CHARS) {
                groups.push(group);
                group = '';
            }
        };
        for (const byte of payload) {
            buffer = (buffer << 8) | byte;
            bits += 8;
            while (bits >= 5) {
                bits -= 5;
                push((buffer >> bits) & 31);
            }
            // 只留下还没输出的那几位，buffer 不会越积越大
            buffer &= (1 << bits) - 1;
        }
        // 剩下的 2 位放在最后一个字符的高位，低 3 位是填充的 0
        if (bits > 0) push((buffer << (5 - bits)) & 31);
        return groups.join('-');
    } finally {
        payload.fill(0);
    }
}

/**
 * 显示用的字符串 → 恢复密钥（32 字节）。
 *
 * 容忍空白、短横线、小写和 Crockford 的易混字符（O→0，I/L→1）。
 * 有不认识的字符、去掉分隔符后不是 55 个字符、填充位不为 0、校验和不对时抛出 InvalidRecoveryKeyError。
 * 调用方负责在用完后把返回值清零。
 */
export async function parseRecoveryKey(text: string): Promise<Uint8Array<ArrayBuffer>> {
    const values: number[] = [];
    try {
        for (const symbol of text) {
            if (IGNORED_PATTERN.test(symbol)) continue;
            const value = DECODE_TABLE.get(symbol);
            if (value === undefined) throw new InvalidRecoveryKeyError('character');
            values.push(value);
        }
        if (values.length !== RECOVERY_KEY_CHARS) throw new InvalidRecoveryKeyError('length');

        const payload = new Uint8Array(PAYLOAD_BYTES);
        try {
            let buffer = 0;
            let bits = 0;
            let offset = 0;
            for (const value of values) {
                buffer = (buffer << 5) | value;
                bits += 5;
                if (bits >= 8) {
                    bits -= 8;
                    payload[offset++] = (buffer >> bits) & 0xff;
                    buffer &= (1 << bits) - 1;
                }
            }
            // 55 个字符是 275 位：写满 34 字节后剩下的 3 位是填充，必须是 0。
            // 不检查的话，同一把密钥会有 8 种不同的写法
            if (buffer !== 0) throw new InvalidRecoveryKeyError('checksum');

            const key = payload.slice(0, RECOVERY_KEY_BYTES);
            const expected = await checksumOf(key);
            const matches =
                expected[0] === payload[RECOVERY_KEY_BYTES] && expected[1] === payload[RECOVERY_KEY_BYTES + 1];
            if (!matches) {
                key.fill(0);
                throw new InvalidRecoveryKeyError('checksum');
            }
            return key;
        } finally {
            payload.fill(0);
        }
    } finally {
        values.fill(0);
    }
}
