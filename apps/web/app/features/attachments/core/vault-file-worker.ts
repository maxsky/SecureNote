// 把私密附件的分块加解密交给 Web Worker（vault-file-crypto.worker.ts），主线程只收进度和结果。
//
// - 一个 Worker 做所有的附件，用到时才起；没有活儿 60 秒后结束，私密笔记本上锁时立刻结束（vault.store.ts），
//   复制过去的密钥跟着没了。上锁时还没做完的按「未解锁」失败。
// - Worker 起不来（浏览器不支持模块 Worker、被拦下）时，这一次和以后都退回到主线程做，结果一样，只是界面会卡。
// - 这个文件不引入 libsodium（私密笔记本的状态里要用到 stopVaultFileWorker），解密失败的错误从 lite 里取。
import { DecryptError } from '@securenote/crypto/lite';
import { ApiError } from '../../shell/core/api';
import type { FileCryptoJob, FileCryptoRequest, FileCryptoResponse } from './vault-file-crypto.protocol';

/** 没有活儿之后再留这么久：看一篇带好几张图的笔记时不用每张都重新起一次 */
export const FILE_WORKER_IDLE_MS = 60_000;

interface Pending {
    job: FileCryptoJob;
    onProgress: ((done: number, total: number) => void) | undefined;
    /** Worker 用不了时在主线程做同一件事 */
    fallback: () => Promise<Blob>;
    resolve(blob: Blob): void;
    reject(error: unknown): void;
}

let worker: Worker | null = null;
/** Worker 起不来过一次，以后都在主线程做 */
let unavailable = false;
let nextId = 1;
const pending = new Map<number, Pending>();
let idleTimer: ReturnType<typeof setTimeout> | null = null;

const lockedError = (): ApiError => new ApiError('vault_locked', 423, 'The vault is locked');

function settle(entry: Pending, work: Promise<Blob>): void {
    work.then(entry.resolve, entry.reject);
}

function scheduleIdle(): void {
    if (idleTimer !== null) clearTimeout(idleTimer);
    idleTimer = pending.size === 0 ? setTimeout(() => stopVaultFileWorker(), FILE_WORKER_IDLE_MS) : null;
}

/** Worker 出了错（多半是根本没起来）：结束它，手里的活儿都改在主线程做 */
function giveUp(): void {
    unavailable = true;
    worker?.terminate();
    worker = null;
    const left = [...pending.values()];
    pending.clear();
    for (const entry of left) settle(entry, entry.fallback());
    scheduleIdle();
}

function onMessage(event: MessageEvent<FileCryptoResponse>): void {
    const message = event.data;
    const entry = pending.get(message.id);
    if (!entry) return;
    if (message.kind === 'progress') {
        entry.onProgress?.(message.done, message.total);
        return;
    }
    pending.delete(message.id);
    if (message.kind === 'done') entry.resolve(message.blob);
    else entry.reject(message.reason === 'decrypt' ? new DecryptError() : new Error(message.message));
    scheduleIdle();
}

function start(): Worker | null {
    if (worker) return worker;
    if (unavailable || typeof Worker === 'undefined') return null;
    try {
        worker = new Worker(new URL('./vault-file-crypto.worker.ts', import.meta.url), {
            type: 'module',
            name: 'securenote-files',
        });
    } catch {
        unavailable = true;
        return null;
    }
    worker.onmessage = onMessage;
    worker.onerror = (event) => {
        event.preventDefault();
        giveUp();
    };
    worker.onmessageerror = () => giveUp();
    return worker;
}

/**
 * 在 Worker 里做一次分块加密或解密，结果和 fallback（主线程里的同一件事）一样。
 * 密文不对时抛出 DecryptError。
 */
export function runFileCrypto(
    job: FileCryptoJob,
    onProgress: ((done: number, total: number) => void) | undefined,
    fallback: () => Promise<Blob>,
): Promise<Blob> {
    const target = start();
    if (!target) return fallback();
    if (idleTimer !== null) clearTimeout(idleTimer);
    idleTimer = null;
    const id = nextId++;
    return new Promise<Blob>((resolve, reject) => {
        pending.set(id, { job, onProgress, fallback, resolve, reject });
        // 密钥按结构化克隆复制一份过去；页面里这一份由调用方照旧管
        target.postMessage({ ...job, id } satisfies FileCryptoRequest);
    });
}

/** 结束 Worker：私密笔记本上锁、或者空闲够久了。还没做完的按「未解锁」失败。 */
export function stopVaultFileWorker(): void {
    if (idleTimer !== null) clearTimeout(idleTimer);
    idleTimer = null;
    worker?.terminate();
    worker = null;
    const left = [...pending.values()];
    pending.clear();
    for (const entry of left) entry.reject(lockedError());
}

/** 只给测试用：回到刚加载时的样子 */
export function resetVaultFileWorkerForTest(): void {
    stopVaultFileWorker();
    unavailable = false;
    nextId = 1;
}
