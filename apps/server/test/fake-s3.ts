// 一个假的 R2 S3 接口：核对签名和内容哈希，再把操作翻译成本地模拟的 R2 绑定上的操作。
// 附件和备份的测试在「S3 接口」模式下跑时，请求走 S3Store → 这里 → 本地存储桶，
// 所以测试里直接查看存储桶的断言在两种模式下都成立。
//
// 只实现 S3Store 用到的那几个操作，行为照着 R2 的 S3 接口文档：
// https://developers.cloudflare.com/r2/api/s3/api/
import { AwsV4Signer } from 'aws4fetch';

export const FAKE_S3 = {
    accountId: '0123456789abcdef0123456789abcdef',
    bucket: 'securenote-test-files',
    accessKeyId: 'testaccesskeyid0123456789abcdef0',
    secretAccessKey: 'testsecretaccesskey0123456789abcdef0123456789abcdef0123456789ab',
} as const;

export interface FakeS3Call {
    method: string;
    /** 对象的 key；对存储桶本身的操作（批量删除）为空字符串 */
    key: string;
    /** 查询参数的名字，比如 uploads、partNumber,uploadId、delete */
    query: string;
}

export interface FakeS3 {
    handle(request: Request): Promise<Response>;
    calls: FakeS3Call[];
    /** 让下一个匹配的请求失败，用来测出错时的处理 */
    failNext(match: (call: FakeS3Call) => boolean, response: () => Response): void;
}

const xml = (body: string, status = 200) =>
    new Response(`<?xml version="1.0" encoding="UTF-8"?>${body}`, {
        status,
        headers: { 'Content-Type': 'application/xml' },
    });

const s3Error = (status: number, code: string) =>
    xml(`<Error><Code>${code}</Code><Message>${code}</Message></Error>`, status);

const hex = (bytes: ArrayBuffer): string =>
    Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, '0')).join('');

const unescape = (text: string) =>
    text
        .replace(/&quot;/g, '"')
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&amp;/g, '&');

export function createFakeS3(bucket: R2Bucket, credentials: typeof FAKE_S3 = FAKE_S3): FakeS3 {
    const calls: FakeS3Call[] = [];
    const failures: { match: (call: FakeS3Call) => boolean; response: () => Response }[] = [];

    async function verifySignature(request: Request, url: URL): Promise<Response | null> {
        const auth = request.headers.get('Authorization') ?? '';
        const credential = /Credential=([^/]+)\//.exec(auth)?.[1];
        if (credential !== credentials.accessKeyId) return s3Error(403, 'InvalidAccessKeyId');
        const headers = new Headers(request.headers);
        headers.delete('Authorization');
        const signer = new AwsV4Signer({
            method: request.method,
            url: url.toString(),
            headers,
            accessKeyId: credentials.accessKeyId,
            secretAccessKey: credentials.secretAccessKey,
            service: 's3',
            region: 'auto',
            datetime: request.headers.get('X-Amz-Date') ?? '',
        });
        const expected = await signer.authHeader();
        return expected === auth ? null : s3Error(403, 'SignatureDoesNotMatch');
    }

    async function handle(request: Request): Promise<Response> {
        const url = new URL(request.url);
        if (url.hostname !== `${credentials.accountId}.r2.cloudflarestorage.com`) {
            return new Response('unknown host', { status: 502 });
        }
        const [, bucketName = '', ...rest] = url.pathname.split('/');
        const key = rest.map(decodeURIComponent).join('/');
        const call: FakeS3Call = { method: request.method, key, query: [...url.searchParams.keys()].join(',') };
        calls.push(call);

        const failure = failures.findIndex((f) => f.match(call));
        if (failure >= 0) return failures.splice(failure, 1)[0]!.response();

        const denied = await verifySignature(request, url);
        if (denied) return denied;
        if (decodeURIComponent(bucketName) !== credentials.bucket) return s3Error(404, 'NoSuchBucket');

        // 内容的哈希：给了就核对，UNSIGNED-PAYLOAD 时不核对
        const body = ['GET', 'HEAD'].includes(request.method) ? null : await request.arrayBuffer();
        const declared = request.headers.get('X-Amz-Content-Sha256');
        if (!declared) return s3Error(400, 'InvalidRequest');
        if (declared !== 'UNSIGNED-PAYLOAD' && body && hex(await crypto.subtle.digest('SHA-256', body)) !== declared) {
            return s3Error(400, 'XAmzContentSHA256Mismatch');
        }

        const params = url.searchParams;
        switch (request.method) {
            case 'PUT': {
                if (params.has('partNumber')) {
                    const upload = bucket.resumeMultipartUpload(key, params.get('uploadId')!);
                    try {
                        const part = await upload.uploadPart(Number(params.get('partNumber')), body!);
                        return new Response(null, { status: 200, headers: { ETag: `"${part.etag}"` } });
                    } catch {
                        return s3Error(404, 'NoSuchUpload');
                    }
                }
                const contentType = request.headers.get('Content-Type');
                const object = await bucket.put(key, body!, contentType ? { httpMetadata: { contentType } } : {});
                return new Response(null, { status: 200, headers: { ETag: object.httpEtag } });
            }
            case 'HEAD': {
                const object = await bucket.head(key);
                if (!object) return new Response(null, { status: 404 });
                return new Response(null, {
                    status: 200,
                    headers: { 'Content-Length': String(object.size), ETag: object.httpEtag },
                });
            }
            case 'GET': {
                const object = await bucket.get(key, { range: request.headers, onlyIf: request.headers });
                if (!object) return s3Error(404, 'NoSuchKey');
                const headers = new Headers({ ETag: object.httpEtag });
                if (object.httpMetadata?.contentType) headers.set('Content-Type', object.httpMetadata.contentType);
                if (!('body' in object)) {
                    return new Response(null, { status: request.headers.has('If-None-Match') ? 304 : 412, headers });
                }
                const range = object.range as { offset?: number; length?: number; suffix?: number } | undefined;
                if (request.headers.has('Range') && range) {
                    let offset: number;
                    let length: number;
                    if (typeof range.suffix === 'number') {
                        length = Math.min(range.suffix, object.size);
                        offset = object.size - length;
                    } else {
                        offset = range.offset ?? 0;
                        length = range.length ?? object.size - offset;
                    }
                    headers.set('Content-Range', `bytes ${offset}-${offset + length - 1}/${object.size}`);
                    headers.set('Content-Length', String(length));
                    return new Response(object.body, { status: 206, headers });
                }
                headers.set('Content-Length', String(object.size));
                return new Response(object.body, { status: 200, headers });
            }
            case 'POST': {
                if (params.has('uploads')) {
                    const upload = await bucket.createMultipartUpload(key);
                    return xml(
                        `<InitiateMultipartUploadResult><Bucket>${credentials.bucket}</Bucket><Key>${key}</Key>` +
                            `<UploadId>${upload.uploadId}</UploadId></InitiateMultipartUploadResult>`,
                    );
                }
                const text = new TextDecoder().decode(body!);
                if (params.has('uploadId')) {
                    const parts = [...text.matchAll(/<PartNumber>(\d+)<\/PartNumber><ETag>([^<]*)<\/ETag>/g)].map(
                        (match) => ({ partNumber: Number(match[1]), etag: unescape(match[2]!).replace(/^"|"$/g, '') }),
                    );
                    try {
                        const object = await bucket.resumeMultipartUpload(key, params.get('uploadId')!).complete(parts);
                        return xml(
                            `<CompleteMultipartUploadResult><Key>${key}</Key><ETag>${object.httpEtag}</ETag></CompleteMultipartUploadResult>`,
                        );
                    } catch {
                        // S3 的这个操作出错时回 200，错误写在响应体里
                        return xml('<Error><Code>InvalidPart</Code><Message>InvalidPart</Message></Error>');
                    }
                }
                if (params.has('delete')) {
                    const md5 = request.headers.get('Content-MD5');
                    const actual = btoa(
                        String.fromCharCode(...new Uint8Array(await crypto.subtle.digest('MD5', body!))),
                    );
                    if (md5 !== actual) return s3Error(400, 'BadDigest');
                    const keys = [...text.matchAll(/<Key>([^<]*)<\/Key>/g)].map((match) => unescape(match[1]!));
                    if (keys.length > 1000) return s3Error(400, 'MalformedXML');
                    await bucket.delete(keys);
                    return xml('<DeleteResult></DeleteResult>');
                }
                return s3Error(400, 'InvalidRequest');
            }
            case 'DELETE': {
                if (params.has('uploadId')) {
                    try {
                        await bucket.resumeMultipartUpload(key, params.get('uploadId')!).abort();
                        return new Response(null, { status: 204 });
                    } catch {
                        return s3Error(404, 'NoSuchUpload');
                    }
                }
                await bucket.delete(key);
                return new Response(null, { status: 204 });
            }
            default:
                return s3Error(405, 'MethodNotAllowed');
        }
    }

    return {
        handle,
        calls,
        failNext(match, response) {
            failures.push({ match, response });
        },
    };
}
