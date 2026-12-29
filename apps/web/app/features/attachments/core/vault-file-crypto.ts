// 私密附件在浏览器里的加解密（docs/11-attachments.md 第 6 节，docs/06-crypto-spec.md 第 5.3 节）。
//
// 文件按 1 MiB 一块加密，每块独立可解。加密出来的每一块立刻包成一个 Blob：
// 浏览器把大的 Blob 放在磁盘上，这样加密一个几百 MB 的视频时，内存里同时只有一两块。
//
// 这个文件引入了 libsodium，只能由私密笔记本的代码按需加载，不能出现在首屏和普通区的包里。
import {
    CHUNK_CIPHER_BYTES,
    CHUNK_PLAIN_BYTES,
    chunkCount,
    cipherSize,
    decryptChunk,
    DecryptError,
    encryptChunk,
    plainSize,
} from '@securenote/crypto';

/** 加解密一个附件要用到的东西。 */
export interface AttachmentKey {
    /** 这个附件自己的密钥 */
    dek: Uint8Array;
    /** 分块加密的 nonce 前缀，19 字节。同一把密钥下，内容变了必须换新的前缀 */
    noncePrefix: Uint8Array;
    instanceId: string;
    attachmentId: string;
}

export type Progress = (done: number, total: number) => void;

const bytesOf = async (blob: Blob): Promise<Uint8Array> => new Uint8Array(await blob.arrayBuffer());

/** 加密一个文件，得到分块密文直接拼接成的 Blob（没有文件头），大小正好是 cipherSize(文件大小)。 */
export async function encryptToBlob(file: Blob, key: AttachmentKey, onProgress?: Progress): Promise<Blob> {
    const count = chunkCount(file.size);
    const aad = { instanceId: key.instanceId, attachmentId: key.attachmentId };
    const parts: Blob[] = [];
    for (let index = 0; index < count; index++) {
        const plain = await bytesOf(file.slice(index * CHUNK_PLAIN_BYTES, (index + 1) * CHUNK_PLAIN_BYTES));
        const sealed = await encryptChunk(key.dek, key.noncePrefix, aad, index, index === count - 1, plain);
        plain.fill(0);
        parts.push(new Blob([sealed as Uint8Array<ArrayBuffer>]));
        onProgress?.(index + 1, count);
    }
    const out = new Blob(parts, { type: 'application/octet-stream' });
    if (out.size !== cipherSize(file.size)) throw new Error('Unexpected size after encryption');
    return out;
}

/**
 * 解密分块密文，得到原来的文件。任何一块不对（被改过、被截断、顺序被换过）都整个失败，
 * 不返回已经解出来的部分。type 是解密之后这个文件的类型（来自加密的元数据）。
 */
export async function decryptToBlob(
    cipher: Blob,
    type: string,
    key: AttachmentKey,
    onProgress?: Progress,
): Promise<Blob> {
    let total: number;
    try {
        total = plainSize(cipher.size);
    } catch {
        // 长度本身就不可能是一个合法的密文
        throw new DecryptError();
    }
    const count = chunkCount(total);
    const aad = { instanceId: key.instanceId, attachmentId: key.attachmentId };
    const parts: Blob[] = [];
    for (let index = 0; index < count; index++) {
        const sealed = await bytesOf(cipher.slice(index * CHUNK_CIPHER_BYTES, (index + 1) * CHUNK_CIPHER_BYTES));
        const plain = await decryptChunk(key.dek, key.noncePrefix, aad, index, index === count - 1, sealed);
        parts.push(new Blob([plain as Uint8Array<ArrayBuffer>]));
        onProgress?.(index + 1, count);
    }
    return new Blob(parts, { type });
}
