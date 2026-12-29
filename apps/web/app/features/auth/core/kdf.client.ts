// 在 Web Worker 里做口令派生：主密码的登录认证值，和私密笔记本二级密码的 KEK 与认证值。
import { type KdfParams, UnsupportedKdfParamsError, WeakKdfParamsError } from '@securenote/crypto/lite';
import type { DeriveLoginAuth } from './auth.service';
import { KdfFailedError, type KdfRequest, type KdfResponse, type VaultPasswordKeys } from './kdf.protocol';

function toError(response: Extract<KdfResponse, { ok: false }>, kdf: KdfParams): Error {
    if (response.reason === 'weak_params') return new WeakKdfParamsError(kdf);
    if (response.reason === 'unsupported_params') return new UnsupportedKdfParamsError(response.message);
    return new KdfFailedError(response.message);
}

/**
 * 每次调用新建一个 Worker，算完就结束它。
 * 登录和解锁都不是频繁的操作，这样做可以让 Argon2id 占用的几十 MiB 内存在用完后立刻归还。
 */
function runInWorker(request: KdfRequest): Promise<Extract<KdfResponse, { ok: true }>> {
    const worker = new Worker(new URL('./kdf.worker.ts', import.meta.url), { type: 'module', name: 'securenote-kdf' });
    return new Promise<Extract<KdfResponse, { ok: true }>>((resolve, reject) => {
        worker.onmessage = (event: MessageEvent<KdfResponse>) => {
            if (event.data.ok) resolve(event.data);
            else reject(toError(event.data, request.kdf));
        };
        worker.onerror = (event) => {
            event.preventDefault();
            reject(new KdfFailedError(event.message || 'The key derivation worker could not run'));
        };
        worker.onmessageerror = () =>
            reject(new KdfFailedError('The key derivation worker sent an unreadable message'));
        worker.postMessage(request);
    }).finally(() => worker.terminate());
}

export const deriveLoginAuthInWorker: DeriveLoginAuth = async (password, salt, kdf) => {
    const response = await runInWorker({ password, salt, kdf });
    if (!('loginAuth' in response)) throw new KdfFailedError('The key derivation worker returned an unexpected result');
    return response.loginAuth;
};

/** 由二级密码派生密码 KEK 和密码认证值。调用方负责在用完后把 KEK 清零。 */
export async function deriveVaultKeysInWorker(
    password: string,
    salt: string,
    kdf: KdfParams,
): Promise<VaultPasswordKeys> {
    const response = await runInWorker({ password, salt, kdf, purpose: 'vault' });
    if (!('vault' in response)) throw new KdfFailedError('The key derivation worker returned an unexpected result');
    return response.vault;
}
