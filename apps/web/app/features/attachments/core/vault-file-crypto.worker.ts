// 私密附件分块加解密的 Web Worker（docs/14-web-client.md 第 6 节）。
//
// 几百 MB 的视频要加解密几百块，放在页面里做，界面会一直卡着。这里做的和 vault-file-crypto.ts 完全一样
// （就是调用它），页面只收进度和结果。文件和结果都是 Blob，在页面和 Worker 之间传的是引用，不复制内容。
// 一个 Worker 可以同时做几件事；空闲一会儿、私密笔记本上锁时由页面结束它（vault-file-worker.ts）。
import { DecryptError } from '@securenote/crypto';
import { decryptToBlob, encryptToBlob } from './vault-file-crypto';
import type { FileCryptoRequest, FileCryptoResponse } from './vault-file-crypto.protocol';

/** 这个文件按页面的类型环境检查，这里只声明用到的那一小部分 Worker 接口。 */
interface FileCryptoWorkerScope {
    onmessage: ((event: MessageEvent<FileCryptoRequest>) => void) | null;
    postMessage(message: FileCryptoResponse): void;
}

const scope = self as unknown as FileCryptoWorkerScope;

async function handle(request: FileCryptoRequest): Promise<void> {
    const { id } = request;
    const progress = (done: number, total: number) => scope.postMessage({ id, kind: 'progress', done, total });
    try {
        const blob =
            request.op === 'encrypt'
                ? await encryptToBlob(request.file, request.key, progress)
                : await decryptToBlob(request.cipher, request.type, request.key, progress);
        scope.postMessage({ id, kind: 'done', blob });
    } catch (error) {
        scope.postMessage({
            id,
            kind: 'failed',
            reason: error instanceof DecryptError ? 'decrypt' : 'failed',
            message: error instanceof Error ? error.message : 'unknown error',
        });
    } finally {
        // 密钥是复制过来的一份，用完清零
        request.key.dek.fill(0);
    }
}

scope.onmessage = (event) => void handle(event.data);
