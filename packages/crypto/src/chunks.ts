// 附件内容的分块加解密。规范见 docs/06-crypto-spec.md 第 5.3 节；尺寸换算见 chunk-layout.ts。
//
// 每块独立加密（XChaCha20-Poly1305），可以只下载并解密中间的某几块：
//
//   nonce        = 前缀（19 字节，每个附件随机生成一次）‖ 块序号（4 字节，大端）‖ 末块标志（1 字节）
//   附加认证数据 = "securenote/v1|chunk|<instance_id>|<附件 id>|<块序号>|<末块标志>" 的 UTF-8
//
// 块序号和末块标志同时在 nonce 和附加认证数据里，所以块不能被重排，文件不能被截断，也不能在后面多接一块。
//
// 这里的 nonce 不是随机的，它由前缀、序号和标志算出来。所以同一个前缀只能用于一个附件的一次加密：
// 重新加密（哪怕只是重传时内容变了）必须换新的前缀，否则同一个 nonce 会用在两段不同的明文上。
import {
    CHUNK_CIPHER_BYTES,
    CHUNK_PLAIN_BYTES,
    CHUNK_TAG_BYTES,
    chunkCount,
    cipherSize,
    MAX_CHUNK_COUNT,
    NONCE_PREFIX_BYTES,
    plainSize,
} from './chunk-layout';
import { AAD_PREFIX, assertAadField } from './envelope-format';
import { DecryptError } from './errors';
import { AEAD_NONCE_BYTES, aeadDecrypt, aeadEncrypt } from './internal/aead';

/** 附件分块所在的位置。 */
export interface ChunkAad {
    instanceId: string;
    attachmentId: string;
}

/** 算出这一块的 nonce 和附加认证数据。参数不合法时抛出 TypeError。 */
function chunkNonceAndAad(
    noncePrefix: Uint8Array,
    aad: ChunkAad,
    index: number,
    isLast: boolean,
): { nonce: Uint8Array<ArrayBuffer>; aadBytes: Uint8Array<ArrayBuffer> } {
    if (noncePrefix.length !== NONCE_PREFIX_BYTES) {
        throw new TypeError(`The nonce prefix must be ${NONCE_PREFIX_BYTES} bytes`);
    }
    if (!Number.isInteger(index) || index < 0 || index >= MAX_CHUNK_COUNT) {
        throw new TypeError('The chunk index must be a non-negative integer that fits in 4 bytes');
    }
    assertAadField(aad.instanceId, 'instance id');
    assertAadField(aad.attachmentId, 'attachment id');

    const flag = isLast ? 1 : 0;
    const nonce = new Uint8Array(AEAD_NONCE_BYTES);
    nonce.set(noncePrefix);
    new DataView(nonce.buffer).setUint32(NONCE_PREFIX_BYTES, index, false);
    nonce[AEAD_NONCE_BYTES - 1] = flag;
    const aadBytes = new TextEncoder().encode(
        `${AAD_PREFIX}|chunk|${aad.instanceId}|${aad.attachmentId}|${index}|${flag}`,
    );
    return { nonce, aadBytes };
}

/**
 * 明文分块的长度是否符合分块规则：非末块必须正好 1 MiB；
 * 末块不超过 1 MiB，而且只有第 0 块可以是空的（0 字节的文件）。
 */
function isValidPlainLength(length: number, index: number, isLast: boolean): boolean {
    if (!isLast) return length === CHUNK_PLAIN_BYTES;
    return length <= CHUNK_PLAIN_BYTES && (length > 0 || index === 0);
}

/**
 * 加密一个分块，返回「密文 ‖ 16 字节标签」。
 *
 * @param dek 该附件的 DEK
 * @param noncePrefix 该附件的 nonce 前缀（generateNoncePrefix 生成，存在附件行上）
 * @param index 块序号，从 0 开始
 * @param isLast 是否是末块
 * @param plaintext 这一块的明文。非末块必须正好 1 MiB
 */
export async function encryptChunk(
    dek: Uint8Array,
    noncePrefix: Uint8Array,
    aad: ChunkAad,
    index: number,
    isLast: boolean,
    plaintext: Uint8Array,
): Promise<Uint8Array> {
    const { nonce, aadBytes } = chunkNonceAndAad(noncePrefix, aad, index, isLast);
    if (!isValidPlainLength(plaintext.length, index, isLast)) {
        throw new TypeError(
            'Wrong chunk size: non-final chunks must be exactly 1 MiB, the final chunk at most 1 MiB, and only an empty file may have an empty final chunk',
        );
    }
    return aeadEncrypt(dek, nonce, plaintext, aadBytes);
}

/**
 * 解密一个分块。任何失败都是 DecryptError：长度不符合分块规则、密文或标签被改过、
 * 序号或末块标志与加密时不同、DEK、前缀或 id 对不上。
 * 调用方负责在用完后把返回值清零。
 */
export async function decryptChunk(
    dek: Uint8Array,
    noncePrefix: Uint8Array,
    aad: ChunkAad,
    index: number,
    isLast: boolean,
    ciphertext: Uint8Array,
): Promise<Uint8Array> {
    let derived: ReturnType<typeof chunkNonceAndAad>;
    try {
        derived = chunkNonceAndAad(noncePrefix, aad, index, isLast);
    } catch (cause) {
        throw new DecryptError({ cause });
    }
    if (
        ciphertext.length < CHUNK_TAG_BYTES ||
        !isValidPlainLength(ciphertext.length - CHUNK_TAG_BYTES, index, isLast)
    ) {
        throw new DecryptError();
    }
    return aeadDecrypt(dek, derived.nonce, ciphertext, derived.aadBytes);
}

/**
 * 一次加密整个文件，返回各密文分块的拼接（也就是 R2 对象的内容）。
 * 整个文件都在内存里，只适合小文件；大文件按块调用 encryptChunk。
 */
export async function encryptBytes(
    dek: Uint8Array,
    noncePrefix: Uint8Array,
    aad: ChunkAad,
    plaintext: Uint8Array,
): Promise<Uint8Array<ArrayBuffer>> {
    const count = chunkCount(plaintext.length);
    const output = new Uint8Array(cipherSize(plaintext.length));
    for (let index = 0; index < count; index++) {
        const isLast = index === count - 1;
        const start = index * CHUNK_PLAIN_BYTES;
        const end = isLast ? plaintext.length : start + CHUNK_PLAIN_BYTES;
        const sealed = await encryptChunk(dek, noncePrefix, aad, index, isLast, plaintext.subarray(start, end));
        output.set(sealed, index * CHUNK_CIPHER_BYTES);
    }
    return output;
}

/**
 * 一次解密整个文件。密文必须是完整的：块数和末块由密文的总长度决定，
 * 被截断、被重排、后面多接了一块、任何一块被改过，都抛出 DecryptError，而且不返回已经解出的部分。
 * 调用方负责在用完后把返回值清零。
 */
export async function decryptBytes(
    dek: Uint8Array,
    noncePrefix: Uint8Array,
    aad: ChunkAad,
    ciphertext: Uint8Array,
): Promise<Uint8Array<ArrayBuffer>> {
    let total: number;
    try {
        total = plainSize(ciphertext.length);
    } catch {
        throw new DecryptError();
    }
    const count = chunkCount(total);
    const output = new Uint8Array(total);
    try {
        for (let index = 0; index < count; index++) {
            const isLast = index === count - 1;
            const start = index * CHUNK_CIPHER_BYTES;
            const end = isLast ? ciphertext.length : start + CHUNK_CIPHER_BYTES;
            const plain = await decryptChunk(dek, noncePrefix, aad, index, isLast, ciphertext.subarray(start, end));
            output.set(plain, index * CHUNK_PLAIN_BYTES);
            plain.fill(0);
        }
    } catch (error) {
        output.fill(0);
        throw error;
    }
    return output;
}
