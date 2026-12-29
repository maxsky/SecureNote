import negativeVectors from '@securenote/shared/vectors/negative.json' with { type: 'json' };
import { beforeAll, describe, expect, it } from 'vitest';
import {
    CHUNK_CIPHER_BYTES,
    decryptBytes,
    decryptChunk,
    DecryptError,
    encryptBytes,
    type EnvelopeKind,
    openEnvelope,
} from '../src';
import { fromHex, patternBytes, sha256Hex, toAad, toHex } from './helpers';

// 每一组都先确认基准能正常解密，再确认反例全部失败。
// 只检查「失败」的话，实现整个写错了测试也会通过。

describe('信封：基准能解开', () => {
    for (const base of negativeVectors.envelope_bases) {
        it(`${base.name}：${base.note}`, async () => {
            const opened = await openEnvelope(
                base.kind as EnvelopeKind,
                fromHex(base.key_hex),
                fromHex(base.envelope_hex),
                toAad(base.aad),
            );
            expect(toHex(opened)).toBe(base.plaintext_hex);
        });
    }
});

describe('信封：反例全部解密失败', () => {
    it('覆盖换 id、换种类、换修订号、换实例 id、改一个字节、截断', () => {
        const names = negativeVectors.envelope_cases.map((c) => c.name);
        for (const required of [
            'other-item-id',
            'other-instance-id',
            'meta-opened-as-content',
            'meta-relabelled-as-content',
            'newer-revision',
            'older-revision',
            'ciphertext-byte-changed',
            'tag-byte-changed',
            'truncated-by-one-byte',
        ]) {
            expect(names, required).toContain(required);
        }
        // 每条反例都指向一个存在的基准
        const bases = new Set(negativeVectors.envelope_bases.map((b) => b.name));
        for (const c of negativeVectors.envelope_cases) expect(bases.has(c.base), c.name).toBe(true);
    });

    for (const c of negativeVectors.envelope_cases) {
        it(`${c.name}：${c.note}`, async () => {
            await expect(
                openEnvelope(c.kind as EnvelopeKind, fromHex(c.key_hex), fromHex(c.envelope_hex), toAad(c.aad)),
            ).rejects.toThrow(DecryptError);
        });
    }
});

describe('单个分块', () => {
    const base = negativeVectors.chunk_base;

    it('基准能解开', async () => {
        const opened = await decryptChunk(
            fromHex(base.dek_hex),
            fromHex(base.nonce_prefix_hex),
            { instanceId: base.instance_id, attachmentId: base.attachment_id },
            base.index,
            base.is_last,
            fromHex(base.ciphertext_hex),
        );
        expect(toHex(opened)).toBe(base.plaintext_hex);
    });

    for (const c of negativeVectors.chunk_cases) {
        it(`反例 ${c.name}：${c.note}`, async () => {
            await expect(
                decryptChunk(
                    fromHex(c.dek_hex),
                    fromHex(c.nonce_prefix_hex),
                    { instanceId: c.instance_id, attachmentId: c.attachment_id },
                    c.index,
                    c.is_last,
                    fromHex(c.ciphertext_hex),
                ),
            ).rejects.toThrow(DecryptError);
        });
    }
});

describe('多块的文件', () => {
    const base = negativeVectors.file_base;
    const dek = fromHex(base.dek_hex);
    const prefix = fromHex(base.nonce_prefix_hex);
    const aad = { instanceId: base.instance_id, attachmentId: base.attachment_id };
    let ciphertext: Uint8Array<ArrayBuffer>;

    beforeAll(async () => {
        const plaintext = patternBytes(base.plain_size);
        expect(sha256Hex(plaintext)).toBe(base.plaintext_sha256_hex);
        ciphertext = await encryptBytes(dek, prefix, aad, plaintext);
    });

    it('基准：按规则生成明文并加密，密文与向量一致，而且能解回来', async () => {
        expect(base.chunk_count).toBe(3);
        expect(ciphertext).toHaveLength(base.cipher_size);
        expect(sha256Hex(ciphertext)).toBe(base.ciphertext_sha256_hex);
        const decrypted = await decryptBytes(dek, prefix, aad, ciphertext);
        expect(sha256Hex(decrypted)).toBe(base.plaintext_sha256_hex);
    });

    it('覆盖重排分块、截断、多出一块、改一个字节', () => {
        const names = negativeVectors.file_cases.map((c) => c.name);
        for (const required of [
            'first-two-chunks-swapped',
            'last-chunk-dropped',
            'only-first-chunk',
            'truncated-inside-last-chunk',
            'last-chunk-repeated',
            'byte-changed-in-middle-chunk',
        ]) {
            expect(names, required).toContain(required);
        }
        expect(negativeVectors.file_chunk_cases.map((c) => c.name)).toContain('non-last-chunk-marked-last');
    });

    for (const c of negativeVectors.file_cases) {
        it(`反例 ${c.name}：${c.note}`, async () => {
            // 按向量的描述拼出被篡改的密文：基准密文的若干段依次拼接，必要时再改一个字节
            const tampered = new Uint8Array(c.segments.reduce((sum, s) => sum + s.length, 0));
            let at = 0;
            for (const s of c.segments) {
                tampered.set(ciphertext.subarray(s.offset, s.offset + s.length), at);
                at += s.length;
            }
            if (c.flip_byte_at !== null) tampered[c.flip_byte_at] = tampered[c.flip_byte_at]! ^ 0x01;
            expect(tampered).toHaveLength(c.tampered_cipher_size);
            expect(sha256Hex(tampered)).toBe(c.tampered_ciphertext_sha256_hex);

            await expect(decryptBytes(dek, prefix, aad, tampered)).rejects.toThrow(DecryptError);
        });
    }

    for (const c of negativeVectors.file_chunk_cases) {
        it(`单独解密其中一块的反例 ${c.name}：${c.note}`, async () => {
            const chunk = ciphertext.subarray(c.segment.offset, c.segment.offset + c.segment.length);
            await expect(decryptChunk(dek, prefix, aad, c.index, c.is_last, chunk)).rejects.toThrow(DecryptError);
        });
    }

    it('各块按原来的序号和末块标志单独解密是成功的', async () => {
        // 对照组：上面那些失败确实来自序号或标志不对，而不是这几块本身解不开
        const last = base.chunk_count - 1;
        for (let index = 0; index <= last; index++) {
            const start = index * CHUNK_CIPHER_BYTES;
            const end = index === last ? ciphertext.length : start + CHUNK_CIPHER_BYTES;
            const opened = await decryptChunk(dek, prefix, aad, index, index === last, ciphertext.subarray(start, end));
            expect(opened).toHaveLength(end - start - 16);
        }
    });
});
