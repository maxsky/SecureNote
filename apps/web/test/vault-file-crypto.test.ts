// 私密附件在浏览器里的分块加解密（app/features/attachments/core/vault-file-crypto.ts）。
// 加密格式本身在 packages/crypto 里用测试向量验证；这里测的是「按块读文件、拼成 Blob」这一层。
import {
    CHUNK_CIPHER_BYTES,
    CHUNK_PLAIN_BYTES,
    cipherSize,
    DecryptError,
    decryptBytes,
    generateDek,
    generateNoncePrefix,
} from '@securenote/crypto';
import { describe, expect, it } from 'vitest';
import { expectSameBytes } from './bytes';
import { type AttachmentKey, decryptToBlob, encryptToBlob } from '../app/features/attachments/core/vault-file-crypto';

function bytes(length: number, seed = 0): Uint8Array<ArrayBuffer> {
    const out = new Uint8Array(length);
    for (let i = 0; i < length; i++) out[i] = (i * 31 + seed + Math.floor(i / 251)) % 256;
    return out;
}

const key = (fields: Partial<AttachmentKey> = {}): AttachmentKey => ({
    dek: generateDek(),
    noncePrefix: generateNoncePrefix(),
    instanceId: 'instance-1',
    attachmentId: '00000000-0000-7000-8000-000000000001',
    ...fields,
});

const read = async (blob: Blob): Promise<Uint8Array> => new Uint8Array(await blob.arrayBuffer());

describe('私密附件的加解密', () => {
    it.each([
        ['空文件', 0],
        ['不足一块', 1234],
        ['恰好一块', CHUNK_PLAIN_BYTES],
        ['一块多一个字节', CHUNK_PLAIN_BYTES + 1],
        ['三块多', 3 * CHUNK_PLAIN_BYTES + 4567],
    ])('%s：加密后的大小符合规范，解密后与原文件相同', async (_name, size) => {
        const k = key();
        const data = bytes(size, 7);
        const progress: [number, number][] = [];
        const sealed = await encryptToBlob(new Blob([data]), k, (done, total) => progress.push([done, total]));
        expect(sealed.size).toBe(cipherSize(size));
        expect(sealed.type).toBe('application/octet-stream');
        expect(progress.at(-1)).toEqual([
            Math.max(1, Math.ceil(size / CHUNK_PLAIN_BYTES)),
            Math.max(1, Math.ceil(size / CHUNK_PLAIN_BYTES)),
        ]);

        const opened = await decryptToBlob(sealed, 'image/png', k);
        expect(opened.type).toBe('image/png');
        expectSameBytes(await read(opened), data);
    });

    it('与加密包的整体接口互通：这里加密的，那边能解', async () => {
        const k = key();
        const data = bytes(CHUNK_PLAIN_BYTES + 99, 3);
        const sealed = await read(await encryptToBlob(new Blob([data]), k));
        const opened = await decryptBytes(
            k.dek,
            k.noncePrefix,
            { instanceId: k.instanceId, attachmentId: k.attachmentId },
            sealed,
        );
        expectSameBytes(opened, data);
    });

    it('密文里看不到明文', async () => {
        const data = new TextEncoder().encode('这是一段很容易认出来的明文'.repeat(50));
        const sealed = await read(await encryptToBlob(new Blob([data]), key()));
        expect(Buffer.from(sealed).includes(Buffer.from('很容易认出来'))).toBe(false);
    });

    it('换了附件 id、实例、密钥、nonce 前缀：解不开', async () => {
        const k = key();
        const sealed = await encryptToBlob(new Blob([bytes(5000)]), k);
        const others: AttachmentKey[] = [
            { ...k, attachmentId: '00000000-0000-7000-8000-000000000002' },
            { ...k, instanceId: 'instance-2' },
            { ...k, dek: generateDek() },
            { ...k, noncePrefix: generateNoncePrefix() },
        ];
        for (const other of others) {
            await expect(decryptToBlob(sealed, '', other)).rejects.toBeInstanceOf(DecryptError);
        }
    });

    it('被截断、被改过、块的顺序被换过：整个失败', async () => {
        const k = key();
        const sealed = await encryptToBlob(new Blob([bytes(2 * CHUNK_PLAIN_BYTES + 500)]), k);
        // 少了最后一块
        await expect(decryptToBlob(sealed.slice(0, 2 * CHUNK_CIPHER_BYTES), '', k)).rejects.toBeInstanceOf(
            DecryptError,
        );
        // 少了几个字节
        await expect(decryptToBlob(sealed.slice(0, sealed.size - 3), '', k)).rejects.toBeInstanceOf(DecryptError);
        // 不可能的长度
        await expect(decryptToBlob(new Blob([new Uint8Array(5)]), '', k)).rejects.toBeInstanceOf(DecryptError);
        // 前两块对调
        const swapped = new Blob([
            sealed.slice(CHUNK_CIPHER_BYTES, 2 * CHUNK_CIPHER_BYTES),
            sealed.slice(0, CHUNK_CIPHER_BYTES),
            sealed.slice(2 * CHUNK_CIPHER_BYTES),
        ]);
        await expect(decryptToBlob(swapped, '', k)).rejects.toBeInstanceOf(DecryptError);
        // 改一个字节
        const raw = await read(sealed);
        raw[CHUNK_CIPHER_BYTES + 10] = raw[CHUNK_CIPHER_BYTES + 10]! ^ 1;
        await expect(decryptToBlob(new Blob([raw as Uint8Array<ArrayBuffer>]), '', k)).rejects.toBeInstanceOf(
            DecryptError,
        );
    });
});
