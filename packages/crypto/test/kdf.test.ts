import * as nodeCrypto from 'node:crypto';
import kdfVectors from '@securenote/shared/vectors/kdf.json' with { type: 'json' };
import { describe, expect, it } from 'vitest';
import {
    argon2id,
    assertKdfParams,
    DEFAULT_KDF_PARAMS,
    deriveLoginAuth,
    fromBase64Url,
    generateSalt,
    HKDF_INFO_PREFIX,
    hkdfSha256,
    KDF_FLOOR,
    type KdfParams,
    LOGIN_AUTH_LABEL,
    UnsupportedKdfParamsError,
    WeakKdfParamsError,
} from '../src';

const toHex = (bytes: Uint8Array): string => Buffer.from(bytes).toString('hex');
const fromHex = (hex: string): Uint8Array<ArrayBuffer> => new Uint8Array(Buffer.from(hex, 'hex'));

const vectors = kdfVectors.vectors.map((v) => ({ ...v, kdf: v.kdf as KdfParams }));
const SALT = 'AAECAwQFBgcICQoLDA0ODw';

describe('测试向量文件本身', () => {
    it('至少有一组中文口令', () => {
        expect(vectors.some((v) => /[一-鿿]/.test(v.password))).toBe(true);
    });

    it('同一个值的几种写法互相一致', () => {
        for (const v of vectors) {
            expect(toHex(new TextEncoder().encode(v.password)), v.name).toBe(v.password_utf8_hex);
            expect(toHex(fromBase64Url(v.salt_base64url)), v.name).toBe(v.salt_hex);
            expect(toHex(fromBase64Url(v.login_auth_base64url)), v.name).toBe(v.login_auth_hex);
        }
    });

    it('HKDF 的 info 与服务端是同一种格式：securenote/v1/<标签>', () => {
        // 服务端 apps/server/src/infra/crypto.ts 的 hkdf(secret, label) 用的是 `securenote/v1/${label}`
        expect(HKDF_INFO_PREFIX).toBe('securenote/v1/');
        expect(`${HKDF_INFO_PREFIX}${LOGIN_AUTH_LABEL}`).toBe('securenote/v1/login-auth');
        expect(kdfVectors.hkdf_info.login_auth).toBe(`${HKDF_INFO_PREFIX}${LOGIN_AUTH_LABEL}`);
    });
});

describe('与测试向量逐字节一致', () => {
    for (const v of vectors) {
        it(`${v.name}：${v.note}`, async () => {
            const master = await argon2id(v.password, fromHex(v.salt_hex), v.kdf);
            expect(toHex(master)).toBe(v.argon2id_hex);
            expect(toHex(await hkdfSha256(master, LOGIN_AUTH_LABEL))).toBe(v.login_auth_hex);
            expect(await deriveLoginAuth(v.password, v.salt_base64url, v.kdf)).toBe(v.login_auth_base64url);
        });
    }
});

// 向量文件里的期望值应当能由一个与 libsodium 无关的实现重新算出来。
// node:crypto 的 Argon2 需要较新的 Node（24.7 起），旧版本上跳过这一组。
describe.skipIf(typeof nodeCrypto.argon2Sync !== 'function')('向量与独立实现（node:crypto）一致', () => {
    for (const v of vectors) {
        it(v.name, () => {
            const master = nodeCrypto.argon2Sync('argon2id', {
                message: Buffer.from(v.password_utf8_hex, 'hex'),
                nonce: Buffer.from(v.salt_hex, 'hex'),
                parallelism: v.kdf.parallelism,
                tagLength: 32,
                memory: v.kdf.memory_kib,
                passes: v.kdf.iterations,
            });
            expect(master.toString('hex')).toBe(v.argon2id_hex);
            const info = Buffer.from(kdfVectors.hkdf_info.login_auth, 'utf8');
            const loginAuth = Buffer.from(nodeCrypto.hkdfSync('sha256', master, Buffer.alloc(0), info, 32));
            expect(loginAuth.toString('hex')).toBe(v.login_auth_hex);
        });
    }
});

describe('默认参数', () => {
    it('内存 64 MiB、迭代 3 次、并行度 1', () => {
        expect(DEFAULT_KDF_PARAMS).toEqual({ alg: 'argon2id', memory_kib: 65536, iterations: 3, parallelism: 1 });
    });

    it('不传参数时用默认参数', async () => {
        const v = vectors.find((x) => x.name === 'ascii-default')!;
        expect(await deriveLoginAuth(v.password, v.salt_base64url)).toBe(v.login_auth_base64url);
    });
});

describe('参数下限', () => {
    it('下限是 32 MiB、2 次', () => {
        expect(KDF_FLOOR).toEqual({ memoryKib: 32768, iterations: 2 });
    });

    it('内存低于下限时拒绝', async () => {
        const weak: KdfParams = { ...DEFAULT_KDF_PARAMS, memory_kib: 32767 };
        expect(() => assertKdfParams(weak)).toThrow(WeakKdfParamsError);
        await expect(deriveLoginAuth('password', SALT, weak)).rejects.toThrow(WeakKdfParamsError);
    });

    it('迭代次数低于下限时拒绝', async () => {
        const weak: KdfParams = { ...DEFAULT_KDF_PARAMS, iterations: 1 };
        expect(() => assertKdfParams(weak)).toThrow(WeakKdfParamsError);
        await expect(deriveLoginAuth('password', SALT, weak)).rejects.toThrow(WeakKdfParamsError);
    });

    it('恰好等于下限时接受', () => {
        expect(() => assertKdfParams({ ...DEFAULT_KDF_PARAMS, memory_kib: 32768, iterations: 2 })).not.toThrow();
    });

    it('弱参数在做任何计算之前就被拒绝，盐不合法也一样', async () => {
        const weak: KdfParams = { ...DEFAULT_KDF_PARAMS, memory_kib: 8 };
        await expect(deriveLoginAuth('password', '不是盐', weak)).rejects.toThrow(WeakKdfParamsError);
    });
});

describe('不能计算的参数', () => {
    const cases: Array<[string, KdfParams]> = [
        ['算法不认识', { ...DEFAULT_KDF_PARAMS, alg: 'scrypt' as 'argon2id' }],
        ['并行度不是 1', { ...DEFAULT_KDF_PARAMS, parallelism: 4 }],
        ['内存不是整数', { ...DEFAULT_KDF_PARAMS, memory_kib: 65536.5 }],
        ['迭代次数不是数字', { ...DEFAULT_KDF_PARAMS, iterations: '3' as unknown as number }],
        ['内存超出上限', { ...DEFAULT_KDF_PARAMS, memory_kib: 8 * 1024 * 1024 }],
        ['迭代次数超出上限', { ...DEFAULT_KDF_PARAMS, iterations: 1_000_000 }],
    ];
    for (const [name, params] of cases) {
        it(name, async () => {
            await expect(deriveLoginAuth('password', SALT, params)).rejects.toThrow(UnsupportedKdfParamsError);
        });
    }

    it('盐不是 16 字节', async () => {
        await expect(deriveLoginAuth('password', 'AAECAwQFBgc', DEFAULT_KDF_PARAMS)).rejects.toThrow(
            UnsupportedKdfParamsError,
        );
    });

    it('盐不是 Base64URL', async () => {
        await expect(deriveLoginAuth('password', 'AAECAwQFBgcICQoLDA0ODw==', DEFAULT_KDF_PARAMS)).rejects.toThrow(
            UnsupportedKdfParamsError,
        );
    });
});

describe('generateSalt', () => {
    it('是 16 字节的 Base64URL，每次不同', () => {
        const a = generateSalt();
        const b = generateSalt();
        expect(a).toMatch(/^[A-Za-z0-9_-]{22}$/);
        expect(fromBase64Url(a)).toHaveLength(16);
        expect(a).not.toBe(b);
    });
});
