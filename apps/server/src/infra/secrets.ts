// 部署机密的校验，以及由 INSTANCE_SECRET 派生的服务端密钥（docs/07-auth.md 第 1 节）。
import { fromBase64Url, hkdf, randomBytes, toBase64Url, utf8 } from './crypto';

/** 示例文件里的占位值都以它开头。等于占位值的机密视为没有配置。 */
const PLACEHOLDER_PREFIX = 'replace-with';

/**
 * 机密是否可用：存在、够长、不是示例文件里的占位值。
 * 不可用时对应的功能一律拒绝，不存在「没配置就放行」的情况。
 */
export function isUsableSecret(value: string | undefined, minLength: number): value is string {
    return typeof value === 'string' && value.length >= minLength && !value.startsWith(PLACEHOLDER_PREFIX);
}

export const INSTANCE_SECRET_MIN_LENGTH = 32;
export const SETUP_TOKEN_MIN_LENGTH = 24;
export const RESET_TOKEN_MIN_LENGTH = 24;

/**
 * Worker 调用自己时带的令牌（定期备份的链式调用）。由 INSTANCE_SECRET 派生，外面的人算不出来。
 * INSTANCE_SECRET 没有配置时返回 null，那时这类调用一律被拒绝。
 */
export async function internalCallToken(instanceSecret: string | undefined): Promise<Uint8Array | null> {
    if (!isUsableSecret(instanceSecret, INSTANCE_SECRET_MIN_LENGTH)) return null;
    return hkdf(utf8(instanceSecret), 'internal-call');
}

/**
 * 加密一项要存进数据库的凭据（设置里填的 R2 访问密钥）。AES-256-GCM，密钥由 INSTANCE_SECRET 派生（标签 storage-credentials），
 * 随机 12 字节的 IV 放在密文前面。context 是附加数据：凭据只能在同样的上下文（同一个账号、存储桶、Access Key ID）里解开，
 * 不能被挪到别的配置下面去用。
 */
export async function sealCredential(instanceSecret: string, plaintext: string, context: string): Promise<string> {
    const key = await credentialKey(instanceSecret, ['encrypt']);
    const iv = randomBytes(12);
    const ciphertext = await crypto.subtle.encrypt(
        { name: 'AES-GCM', iv, additionalData: utf8(context) },
        key,
        utf8(plaintext),
    );
    const out = new Uint8Array(iv.length + ciphertext.byteLength);
    out.set(iv);
    out.set(new Uint8Array(ciphertext), iv.length);
    return toBase64Url(out);
}

/** 解开 sealCredential 的结果。解不开（INSTANCE_SECRET 换过、内容被改过、上下文不对）时返回 null。 */
export async function openCredential(instanceSecret: string, sealed: string, context: string): Promise<string | null> {
    const bytes = fromBase64Url(sealed);
    if (!bytes || bytes.length <= 12 + 16) return null;
    try {
        const key = await credentialKey(instanceSecret, ['decrypt']);
        const plaintext = await crypto.subtle.decrypt(
            { name: 'AES-GCM', iv: bytes.subarray(0, 12), additionalData: utf8(context) },
            key,
            bytes.subarray(12),
        );
        return new TextDecoder().decode(plaintext);
    } catch {
        return null;
    }
}

async function credentialKey(instanceSecret: string, usages: ('encrypt' | 'decrypt')[]): Promise<CryptoKey> {
    const raw = await hkdf(utf8(instanceSecret), 'storage-credentials');
    return crypto.subtle.importKey('raw', raw, 'AES-GCM', false, usages);
}

/** 从 INSTANCE_SECRET 派生出来的各把密钥。标签见 docs/06-crypto-spec.md 第 3 节。 */
export class ServerKeys {
    private readonly cache = new Map<string, Promise<Uint8Array>>();

    constructor(private readonly instanceSecret: string) {}

    /** 主密码校验值的 HMAC 密钥 */
    pepperLogin(): Promise<Uint8Array> {
        return this.derive('pepper-login');
    }

    /** 私密笔记本各认证值的 HMAC 密钥 */
    pepperVault(): Promise<Uint8Array> {
        return this.derive('pepper-vault');
    }

    /** Passkey challenge cookie 的签名密钥 */
    signChallenge(): Promise<Uint8Array> {
        return this.derive('sign-challenge');
    }

    /** 分享密码校验值的 HMAC 密钥 */
    pepperShare(): Promise<Uint8Array> {
        return this.derive('pepper-share');
    }

    /** 分享访问 cookie 的签名密钥 */
    signShare(): Promise<Uint8Array> {
        return this.derive('sign-share');
    }

    /** 验证码器签名用的挑战的 HMAC 密钥（docs/07-auth.md 第 12 节） */
    signOtpChallenge(): Promise<Uint8Array> {
        return this.derive('sign-otp-challenge');
    }

    private derive(label: string): Promise<Uint8Array> {
        let key = this.cache.get(label);
        if (!key) {
            key = hkdf(utf8(this.instanceSecret), label);
            this.cache.set(label, key);
        }
        return key;
    }
}
