// 对象存储的接口。附件和备份的文件都经过这里，业务代码不直接接触存储桶。
// 有两种实现：R2 绑定（R2BindingStore），以及在设置里填密钥、走 S3 兼容接口的（infra/s3-store.ts）。
//
// 上传一律是流式的：请求体直接转给存储，不读进内存，也不在 Worker 里计算哈希
//（8 MiB 的 SHA-256 就会超过 10 毫秒的 CPU 限额，见 docs/11-attachments.md 第 1 节）。
import { fromBase64Url } from './crypto';

export interface StoredPart {
    partNumber: number;
    etag: string;
}

/** 读出来的对象。两种实现给出的形状一样。 */
export interface StoredObject {
    /** 整个对象的大小，不是这次返回的那一段 */
    size: number;
    /** 带引号的 ETag，可以直接放进响应头 */
    httpEtag: string;
    contentType: string | null;
    /** 这次只返回了其中一段时，是那一段的位置。返回的是全文时为 null */
    range: { offset: number; length: number } | null;
    /** 内容。条件请求不满足（内容没变）时为 null，应当回 304 */
    body: ReadableStream<Uint8Array> | null;
}

/** 校验值与实际内容不符。由存储一方计算哈希，不消耗 Worker 的 CPU。 */
export class ChecksumMismatchError extends Error {
    constructor() {
        super('checksum mismatch');
        this.name = 'ChecksumMismatchError';
    }
}

export interface ObjectStore {
    /** 单次上传。给了 sha256（Base64URL）时由存储校验，不符则抛出 ChecksumMismatchError。 */
    put(
        key: string,
        body: ReadableStream<Uint8Array>,
        length: number,
        options?: { sha256?: string | null; contentType?: string },
    ): Promise<void>;
    /** 直接写入一段文本（备份的分段和清单）。返回写入的字节数。 */
    putText(key: string, text: string, contentType: string): Promise<number>;
    /** 对象的大小。不存在时返回 null。 */
    size(key: string): Promise<number | null>;
    /**
     * 读取。请求头里的 Range 和 If-None-Match 交给存储处理：
     * 条件不满足（内容没变）时返回的对象没有 body。不存在时返回 null。
     * 范围是否合法由调用方事先检查过。
     */
    get(key: string, headers?: Headers): Promise<StoredObject | null>;
    createMultipart(key: string): Promise<string>;
    uploadPart(
        key: string,
        uploadId: string,
        partNumber: number,
        body: ReadableStream<Uint8Array>,
        length: number,
    ): Promise<string>;
    /** 完成分片上传，返回对象的大小。 */
    completeMultipart(key: string, uploadId: string, parts: StoredPart[]): Promise<number>;
    /** 中止分片上传。它已经不存在（完成了、中止过、过期了）时不报错。 */
    abortMultipart(key: string, uploadId: string): Promise<void>;
    /** 删除一批对象。不存在的会被忽略。一次最多 1,000 个。 */
    delete(keys: string[]): Promise<void>;
}

/** 存储要求上传的流有确定的长度。套一层定长流，实际字节数与声明的不同时上传失败。 */
export function fixedLength(body: ReadableStream<Uint8Array>, length: number): ReadableStream<Uint8Array> {
    return body.pipeThrough(new FixedLengthStream(length));
}

/**
 * 把 R2 给出的范围换算成起点和长度。三种写法：offset + length、只有 offset、只有 suffix（最后若干字节）。
 * 不能用「有没有 suffix 这个属性」来判断：运行时给的对象上三个属性都在，没用到的是 undefined。
 * 覆盖全文的范围（没带 Range 的请求 R2 也可能给出）当作没有范围。
 */
function resolveRange(range: R2Range | undefined, size: number): StoredObject['range'] {
    if (!range) return null;
    const fields = range as { offset?: number; length?: number; suffix?: number };
    let offset: number;
    let length: number;
    if (typeof fields.suffix === 'number') {
        length = Math.min(fields.suffix, size);
        offset = size - length;
    } else {
        offset = fields.offset ?? 0;
        length = fields.length ?? size - offset;
    }
    return offset > 0 || length < size ? { offset, length } : null;
}

/** 通过 R2 绑定访问存储桶。 */
export class R2BindingStore implements ObjectStore {
    constructor(private readonly bucket: R2Bucket) {}

    async put(
        key: string,
        body: ReadableStream<Uint8Array>,
        length: number,
        options: { sha256?: string | null; contentType?: string } = {},
    ): Promise<void> {
        const digest = options.sha256 ? fromBase64Url(options.sha256) : null;
        try {
            await this.bucket.put(key, fixedLength(body, length), {
                ...(digest ? { sha256: digest.buffer as ArrayBuffer } : {}),
                ...(options.contentType ? { httpMetadata: { contentType: options.contentType } } : {}),
            });
        } catch (err) {
            if (digest && err instanceof Error && /sha-?256|checksum|digest|hash/i.test(err.message)) {
                throw new ChecksumMismatchError();
            }
            throw err;
        }
    }

    async putText(key: string, text: string, contentType: string): Promise<number> {
        const object = await this.bucket.put(key, text, { httpMetadata: { contentType } });
        return object.size;
    }

    async size(key: string): Promise<number | null> {
        return (await this.bucket.head(key))?.size ?? null;
    }

    async get(key: string, headers?: Headers): Promise<StoredObject | null> {
        const object = await this.bucket.get(key, headers ? { range: headers, onlyIf: headers } : {});
        if (!object) return null;
        const hasBody = 'body' in object;
        return {
            size: object.size,
            httpEtag: object.httpEtag,
            contentType: object.httpMetadata?.contentType ?? null,
            range: hasBody ? resolveRange(object.range, object.size) : null,
            body: hasBody ? (object as R2ObjectBody).body : null,
        };
    }

    async createMultipart(key: string): Promise<string> {
        return (await this.bucket.createMultipartUpload(key)).uploadId;
    }

    async uploadPart(
        key: string,
        uploadId: string,
        partNumber: number,
        body: ReadableStream<Uint8Array>,
        length: number,
    ): Promise<string> {
        const part = await this.bucket
            .resumeMultipartUpload(key, uploadId)
            .uploadPart(partNumber, fixedLength(body, length));
        return part.etag;
    }

    async completeMultipart(key: string, uploadId: string, parts: StoredPart[]): Promise<number> {
        const object = await this.bucket.resumeMultipartUpload(key, uploadId).complete(parts);
        return object.size;
    }

    async abortMultipart(key: string, uploadId: string): Promise<void> {
        try {
            await this.bucket.resumeMultipartUpload(key, uploadId).abort();
        } catch {
            // 已经不存在
        }
    }

    async delete(keys: string[]): Promise<void> {
        if (keys.length > 0) await this.bucket.delete(keys);
    }
}
