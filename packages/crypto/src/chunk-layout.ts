// 附件分块的尺寸换算。规范见 docs/06-crypto-spec.md 第 5.3 节。
// 这个文件不引用 libsodium：主线程规划上传（算密文长度、分片数）时可以直接用（见 lite.ts）。
//
// 分块规则：明文每 1 MiB 一块，每块密文比明文多 16 字节的认证标签，密文分块直接拼接、没有文件头。
// 末块可以更短。一个文件恰好只有一种分法：
//
//   - 0 字节的文件是 1 个空的末块（密文只有 16 字节的标签），这样空文件也有东西可认证；
//   - 其它文件的末块至少有 1 字节。明文恰好是整数个 1 MiB 时，最后那个满块就是末块，后面不再跟空块。
import { randomBytes } from './random';

/** 明文分块的大小：1 MiB。 */
export const CHUNK_PLAIN_BYTES = 1048576;

/** 每块的认证标签长度。 */
export const CHUNK_TAG_BYTES = 16;

/** 密文分块的大小：明文分块加 16 字节标签。 */
export const CHUNK_CIPHER_BYTES = 1048592;

/** 每个附件的 nonce 前缀长度。 */
export const NONCE_PREFIX_BYTES = 19;

/** 块序号在 nonce 里占 4 字节，所以最多这么多块（约 4 PiB，远超任何实际的附件）。 */
export const MAX_CHUNK_COUNT = 0x1_0000_0000;

/** 生成一个附件的 nonce 前缀：19 字节随机数。每个附件生成一次，存在附件行上。 */
export function generateNoncePrefix(): Uint8Array<ArrayBuffer> {
    return randomBytes(NONCE_PREFIX_BYTES);
}

function assertSize(value: number, what: string): void {
    if (!Number.isSafeInteger(value) || value < 0) {
        throw new RangeError(`${what} must be a non-negative integer`);
    }
}

/** 明文长度 → 分块数。0 字节的文件算 1 个空的末块。 */
export function chunkCount(plainSize: number): number {
    assertSize(plainSize, 'plaintext size');
    const count = Math.max(1, Math.ceil(plainSize / CHUNK_PLAIN_BYTES));
    if (count > MAX_CHUNK_COUNT) throw new RangeError('File too large: the chunk index does not fit in 4 bytes');
    return count;
}

/** 明文长度 → 密文长度（各密文分块拼接后的总长度）。 */
export function cipherSize(plainSize: number): number {
    return plainSize + chunkCount(plainSize) * CHUNK_TAG_BYTES;
}

/**
 * 密文长度 → 明文长度。
 * 长度不可能来自合法的加密结果时抛出 RangeError：比标签还短、末块不足一个标签，
 * 或者满块后面跟着一个空的末块。
 */
export function plainSize(cipherSize: number): number {
    assertSize(cipherSize, 'ciphertext size');
    const fullChunks = Math.floor(cipherSize / CHUNK_CIPHER_BYTES);
    const rest = cipherSize % CHUNK_CIPHER_BYTES;
    if (fullChunks > MAX_CHUNK_COUNT || (fullChunks === MAX_CHUNK_COUNT && rest > 0)) {
        throw new RangeError('File too large: the chunk index does not fit in 4 bytes');
    }
    if (rest === 0) {
        if (fullChunks === 0) throw new RangeError('Invalid ciphertext size: at least one auth tag is required');
        return fullChunks * CHUNK_PLAIN_BYTES;
    }
    if (rest < CHUNK_TAG_BYTES)
        throw new RangeError('Invalid ciphertext size: the last chunk is shorter than an auth tag');
    // 只有整个文件是 0 字节时，末块才可以是空的
    if (rest === CHUNK_TAG_BYTES && fullChunks > 0) {
        throw new RangeError('Invalid ciphertext size: no empty last chunk may follow full chunks');
    }
    return fullChunks * CHUNK_PLAIN_BYTES + rest - CHUNK_TAG_BYTES;
}
