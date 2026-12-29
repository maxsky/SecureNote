import recoveryVectors from '@securenote/shared/vectors/recovery.json' with { type: 'json' };
import { describe, expect, it } from 'vitest';
// 恢复密钥的格式属于不含 libsodium 的那一侧，测试也从 lite 入口引用
import {
    formatRecoveryKey,
    generateRecoveryKey,
    InvalidRecoveryKeyError,
    parseRecoveryKey,
    RECOVERY_KEY_BYTES,
    RECOVERY_KEY_CHARS,
    RECOVERY_KEY_GROUP_CHARS,
} from '../src/lite';
import { fromHex, sha256Hex, toHex } from './helpers';

const DISPLAY_PATTERN = /^([0-9A-HJKMNP-TV-Z]{5}-){10}[0-9A-HJKMNP-TV-Z]{5}$/;

describe('测试向量文件本身', () => {
    it('格式参数与规范第 4.1 节一致', () => {
        expect(recoveryVectors.format).toEqual({
            key_bytes: RECOVERY_KEY_BYTES,
            checksum_bytes: 2,
            alphabet: '0123456789ABCDEFGHJKMNPQRSTVWXYZ',
            chars: RECOVERY_KEY_CHARS,
            padding_bits: 3,
            group_chars: RECOVERY_KEY_GROUP_CHARS,
            groups: 11,
            separator: '-',
        });
        expect(RECOVERY_KEY_BYTES).toBe(32);
        expect(RECOVERY_KEY_CHARS).toBe(55);
    });

    it('校验和是密钥的 SHA-256 的前 2 字节', () => {
        for (const v of recoveryVectors.valid) {
            expect(sha256Hex(fromHex(v.key_hex)).slice(0, 4), v.name).toBe(v.checksum_hex);
            expect(v.payload_hex, v.name).toBe(v.key_hex + v.checksum_hex);
            expect(v.display.replaceAll('-', ''), v.name).toBe(v.encoded);
        }
    });

    it('最后一个字符的四种可能（0、8、G、R）都有向量', () => {
        expect(new Set(recoveryVectors.valid.map((v) => v.encoded.slice(-1)))).toEqual(new Set(['0', '8', 'G', 'R']));
    });

    it('含有反例：校验和错误、填充位不为 0、长度不对、不认识的字符', () => {
        expect(new Set(recoveryVectors.invalid.map((v) => v.reason))).toEqual(
            new Set(['checksum', 'length', 'character']),
        );
        expect(recoveryVectors.invalid.some((v) => v.name.startsWith('padding-bit'))).toBe(true);
    });
});

describe('formatRecoveryKey', () => {
    for (const v of recoveryVectors.valid) {
        it(`${v.name}：${v.note}`, async () => {
            const display = await formatRecoveryKey(fromHex(v.key_hex));
            expect(display).toBe(v.display);
            expect(display).toMatch(DISPLAY_PATTERN);
            expect(display).toHaveLength(65);
        });
    }

    it('密钥不是 32 字节时拒绝', async () => {
        for (const length of [0, 31, 33, 34]) {
            await expect(formatRecoveryKey(new Uint8Array(length)), String(length)).rejects.toThrow(TypeError);
        }
    });

    it('不修改传入的密钥', async () => {
        const key = generateRecoveryKey();
        const before = toHex(key);
        await formatRecoveryKey(key);
        expect(toHex(key)).toBe(before);
    });
});

describe('parseRecoveryKey', () => {
    for (const v of recoveryVectors.valid) {
        it(`解回原来的密钥：${v.name}`, async () => {
            expect(toHex(await parseRecoveryKey(v.display))).toBe(v.key_hex);
            expect(toHex(await parseRecoveryKey(v.encoded))).toBe(v.key_hex);
        });
    }

    for (const v of recoveryVectors.accepted_inputs) {
        it(`接受宽松的写法：${v.name}（${v.note}）`, async () => {
            expect(toHex(await parseRecoveryKey(v.input))).toBe(v.key_hex);
        });
    }

    for (const v of recoveryVectors.invalid) {
        it(`拒绝：${v.name}（${v.note}）`, async () => {
            const error = await parseRecoveryKey(v.input).then(
                () => null,
                (e: unknown) => e,
            );
            expect(error).toBeInstanceOf(InvalidRecoveryKeyError);
            expect((error as InvalidRecoveryKeyError).reason).toBe(v.reason);
        });
    }

    it('随机密钥编码后都能解回来', async () => {
        for (let i = 0; i < 200; i++) {
            const key = generateRecoveryKey();
            const display = await formatRecoveryKey(key);
            expect(display).toMatch(DISPLAY_PATTERN);
            expect(toHex(await parseRecoveryKey(display))).toBe(toHex(key));
        }
    });

    it('任何一个字符换成别的字符都会被发现', async () => {
        // 2 字节的校验和理论上有 1/65536 的漏检率，所以用固定的密钥，结果是确定的
        const v = recoveryVectors.valid.find((x) => x.name === 'sequential')!;
        const alphabet = recoveryVectors.format.alphabet;
        for (let position = 0; position < v.encoded.length; position++) {
            const original = v.encoded.charAt(position);
            const replacement = alphabet.charAt((alphabet.indexOf(original) + 7) % alphabet.length);
            const changed = v.encoded.slice(0, position) + replacement + v.encoded.slice(position + 1);
            await expect(parseRecoveryKey(changed), `第 ${position + 1} 个字符`).rejects.toThrow(
                InvalidRecoveryKeyError,
            );
        }
    });

    it('错误消息里不带输入的内容', async () => {
        const v = recoveryVectors.invalid.find((x) => x.name === 'one-character-changed')!;
        const error = (await parseRecoveryKey(v.input).catch((e: unknown) => e)) as Error;
        for (const group of v.input.split('-')) expect(error.message).not.toContain(group);
    });
});
