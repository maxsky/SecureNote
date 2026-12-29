// 私密附件分块加解密的 Worker 和页面之间的消息（vault-file-crypto.worker.ts、vault-file-worker.ts）。
import type { AttachmentKey } from './vault-file-crypto';

export type FileCryptoJob =
    | { op: 'encrypt'; file: Blob; key: AttachmentKey }
    | { op: 'decrypt'; cipher: Blob; type: string; key: AttachmentKey };

/** 一个 Worker 同时做几件事，用 id 对上 */
export type FileCryptoRequest = FileCryptoJob & { id: number };

export type FileCryptoResponse =
    | { id: number; kind: 'progress'; done: number; total: number }
    | { id: number; kind: 'done'; blob: Blob }
    /** decrypt：密文不对（被改过、被截断、不属于这个位置）；failed：别的错误 */
    | { id: number; kind: 'failed'; reason: 'decrypt' | 'failed'; message: string };
