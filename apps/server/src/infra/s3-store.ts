// 通过 R2 的 S3 兼容接口访问存储桶：主人在设置里填一对访问密钥，就能用附件和定期备份，不用改部署配置
//（docs/11-attachments.md 第 0 节）。
//
// 和 R2 绑定的区别：
// - 每个操作是一次对外的请求，免费计划下一次调用最多 50 个（绑定是 1,000 个）；
// - 签名用 aws4fetch。上传的内容不参与签名（UNSIGNED-PAYLOAD），不在 Worker 里算整体的哈希；
//   客户端给了 SHA-256 时把它作为内容的哈希放进签名，由 R2 核对，不符时拒绝。
import { AwsClient } from 'aws4fetch';
import { fromBase64Url, toBase64Url, utf8 } from './crypto';
import {
    ChecksumMismatchError,
    fixedLength,
    type ObjectStore,
    type StoredObject,
    type StoredPart,
} from './object-store';

export interface S3Config {
    /** Cloudflare 的账号 ID，32 位十六进制 */
    accountId: string;
    bucket: string;
    accessKeyId: string;
    secretAccessKey: string;
}

/** 存储一方返回了错误。code 是 S3 的错误码（NoSuchBucket、AccessDenied 等），拿不到时为 null */
export class S3Error extends Error {
    constructor(
        readonly status: number,
        readonly code: string | null,
        operation: string,
    ) {
        super(`${operation} failed: ${status}${code ? ` ${code}` : ''}`);
        this.name = 'S3Error';
    }
}

/** 一次最多删除多少个对象（S3 的 DeleteObjects 的上限） */
const DELETE_BATCH = 1000;

/** 条件请求和范围请求的请求头，原样转给存储 */
const FORWARDED_READ_HEADERS = ['Range', 'If-None-Match', 'If-Match', 'If-Modified-Since', 'If-Unmodified-Since'];

const hex = (bytes: Uint8Array): string => Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');

const xmlEscape = (text: string): string =>
    text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** 从 S3 的 XML 响应里取出某个元素的文本。响应的结构很简单，不值得引入一个 XML 解析器 */
function xmlValue(xml: string, tag: string): string | null {
    const match = new RegExp(`<${tag}>([^<]*)</${tag}>`).exec(xml);
    return match ? match[1]! : null;
}

async function errorOf(response: Response, operation: string): Promise<S3Error> {
    const text = await response.text().catch(() => '');
    return new S3Error(response.status, xmlValue(text, 'Code'), operation);
}

/** 不需要的响应体要读掉或者取消，否则连接不会被释放 */
async function discard(response: Response): Promise<void> {
    await response.body?.cancel().catch(() => undefined);
}

export function s3Endpoint(accountId: string): string {
    return `https://${accountId}.r2.cloudflarestorage.com`;
}

export class S3Store implements ObjectStore {
    private readonly client: AwsClient;
    private readonly base: string;
    private sent = 0;

    /** 这个实例发出过多少个请求。一次调用里的对外请求有上限，调用方据此决定还能做多少事 */
    get requests(): number {
        return this.sent;
    }

    constructor(
        config: S3Config,
        /** 发请求用的函数。测试里换成一个假的 S3 服务 */
        private readonly send: typeof fetch,
    ) {
        this.client = new AwsClient({
            accessKeyId: config.accessKeyId,
            secretAccessKey: config.secretAccessKey,
            service: 's3',
            region: 'auto',
        });
        this.base = `${s3Endpoint(config.accountId)}/${encodeURIComponent(config.bucket)}`;
    }

    async put(
        key: string,
        body: ReadableStream<Uint8Array>,
        length: number,
        options: { sha256?: string | null; contentType?: string } = {},
    ): Promise<void> {
        const digest = options.sha256 ? fromBase64Url(options.sha256) : null;
        const headers: Record<string, string> = {};
        if (options.contentType) headers['Content-Type'] = options.contentType;
        const response = await this.call('PUT', this.url(key), {
            headers,
            body: fixedLength(body, length),
            payloadHash: digest ? hex(digest) : null,
        });
        if (!response.ok) {
            const error = await errorOf(response, 'upload');
            if (digest && (error.code === 'XAmzContentSHA256Mismatch' || error.code === 'BadDigest')) {
                throw new ChecksumMismatchError();
            }
            throw error;
        }
        await discard(response);
    }

    async putText(key: string, text: string, contentType: string): Promise<number> {
        const bytes = utf8(text);
        const response = await this.call('PUT', this.url(key), {
            headers: { 'Content-Type': contentType },
            body: bytes,
        });
        if (!response.ok) throw await errorOf(response, 'write');
        await discard(response);
        return bytes.byteLength;
    }

    async size(key: string): Promise<number | null> {
        const response = await this.call('HEAD', this.url(key));
        if (response.status === 404) return null;
        if (!response.ok) throw new S3Error(response.status, null, 'head');
        return Number(response.headers.get('Content-Length') ?? '0');
    }

    async get(key: string, headers?: Headers): Promise<StoredObject | null> {
        const forwarded: Record<string, string> = {};
        for (const name of FORWARDED_READ_HEADERS) {
            const value = headers?.get(name);
            if (value) forwarded[name] = value;
        }
        const response = await this.call('GET', this.url(key), { headers: forwarded });
        if (response.status === 404) {
            await discard(response);
            return null;
        }
        const httpEtag = response.headers.get('ETag') ?? '';
        const contentType = response.headers.get('Content-Type');
        // 条件不满足：304（内容没变）或 412
        if (response.status === 304 || response.status === 412) {
            await discard(response);
            return { size: 0, httpEtag, contentType, range: null, body: null };
        }
        if (!response.ok) throw await errorOf(response, 'read');
        const length = Number(response.headers.get('Content-Length') ?? '0');
        if (response.status === 206) {
            const match = /^bytes (\d+)-(\d+)\/(\d+)$/.exec(response.headers.get('Content-Range') ?? '');
            if (match) {
                const offset = Number(match[1]);
                const size = Number(match[3]);
                const rangeLength = Number(match[2]) - offset + 1;
                const range = offset > 0 || rangeLength < size ? { offset, length: rangeLength } : null;
                return { size, httpEtag, contentType, range, body: response.body };
            }
        }
        return { size: length, httpEtag, contentType, range: null, body: response.body };
    }

    async createMultipart(key: string): Promise<string> {
        const response = await this.call('POST', this.url(key, { uploads: '' }));
        if (!response.ok) throw await errorOf(response, 'create multipart upload');
        const uploadId = xmlValue(await response.text(), 'UploadId');
        if (!uploadId) throw new S3Error(response.status, null, 'create multipart upload');
        return uploadId;
    }

    async uploadPart(
        key: string,
        uploadId: string,
        partNumber: number,
        body: ReadableStream<Uint8Array>,
        length: number,
    ): Promise<string> {
        const url = this.url(key, { partNumber: String(partNumber), uploadId });
        const response = await this.call('PUT', url, { body: fixedLength(body, length) });
        if (!response.ok) throw await errorOf(response, 'upload part');
        await discard(response);
        const etag = response.headers.get('ETag');
        if (!etag) throw new S3Error(response.status, null, 'upload part');
        return etag;
    }

    async completeMultipart(key: string, uploadId: string, parts: StoredPart[]): Promise<number> {
        const xml =
            '<CompleteMultipartUpload>' +
            parts
                .map(
                    (part) =>
                        `<Part><PartNumber>${part.partNumber}</PartNumber><ETag>${xmlEscape(part.etag)}</ETag></Part>`,
                )
                .join('') +
            '</CompleteMultipartUpload>';
        const response = await this.call('POST', this.url(key, { uploadId }), {
            headers: { 'Content-Type': 'application/xml' },
            body: utf8(xml),
        });
        if (!response.ok) throw await errorOf(response, 'complete multipart upload');
        // S3 的这个操作出错时也可能回 200，错误写在响应体里
        const text = await response.text();
        if (text.includes('<Error>'))
            throw new S3Error(response.status, xmlValue(text, 'Code'), 'complete multipart upload');
        const size = await this.size(key);
        if (size === null) throw new S3Error(404, 'NoSuchKey', 'complete multipart upload');
        return size;
    }

    async abortMultipart(key: string, uploadId: string): Promise<void> {
        try {
            await discard(await this.call('DELETE', this.url(key, { uploadId })));
        } catch {
            // 已经不存在，或者暂时连不上：没完成的分片上传会被存储桶的生命周期规则清掉
        }
    }

    async delete(keys: string[]): Promise<void> {
        for (let start = 0; start < keys.length; start += DELETE_BATCH) {
            const batch = keys.slice(start, start + DELETE_BATCH);
            if (batch.length === 1) {
                const response = await this.call('DELETE', this.url(batch[0]!));
                if (!response.ok && response.status !== 404) throw await errorOf(response, 'delete');
                await discard(response);
                continue;
            }
            const xml =
                '<Delete><Quiet>true</Quiet>' +
                batch.map((key) => `<Object><Key>${xmlEscape(key)}</Key></Object>`).join('') +
                '</Delete>';
            const body = utf8(xml);
            // DeleteObjects 要求带上内容的 MD5
            const md5 = new Uint8Array(await crypto.subtle.digest('MD5', body));
            const response = await this.call('POST', `${this.base}?delete=`, {
                headers: { 'Content-Type': 'application/xml', 'Content-MD5': btoa(String.fromCharCode(...md5)) },
                body,
            });
            if (!response.ok) throw await errorOf(response, 'delete');
            // 安静模式下只列出删不掉的
            const text = await response.text();
            if (text.includes('<Error>')) throw new S3Error(response.status, xmlValue(text, 'Code'), 'delete');
        }
    }

    // ---------------------------------------------------------------- 内部

    private url(key: string, query: Record<string, string> = {}): string {
        const path = key.split('/').map(encodeURIComponent).join('/');
        const search = new URLSearchParams(query).toString();
        return `${this.base}/${path}${search ? `?${search}` : ''}`;
    }

    private async call(
        method: string,
        url: string,
        init: {
            headers?: Record<string, string>;
            body?: ReadableStream<Uint8Array> | Uint8Array;
            /** 内容的 SHA-256（十六进制）。不给时内容不参与签名 */
            payloadHash?: string | null;
        } = {},
    ): Promise<Response> {
        const headers = new Headers(init.headers);
        headers.set('X-Amz-Content-Sha256', init.payloadHash ?? 'UNSIGNED-PAYLOAD');
        const signed = await this.client.sign(url, { method, headers, body: init.body });
        // 不能写成 this.send(...)：Workers 里 fetch 被当作别的对象的方法调用时会报 Illegal invocation
        const send = this.send;
        this.sent++;
        return send(signed);
    }
}

/** 探测对象的内容：开启前写进去、读回来核对、再删掉。 */
export const PROBE_KEY = '.securenote-probe';

/** 写入、读回、删除一个探测对象。三步都成功才算能用；不能用时抛出 S3Error。 */
export async function probe(store: S3Store): Promise<void> {
    const content = `securenote ${toBase64Url(crypto.getRandomValues(new Uint8Array(12)))}`;
    await store.putText(PROBE_KEY, content, 'text/plain');
    const object = await store.get(PROBE_KEY);
    const text = object?.body ? await new Response(object.body).text() : null;
    if (text !== content) throw new S3Error(200, 'ProbeMismatch', 'read back the probe object');
    await store.delete([PROBE_KEY]);
}
