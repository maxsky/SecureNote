// 私密附件的分块加解密交给 Web Worker（app/features/attachments/core/vault-file-worker.ts）。
// Node 里没有浏览器的 Worker：这里的假 Worker 在同一个进程里跑真的 Worker 文件（vault-file-crypto.worker.ts），
// 消息照浏览器的结构化克隆复制一份（密钥是复制过去的，Blob 是引用）。
import { CHUNK_PLAIN_BYTES, DecryptError, generateDek, generateNoncePrefix } from '@securenote/crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { expectSameBytes } from './bytes';
import { type AttachmentKey, decryptToBlob, encryptToBlob } from '../app/features/attachments/core/vault-file-crypto';
import type { FileCryptoRequest } from '../app/features/attachments/core/vault-file-crypto.protocol';
import {
    FILE_WORKER_IDLE_MS,
    resetVaultFileWorkerForTest,
    runFileCrypto,
    stopVaultFileWorker,
} from '../app/features/attachments/core/vault-file-worker';

const bytes = (length: number, seed = 0): Uint8Array<ArrayBuffer> => {
    const out = new Uint8Array(length);
    for (let i = 0; i < length; i++) out[i] = (i * 13 + seed) % 256;
    return out;
};

const key = (): AttachmentKey => ({
    dek: generateDek(),
    noncePrefix: generateNoncePrefix(),
    instanceId: 'instance-1',
    attachmentId: '00000000-0000-7000-8000-000000000001',
});

const read = async (blob: Blob): Promise<Uint8Array> => new Uint8Array(await blob.arrayBuffer());

const cloneRequest = (data: FileCryptoRequest): FileCryptoRequest => ({
    ...data,
    key: { ...data.key, dek: new Uint8Array(data.key.dek), noncePrefix: new Uint8Array(data.key.noncePrefix) },
});

interface WorkerScope {
    onmessage: ((event: { data: unknown }) => void) | null;
    postMessage(message: unknown): void;
}

/** 在同一个进程里跑 Worker 文件的假 Worker。broken 为真时模拟起不来（onerror） */
class FakeWorker {
    static instances: FakeWorker[] = [];
    static broken = false;
    /** Worker 收到的请求（复制后的那一份） */
    static received: FileCryptoRequest[] = [];
    onmessage: ((event: { data: unknown }) => void) | null = null;
    onerror: ((event: { preventDefault(): void; message: string }) => void) | null = null;
    onmessageerror: (() => void) | null = null;
    terminated = false;
    private readonly scope: WorkerScope = {
        onmessage: null,
        postMessage: (message) => {
            if (!this.terminated) queueMicrotask(() => this.onmessage?.({ data: message }));
        },
    };
    private readonly ready: Promise<void>;

    constructor(
        readonly url: URL,
        readonly options: WorkerOptions,
    ) {
        FakeWorker.instances.push(this);
        this.ready = (async () => {
            const global = globalThis as Record<string, unknown>;
            global.self = this.scope;
            vi.resetModules();
            try {
                await import('../app/features/attachments/core/vault-file-crypto.worker');
            } finally {
                delete global.self;
            }
        })();
    }

    postMessage(data: FileCryptoRequest): void {
        const copy = cloneRequest(data);
        if (FakeWorker.broken) {
            queueMicrotask(() => this.onerror?.({ preventDefault: () => undefined, message: 'failed to load' }));
            return;
        }
        FakeWorker.received.push(copy);
        void this.ready.then(() => {
            if (!this.terminated) this.scope.onmessage?.({ data: copy });
        });
    }

    terminate(): void {
        this.terminated = true;
    }
}

const encrypt = (file: Blob, k: AttachmentKey, onProgress?: (done: number, total: number) => void) =>
    runFileCrypto({ op: 'encrypt', file, key: k }, onProgress, () => encryptToBlob(file, k, onProgress));
const decrypt = (cipher: Blob, type: string, k: AttachmentKey) =>
    runFileCrypto({ op: 'decrypt', cipher, type, key: k }, undefined, () => decryptToBlob(cipher, type, k));

beforeEach(() => {
    FakeWorker.instances = [];
    FakeWorker.broken = false;
    FakeWorker.received = [];
    (globalThis as Record<string, unknown>).Worker = FakeWorker;
});

afterEach(() => {
    resetVaultFileWorkerForTest();
    delete (globalThis as Record<string, unknown>).Worker;
    vi.useRealTimers();
});

describe('私密附件的分块加解密在 Worker 里做', () => {
    it('结果和主线程做的一样；进度一块一块传回来；页面里的密钥不被清零，Worker 里那份用完清零', async () => {
        const k = key();
        const dek = new Uint8Array(k.dek);
        const data = bytes(2 * CHUNK_PLAIN_BYTES + 77, 5);
        const progress: [number, number][] = [];
        const sealed = await encrypt(new Blob([data]), k, (done, total) => progress.push([done, total]));
        expect(progress).toEqual([
            [1, 3],
            [2, 3],
            [3, 3],
        ]);
        expectSameBytes(await read(await decryptToBlob(sealed, '', k)), data);
        const opened = await decrypt(sealed, 'video/mp4', k);
        expect(opened.type).toBe('video/mp4');
        expectSameBytes(await read(opened), data);

        expect(FakeWorker.instances).toHaveLength(1);
        expect(FakeWorker.instances[0]!.options).toMatchObject({ type: 'module', name: 'securenote-files' });
        expect(FakeWorker.instances[0]!.url.pathname).toMatch(/vault-file-crypto\.worker\.ts$/);
        expectSameBytes(k.dek, dek);
        expect(FakeWorker.received.every((request) => request.key.dek.every((byte) => byte === 0))).toBe(true);
    });

    it('几件事同时做，各自对得上', async () => {
        const [a, b] = [key(), key()];
        const [x, y] = [bytes(5000, 1), bytes(CHUNK_PLAIN_BYTES + 3, 2)];
        const [sx, sy] = await Promise.all([encrypt(new Blob([x]), a), encrypt(new Blob([y]), b)]);
        const [ox, oy] = await Promise.all([decrypt(sx, '', a), decrypt(sy, '', b)]);
        expectSameBytes(await read(ox), x);
        expectSameBytes(await read(oy), y);
        expect(FakeWorker.instances).toHaveLength(1);
    });

    it('密文不对：抛出 DecryptError，和主线程一样', async () => {
        const k = key();
        const sealed = await encrypt(new Blob([bytes(3000)]), k);
        await expect(decrypt(sealed, '', key())).rejects.toBeInstanceOf(DecryptError);
        await expect(decrypt(sealed.slice(0, sealed.size - 1), '', k)).rejects.toBeInstanceOf(DecryptError);
    });

    it('Worker 起不来：这一次改在主线程做，以后也不再起', async () => {
        FakeWorker.broken = true;
        const k = key();
        const data = bytes(4000, 9);
        const sealed = await encrypt(new Blob([data]), k);
        expectSameBytes(await read(await decryptToBlob(sealed, '', k)), data);
        expect(FakeWorker.instances).toHaveLength(1);
        expect(FakeWorker.instances[0]!.terminated).toBe(true);
        await decrypt(sealed, '', k);
        expect(FakeWorker.instances).toHaveLength(1);
    });

    it('没有 Worker 的环境（Node）：直接在主线程做', async () => {
        delete (globalThis as Record<string, unknown>).Worker;
        const k = key();
        const data = bytes(1000);
        expectSameBytes(await read(await decrypt(await encrypt(new Blob([data]), k), '', k)), data);
        expect(FakeWorker.instances).toHaveLength(0);
    });

    it('上锁：Worker 结束，没做完的按「未解锁」失败；之后再用会重新起一个', async () => {
        const k = key();
        const working = encrypt(new Blob([bytes(3 * CHUNK_PLAIN_BYTES)]), k);
        stopVaultFileWorker();
        await expect(working).rejects.toMatchObject({ code: 'vault_locked' });
        expect(FakeWorker.instances[0]!.terminated).toBe(true);
        await encrypt(new Blob([bytes(10)]), k);
        expect(FakeWorker.instances).toHaveLength(2);
    });

    it('没有活儿 60 秒后结束；期间又来活儿就接着用', async () => {
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
        const k = key();
        await encrypt(new Blob([bytes(10)]), k);
        vi.advanceTimersByTime(FILE_WORKER_IDLE_MS - 1);
        expect(FakeWorker.instances[0]!.terminated).toBe(false);
        await encrypt(new Blob([bytes(10)]), k);
        vi.advanceTimersByTime(FILE_WORKER_IDLE_MS - 1);
        expect(FakeWorker.instances).toHaveLength(1);
        expect(FakeWorker.instances[0]!.terminated).toBe(false);
        vi.advanceTimersByTime(1);
        expect(FakeWorker.instances[0]!.terminated).toBe(true);
    });
});
