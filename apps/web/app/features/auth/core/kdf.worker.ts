// 口令派生的 Web Worker。
//
// Argon2id 要算几百毫秒到一两秒，放在主线程会卡住界面。主密码登录用到的 libsodium 只在这里加载，不进入页面的脚本。
// 私密笔记本的二级密码也在这里派生（同一个算法，只是最后分出的密钥不同）。
// 一个 Worker 只处理一个请求，用完就被主线程结束（见 kdf.client.ts）。
import {
    deriveLoginAuth,
    deriveVaultPasswordKeys,
    UnsupportedKdfParamsError,
    WeakKdfParamsError,
} from '@securenote/crypto';
import type { KdfFailureReason, KdfRequest, KdfResponse } from './kdf.protocol';

/** 这个文件按页面的类型环境检查，这里只声明用到的那一小部分 Worker 接口。 */
interface KdfWorkerScope {
    onmessage: ((event: MessageEvent<KdfRequest>) => void) | null;
    postMessage(message: KdfResponse): void;
}

const scope = self as unknown as KdfWorkerScope;

function failureReason(error: unknown): KdfFailureReason {
    if (error instanceof WeakKdfParamsError) return 'weak_params';
    if (error instanceof UnsupportedKdfParamsError) return 'unsupported_params';
    return 'failed';
}

async function derive({ password, salt, kdf, purpose }: KdfRequest): Promise<KdfResponse> {
    if (purpose === 'vault') return { ok: true, vault: await deriveVaultPasswordKeys(password, salt, kdf) };
    return { ok: true, loginAuth: await deriveLoginAuth(password, salt, kdf) };
}

scope.onmessage = (event) => {
    derive(event.data).then(
        (response) => scope.postMessage(response),
        (error: unknown) =>
            scope.postMessage({
                ok: false,
                reason: failureReason(error),
                message: error instanceof Error ? error.message : String(error),
            }),
    );
};
