// 密钥派生：口令先过 Argon2id，再用 HKDF-SHA256 按标签分出各把密钥。
// 规范见 docs/06-crypto-spec.md 第 1、1.1、1.2、2、3 节。
//
// Argon2id 用 libsodium 的 crypto_pwhash；HKDF 用 WebCrypto（libsodium 的 JS 封装没有导出 HKDF）。
// 这段代码要算几百毫秒到一两秒，而且 libsodium 的体积不小，浏览器里应当放在 Web Worker 中调用。
import sodium from 'libsodium-wrappers-sumo';
import { fromBase64Url, toBase64Url } from './base64url';
import { assertKdfParams, DEFAULT_KDF_PARAMS, type KdfParams, SALT_BYTES, UnsupportedKdfParamsError } from './params';
import { KEY_BYTES } from './random';

/** HKDF 的 info 一律是「前缀 + 标签」，与服务端 infra/crypto.ts 的 hkdf() 是同一种格式。 */
export const HKDF_INFO_PREFIX = 'securenote/v1/';

/** 登录认证值的标签。 */
export const LOGIN_AUTH_LABEL = 'login-auth';

/** 私密笔记本各把密钥的标签（规范第 3 节）。输入分别是二级密码的 Argon2id 输出、恢复密钥、Passkey 的 PRF 输出。 */
export const VAULT_KEK_LABEL = 'vault-kek';
export const VAULT_AUTH_LABEL = 'vault-auth';
export const RECOVERY_KEK_LABEL = 'recovery-kek';
export const RECOVERY_AUTH_LABEL = 'recovery-auth';
export const PRF_KEK_LABEL = 'prf-kek';

/** 一种解锁手段派生出的两把互相独立的密钥。 */
export interface UnlockKeys {
    /** 留在客户端，用来加密或解开密钥槽里的 Vault Key。用完清零 */
    kek: Uint8Array;
    /** 发给服务端的认证值：32 字节的 Base64URL（无填充）。服务端拿到它也推不出 kek */
    auth: string;
}

/**
 * Argon2id（v1.3），输出 32 字节。
 * 口令按 UTF-8 编码，不裁剪空白，不做 Unicode 规范化。调用方负责在用完后把返回值清零。
 */
export async function argon2id(password: string, salt: Uint8Array, kdf: KdfParams): Promise<Uint8Array<ArrayBuffer>> {
    assertKdfParams(kdf);
    if (salt.length !== SALT_BYTES) {
        throw new UnsupportedKdfParamsError(`The salt must be ${SALT_BYTES} bytes, got ${salt.length}`);
    }
    await sodium.ready;
    const passwordBytes = new TextEncoder().encode(password);
    try {
        const output = sodium.crypto_pwhash(
            KEY_BYTES,
            passwordBytes,
            salt,
            kdf.iterations,
            kdf.memory_kib * 1024,
            sodium.crypto_pwhash_ALG_ARGON2ID13,
        );
        // 复制到一块自己的缓冲区里，原来那份清零
        const copy = new Uint8Array(output);
        output.fill(0);
        return copy;
    } finally {
        passwordBytes.fill(0);
    }
}

/**
 * HKDF-SHA256（RFC 5869），盐为空，info 是 `securenote/v1/<label>`，输出 32 字节。
 */
export async function hkdfSha256(secret: Uint8Array<ArrayBuffer>, label: string): Promise<Uint8Array<ArrayBuffer>> {
    const key = await crypto.subtle.importKey('raw', secret, 'HKDF', false, ['deriveBits']);
    const bits = await crypto.subtle.deriveBits(
        {
            name: 'HKDF',
            hash: 'SHA-256',
            salt: new Uint8Array(0),
            info: new TextEncoder().encode(`${HKDF_INFO_PREFIX}${label}`),
        },
        key,
        KEY_BYTES * 8,
    );
    return new Uint8Array(bits);
}

/**
 * 由主密码派生登录认证值：
 * Argon2id(主密码, 盐) → HKDF-SHA256(info = "securenote/v1/login-auth") → Base64URL（无填充）。
 *
 * 认证值发给服务端，服务端只存它的 HMAC。参数低于下限时抛出 WeakKdfParamsError。
 */
export async function deriveLoginAuth(
    password: string,
    saltBase64Url: string,
    kdf: KdfParams = DEFAULT_KDF_PARAMS,
): Promise<string> {
    // 先检查参数，再做任何计算
    assertKdfParams(kdf);
    const salt = decodeSalt(saltBase64Url);
    const master = await argon2id(password, salt, kdf);
    try {
        const loginAuth = await hkdfSha256(master, LOGIN_AUTH_LABEL);
        try {
            return toBase64Url(loginAuth);
        } finally {
            loginAuth.fill(0);
        }
    } finally {
        master.fill(0);
    }
}

function decodeSalt(saltBase64Url: string): Uint8Array {
    try {
        return fromBase64Url(saltBase64Url);
    } catch {
        throw new UnsupportedKdfParamsError('The salt is not a valid Base64URL string');
    }
}

/** 从同一份密钥材料分出 KEK 和认证值。两个标签不同，所以两把密钥互相独立。 */
async function deriveUnlockKeys(
    secret: Uint8Array<ArrayBuffer>,
    kekLabel: string,
    authLabel: string,
): Promise<UnlockKeys> {
    const kek = await hkdfSha256(secret, kekLabel);
    try {
        const auth = await hkdfSha256(secret, authLabel);
        try {
            return { kek, auth: toBase64Url(auth) };
        } finally {
            auth.fill(0);
        }
    } catch (error) {
        kek.fill(0);
        throw error;
    }
}

/**
 * 由二级密码派生密码 KEK 和密码认证值：
 * Argon2id(二级密码, 盐) → HKDF-SHA256，info 分别是 "securenote/v1/vault-kek" 和 "securenote/v1/vault-auth"。
 *
 * 口令的编码规则与登录相同（UTF-8，不裁剪空白，不做 Unicode 规范化）。
 * 参数低于下限时抛出 WeakKdfParamsError，其它不能计算的情况抛出 UnsupportedKdfParamsError。
 */
export async function deriveVaultPasswordKeys(
    password: string,
    saltBase64Url: string,
    kdf: KdfParams,
): Promise<UnlockKeys> {
    // 先检查参数，再做任何计算
    assertKdfParams(kdf);
    const salt = decodeSalt(saltBase64Url);
    const vpKey = await argon2id(password, salt, kdf);
    try {
        return await deriveUnlockKeys(vpKey, VAULT_KEK_LABEL, VAULT_AUTH_LABEL);
    } finally {
        vpKey.fill(0);
    }
}

/**
 * 由恢复密钥派生恢复 KEK 和恢复认证值。恢复密钥本身是 32 字节的随机数，不需要 Argon2id，
 * 直接做 HKDF-SHA256，info 分别是 "securenote/v1/recovery-kek" 和 "securenote/v1/recovery-auth"。
 */
export async function deriveRecoveryKeys(recoveryKey: Uint8Array): Promise<UnlockKeys> {
    if (recoveryKey.length !== KEY_BYTES) throw new TypeError(`The recovery key must be ${KEY_BYTES} bytes`);
    // WebCrypto 要一块自己的缓冲区；复制出来的那份用完清零
    const secret = new Uint8Array(recoveryKey);
    try {
        return await deriveUnlockKeys(secret, RECOVERY_KEK_LABEL, RECOVERY_AUTH_LABEL);
    } finally {
        secret.fill(0);
    }
}

/**
 * 由 Passkey 的 PRF 输出派生 Passkey KEK：HKDF-SHA256，info 是 "securenote/v1/prf-kek"。
 * PRF 输出只在客户端使用，没有对应的认证值（服务端靠 WebAuthn 断言认证）。
 */
export async function derivePrfKek(prfOutput: Uint8Array): Promise<Uint8Array> {
    if (prfOutput.length !== KEY_BYTES) throw new TypeError(`The PRF output must be ${KEY_BYTES} bytes`);
    const secret = new Uint8Array(prfOutput);
    try {
        return await hkdfSha256(secret, PRF_KEK_LABEL);
    } finally {
        secret.fill(0);
    }
}
