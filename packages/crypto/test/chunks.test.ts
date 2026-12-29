import chunkVectors from '@securenote/shared/vectors/chunks.json' with { type: 'json' };
import { describe, expect, it } from 'vitest';
import {
    CHUNK_CIPHER_BYTES,
    CHUNK_PLAIN_BYTES,
    CHUNK_TAG_BYTES,
    chunkCount,
    cipherSize,
    decryptBytes,
    decryptChunk,
    DecryptError,
    encryptBytes,
    encryptChunk,
    generateDek,
    generateNoncePrefix,
    NONCE_PREFIX_BYTES,
    plainSize,
} from '../src';
import { fromHex, patternBytes, sha256Hex, toHex, utf8 } from './helpers';

const AAD = { instanceId: 'instance-1', attachmentId: 'attachment-1' };

type FileVector = (typeof chunkVectors.vectors)[number];

/** 向量里的明文：小的直接给出，大的按规则生成。 */
function plaintextOf(v: FileVector): Uint8Array<ArrayBuffer> {
    return v.plaintext_source === 'inline' ? fromHex(v.plaintext_hex!) : patternBytes(v.plain_size);
}

describe('测试向量文件本身', () => {
    it('分块大小是规范里的 1 MiB，没有为了测试改小', () => {
        expect(chunkVectors.format.chunk_plain_bytes).toBe(1048576);
        expect(chunkVectors.format.chunk_cipher_bytes).toBe(1048592);
        expect(chunkVectors.format.tag_bytes).toBe(16);
        expect(chunkVectors.format.nonce_prefix_bytes).toBe(19);
        expect(CHUNK_PLAIN_BYTES).toBe(1048576);
        expect(CHUNK_CIPHER_BYTES).toBe(1048592);
        expect(CHUNK_TAG_BYTES).toBe(16);
        expect(NONCE_PREFIX_BYTES).toBe(19);
    });

    it('覆盖不足一块、恰好整块、多块三种情况', () => {
        const counts = new Map(chunkVectors.vectors.map((v) => [v.name, v.chunk_count]));
        expect(counts.get('under-one-chunk')).toBe(1);
        expect(counts.get('exactly-one-chunk')).toBe(1);
        expect(counts.get('exactly-two-chunks')).toBe(2);
        expect(counts.get('multi-chunk')).toBe(4);
        expect(chunkVectors.vectors.find((v) => v.name === 'exactly-one-chunk')!.plain_size).toBe(CHUNK_PLAIN_BYTES);
    });

    it('按规则生成的明文与向量给出的开头和 SHA-256 一致', () => {
        expect(toHex(patternBytes(512))).toBe(chunkVectors.plaintext_pattern.first_512_bytes_hex);
        for (const v of chunkVectors.vectors) {
            const plaintext = plaintextOf(v);
            expect(plaintext, v.name).toHaveLength(v.plain_size);
            expect(sha256Hex(plaintext), v.name).toBe(v.plaintext_sha256_hex);
        }
    });

    it('每块的偏移、长度、nonce 和附加认证数据符合规范的构造', () => {
        for (const v of chunkVectors.vectors) {
            expect(v.chunks, v.name).toHaveLength(v.chunk_count);
            v.chunks.forEach((chunk, i) => {
                const isLast = i === v.chunk_count - 1;
                expect(chunk.index).toBe(i);
                expect(chunk.is_last).toBe(isLast);
                expect(chunk.plain_offset).toBe(i * 1048576);
                expect(chunk.cipher_offset).toBe(i * 1048592);
                expect(chunk.cipher_length).toBe(chunk.plain_length + 16);
                if (!isLast) expect(chunk.plain_length).toBe(1048576);
                // nonce = 前缀（19 字节）‖ 序号（4 字节大端）‖ 末块标志
                const expectedNonce = v.nonce_prefix_hex + i.toString(16).padStart(8, '0') + (isLast ? '01' : '00');
                expect(chunk.nonce_hex, `${v.name} 第 ${i} 块`).toBe(expectedNonce);
                expect(chunk.aad_utf8, `${v.name} 第 ${i} 块`).toBe(
                    `securenote/v1|chunk|${v.instance_id}|${v.attachment_id}|${i}|${isLast ? 1 : 0}`,
                );
            });
            const total = v.chunks.reduce((sum, chunk) => sum + chunk.cipher_length, 0);
            expect(total, v.name).toBe(v.cipher_size);
        }
    });
});

describe('尺寸换算', () => {
    for (const c of chunkVectors.size_cases) {
        it(`${c.plain_size} 字节（${c.note}）→ ${c.chunk_count} 块，密文 ${c.cipher_size} 字节`, () => {
            expect(chunkCount(c.plain_size)).toBe(c.chunk_count);
            expect(cipherSize(c.plain_size)).toBe(c.cipher_size);
            expect(plainSize(c.cipher_size)).toBe(c.plain_size);
        });
    }

    it('0 字节的文件算 1 个空的末块', () => {
        expect(chunkCount(0)).toBe(1);
        expect(cipherSize(0)).toBe(16);
        expect(plainSize(16)).toBe(0);
    });

    it('一个 R2 上传分片是 8 个密文分块', () => {
        expect(8 * CHUNK_CIPHER_BYTES).toBe(8_388_736);
        expect(cipherSize(8 * CHUNK_PLAIN_BYTES)).toBe(8_388_736);
    });

    for (const c of chunkVectors.invalid_cipher_sizes) {
        it(`拒绝不可能出现的密文长度 ${c.cipher_size}（${c.note}）`, async () => {
            expect(() => plainSize(c.cipher_size)).toThrow(RangeError);
            // 整体解密在动用密钥之前就按长度拒绝。这里的长度最多 2 MiB 多一点，直接分配一块全 0 的密文
            await expect(
                decryptBytes(generateDek(), generateNoncePrefix(), AAD, new Uint8Array(c.cipher_size)),
            ).rejects.toThrow(DecryptError);
        });
    }

    it('长度不是非负整数时拒绝', () => {
        for (const bad of [-1, 1.5, NaN, Infinity]) {
            expect(() => chunkCount(bad), String(bad)).toThrow(RangeError);
            expect(() => cipherSize(bad), String(bad)).toThrow(RangeError);
            expect(() => plainSize(bad), String(bad)).toThrow(RangeError);
        }
    });
});

describe('与测试向量逐字节一致', () => {
    for (const v of chunkVectors.vectors) {
        it(`${v.name}：${v.note}`, async () => {
            const dek = fromHex(v.dek_hex);
            const prefix = fromHex(v.nonce_prefix_hex);
            const aad = { instanceId: v.instance_id, attachmentId: v.attachment_id };
            const plaintext = plaintextOf(v);

            // 整体加密
            const ciphertext = await encryptBytes(dek, prefix, aad, plaintext);
            expect(ciphertext).toHaveLength(v.cipher_size);
            expect(sha256Hex(ciphertext)).toBe(v.ciphertext_sha256_hex);
            if (v.ciphertext_hex !== null) expect(toHex(ciphertext)).toBe(v.ciphertext_hex);

            // 逐块加密、逐块解密：每块都能单独处理
            for (const chunk of v.chunks) {
                const plain = plaintext.subarray(chunk.plain_offset, chunk.plain_offset + chunk.plain_length);
                const sealed = await encryptChunk(dek, prefix, aad, chunk.index, chunk.is_last, plain);
                expect(sealed).toHaveLength(chunk.cipher_length);
                expect(sha256Hex(sealed)).toBe(chunk.ciphertext_sha256_hex);
                expect(toHex(sealed.subarray(sealed.length - 16))).toBe(chunk.tag_hex);
                if (chunk.ciphertext_hex !== null) expect(toHex(sealed)).toBe(chunk.ciphertext_hex);

                const fromFile = ciphertext.subarray(chunk.cipher_offset, chunk.cipher_offset + chunk.cipher_length);
                const opened = await decryptChunk(dek, prefix, aad, chunk.index, chunk.is_last, fromFile);
                expect(sha256Hex(opened)).toBe(sha256Hex(plain));
            }

            // 整体解密
            const decrypted = await decryptBytes(dek, prefix, aad, ciphertext);
            expect(decrypted).toHaveLength(v.plain_size);
            expect(sha256Hex(decrypted)).toBe(v.plaintext_sha256_hex);
        });
    }
});

describe('encryptChunk / decryptChunk', () => {
    it('nonce 前缀是 19 字节的随机数，每次不同', () => {
        const a = generateNoncePrefix();
        const b = generateNoncePrefix();
        expect(a).toHaveLength(19);
        expect(toHex(a)).not.toBe(toHex(b));
    });

    it('同样的明文，序号或末块标志不同，密文就不同', async () => {
        const dek = generateDek();
        const prefix = generateNoncePrefix();
        const plain = utf8('same bytes');
        const variants = new Set<string>();
        for (const [index, isLast] of [
            [0, true],
            [1, true],
            [255, true],
            [256, true],
        ] as const) {
            variants.add(toHex(await encryptChunk(dek, prefix, AAD, index, isLast, plain)));
        }
        expect(variants.size).toBe(4);
    });

    it('非末块必须正好 1 MiB', async () => {
        const dek = generateDek();
        const prefix = generateNoncePrefix();
        await expect(encryptChunk(dek, prefix, AAD, 0, false, new Uint8Array(100))).rejects.toThrow(TypeError);
        await expect(encryptChunk(dek, prefix, AAD, 0, false, new Uint8Array(CHUNK_PLAIN_BYTES + 1))).rejects.toThrow(
            TypeError,
        );
        const full = await encryptChunk(dek, prefix, AAD, 0, false, new Uint8Array(CHUNK_PLAIN_BYTES));
        expect(full).toHaveLength(CHUNK_CIPHER_BYTES);
    });

    it('末块不超过 1 MiB；只有第 0 块可以是空的', async () => {
        const dek = generateDek();
        const prefix = generateNoncePrefix();
        await expect(encryptChunk(dek, prefix, AAD, 0, true, new Uint8Array(CHUNK_PLAIN_BYTES + 1))).rejects.toThrow(
            TypeError,
        );
        await expect(encryptChunk(dek, prefix, AAD, 1, true, new Uint8Array(0))).rejects.toThrow(TypeError);
        const empty = await encryptChunk(dek, prefix, AAD, 0, true, new Uint8Array(0));
        expect(empty).toHaveLength(16);
        expect(await decryptChunk(dek, prefix, AAD, 0, true, empty)).toHaveLength(0);
        // 解密一侧同样不接受「第 1 块是空的末块」
        await expect(decryptChunk(dek, prefix, AAD, 1, true, empty)).rejects.toThrow(DecryptError);
    });

    it('参数不合法时：加密抛出 TypeError，解密抛出 DecryptError', async () => {
        const dek = generateDek();
        const prefix = generateNoncePrefix();
        const data = utf8('x');
        const sealed = await encryptChunk(dek, prefix, AAD, 0, true, data);
        const bad: Array<[string, Parameters<typeof encryptChunk>]> = [
            ['DEK 不是 32 字节', [dek.subarray(0, 16), prefix, AAD, 0, true, data]],
            ['前缀不是 19 字节', [dek, prefix.subarray(0, 18), AAD, 0, true, data]],
            ['序号是负数', [dek, prefix, AAD, -1, true, data]],
            ['序号不是整数', [dek, prefix, AAD, 0.5, true, data]],
            ['序号放不进 4 个字节', [dek, prefix, AAD, 2 ** 32, true, data]],
            ['附件 id 为空', [dek, prefix, { ...AAD, attachmentId: '' }, 0, true, data]],
            ['实例 id 里有分隔符', [dek, prefix, { ...AAD, instanceId: 'a|b' }, 0, true, data]],
        ];
        for (const [name, args] of bad) {
            await expect(encryptChunk(...args), name).rejects.toThrow(TypeError);
            const [d, p, a, index, isLast] = args;
            await expect(decryptChunk(d, p, a, index, isLast, sealed), name).rejects.toThrow(DecryptError);
        }
    });

    it('序号可以到 2^32 − 1', async () => {
        const dek = generateDek();
        const prefix = generateNoncePrefix();
        const sealed = await encryptChunk(dek, prefix, AAD, 2 ** 32 - 1, true, utf8('x'));
        expect(toHex(await decryptChunk(dek, prefix, AAD, 2 ** 32 - 1, true, sealed))).toBe(toHex(utf8('x')));
    });
});

describe('encryptBytes / decryptBytes', () => {
    it('小文件：加密后能解回来，密文比明文多 16 字节', async () => {
        const dek = generateDek();
        const prefix = generateNoncePrefix();
        const plain = utf8('一个很小的附件');
        const cipher = await encryptBytes(dek, prefix, AAD, plain);
        expect(cipher).toHaveLength(plain.length + 16);
        expect(toHex(await decryptBytes(dek, prefix, AAD, cipher))).toBe(toHex(plain));
    });

    it('空文件：密文是 16 字节的标签，而且会被认证', async () => {
        const dek = generateDek();
        const prefix = generateNoncePrefix();
        const cipher = await encryptBytes(dek, prefix, AAD, new Uint8Array(0));
        expect(cipher).toHaveLength(16);
        expect(await decryptBytes(dek, prefix, AAD, cipher)).toHaveLength(0);
        await expect(decryptBytes(generateDek(), prefix, AAD, cipher)).rejects.toThrow(DecryptError);
        await expect(decryptBytes(dek, prefix, { ...AAD, attachmentId: 'other' }, cipher)).rejects.toThrow(
            DecryptError,
        );
    });

    it('不修改传入的明文和密文', async () => {
        const dek = generateDek();
        const prefix = generateNoncePrefix();
        const plain = patternBytes(5000);
        const plainBefore = sha256Hex(plain);
        const cipher = await encryptBytes(dek, prefix, AAD, plain);
        const cipherBefore = sha256Hex(cipher);
        await decryptBytes(dek, prefix, AAD, cipher);
        expect(sha256Hex(plain)).toBe(plainBefore);
        expect(sha256Hex(cipher)).toBe(cipherBefore);
    });
});
