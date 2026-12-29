// 主线程与口令派生 Worker 之间的消息格式。
import type { KdfParams } from '@securenote/crypto/lite';

export interface KdfRequest {
    password: string;
    /** Base64URL */
    salt: string;
    kdf: KdfParams;
    /**
     * 派生什么。不给时是登录认证值（主密码）；
     * `vault` 是私密笔记本的二级密码：密码 KEK 和密码认证值（docs/06-crypto-spec.md 第 2 节）
     */
    purpose?: 'login' | 'vault';
}

/** 派生失败的原因。错误对象不能原样跨线程传递，所以只传原因和说明。 */
export type KdfFailureReason = 'weak_params' | 'unsupported_params' | 'failed';

/** 二级密码派生出的两把密钥。KEK 只在本机用，认证值发给服务端。 */
export interface VaultPasswordKeys {
    kek: Uint8Array;
    /** Base64URL */
    auth: string;
}

export type KdfResponse =
    | { ok: true; loginAuth: string }
    | { ok: true; vault: VaultPasswordKeys }
    | { ok: false; reason: KdfFailureReason; message: string };

/** 派生过程本身失败：Worker 加载不了、内存不够等。 */
export class KdfFailedError extends Error {
    constructor(message: string) {
        super(message);
        this.name = 'KdfFailedError';
    }
}
