// 口令派生参数的检查。主密码和二级密码用的是同一套规则（docs/06-crypto-spec.md 第 1.1、1.2 节）。
import { KDF_CEILING, KDF_FLOOR } from '../config';
import { AppError } from '../errors';
import { fromBase64Url } from '../infra/crypto';

export interface KdfParams {
    alg: 'argon2id';
    memory_kib: number;
    iterations: number;
    parallelism: number;
}

export const SALT_BYTES = 16;
/** 认证值：口令（或恢复密钥）经 HKDF 派生出来、发给服务端的那 32 字节 */
export const AUTH_VALUE_BYTES = 32;

/** 参数既不能弱到容易离线破解，也不能强到客户端自己都算不了。服务端在入口处拒绝，不把这样的参数存下来。 */
export function assertKdfAcceptable(kdf: KdfParams): void {
    if (kdf.memory_kib < KDF_FLOOR.memoryKib || kdf.iterations < KDF_FLOOR.iterations) {
        throw new AppError(400, 'invalid_request', 'The KDF parameters are below the allowed minimum', {
            min_memory_kib: KDF_FLOOR.memoryKib,
            min_iterations: KDF_FLOOR.iterations,
        });
    }
    if (
        kdf.memory_kib > KDF_CEILING.memoryKib ||
        kdf.iterations > KDF_CEILING.iterations ||
        kdf.parallelism !== KDF_CEILING.parallelism
    ) {
        throw new AppError(400, 'invalid_request', 'The KDF parameters exceed what clients can compute', {
            max_memory_kib: KDF_CEILING.memoryKib,
            max_iterations: KDF_CEILING.iterations,
            parallelism: KDF_CEILING.parallelism,
        });
    }
}

export function assertSalt(salt: string): void {
    const bytes = fromBase64Url(salt);
    if (!bytes || bytes.length !== SALT_BYTES) throw new AppError(400, 'invalid_request', 'The salt must be 16 bytes');
}

/** 取出认证值的字节。形状不对时返回 null：验证时按「不匹配」处理，写入时由调用方报错。 */
export function authValueBytes(value: string): Uint8Array | null {
    const bytes = fromBase64Url(value);
    return bytes && bytes.length === AUTH_VALUE_BYTES ? bytes : null;
}
