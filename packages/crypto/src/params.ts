// 口令派生的参数、下限和盐。这个文件不引用 libsodium，主线程可以直接用（见 lite.ts）。
// 规范见 docs/06-crypto-spec.md 第 1、1.1 节。
import { toBase64Url } from './base64url';

/** Argon2id 的参数。字段名与接口契约里的 KdfParams 一致。 */
export interface KdfParams {
    alg: 'argon2id';
    /** 内存，单位 KiB */
    memory_kib: number;
    iterations: number;
    parallelism: number;
}

/** 默认参数：内存 64 MiB、迭代 3 次、并行度 1。 */
export const DEFAULT_KDF_PARAMS: Readonly<KdfParams> = Object.freeze({
    alg: 'argon2id',
    memory_kib: 64 * 1024,
    iterations: 3,
    parallelism: 1,
});

/**
 * 参数下限。参数由服务端下发，低于下限时客户端拒绝继续，
 * 防止恶意服务端用弱参数换取容易离线破解的认证值。
 */
export const KDF_FLOOR = Object.freeze({
    memoryKib: 32 * 1024,
    iterations: 2,
});

/**
 * 参数上限。规范没有规定，是本实现的资源保护：
 * 超出后浏览器要么分配不出内存，要么算不完，与其卡死不如明确拒绝。
 */
export const KDF_CEILING = Object.freeze({
    memoryKib: 1024 * 1024,
    iterations: 64,
});

/** 盐的长度（字节）。 */
export const SALT_BYTES = 16;

/** 服务端下发的参数低于内置下限。 */
export class WeakKdfParamsError extends Error {
    constructor(readonly params: KdfParams) {
        super(
            `KDF parameters below the allowed minimum: memory ${params.memory_kib} KiB (minimum ${KDF_FLOOR.memoryKib}), ` +
                `${params.iterations} iterations (minimum ${KDF_FLOOR.iterations})`,
        );
        this.name = 'WeakKdfParamsError';
    }
}

/** 参数不是本实现能计算的：算法不认识、并行度不是 1、数值不是整数或超出上限、盐的长度不对。 */
export class UnsupportedKdfParamsError extends Error {
    constructor(message: string) {
        super(message);
        this.name = 'UnsupportedKdfParamsError';
    }
}

/**
 * 检查参数能否使用。低于下限抛出 WeakKdfParamsError，其它不能计算的情况抛出 UnsupportedKdfParamsError。
 * 参数来自服务端，所以这里不信任它的类型。
 */
export function assertKdfParams(kdf: KdfParams): void {
    if ((kdf.alg as string) !== 'argon2id') {
        throw new UnsupportedKdfParamsError(`Unsupported key derivation algorithm: ${String(kdf.alg)}`);
    }
    if (!Number.isInteger(kdf.memory_kib) || !Number.isInteger(kdf.iterations) || !Number.isInteger(kdf.parallelism)) {
        throw new UnsupportedKdfParamsError('KDF parameters must be integers');
    }
    if (kdf.memory_kib < KDF_FLOOR.memoryKib || kdf.iterations < KDF_FLOOR.iterations) {
        throw new WeakKdfParamsError(kdf);
    }
    if (kdf.memory_kib > KDF_CEILING.memoryKib || kdf.iterations > KDF_CEILING.iterations) {
        throw new UnsupportedKdfParamsError(
            `KDF parameters exceed what this client supports: memory ${kdf.memory_kib} KiB, ${kdf.iterations} iterations`,
        );
    }
    // libsodium 的 crypto_pwhash 固定并行度为 1
    if (kdf.parallelism !== 1) {
        throw new UnsupportedKdfParamsError(`Only parallelism 1 is supported, got ${kdf.parallelism}`);
    }
}

/** 生成一个新的盐：16 字节随机数的 Base64URL。 */
export function generateSalt(): string {
    return toBase64Url(crypto.getRandomValues(new Uint8Array(SALT_BYTES)));
}
