// 上传一个文件的完整流程（docs/11-attachments.md 第 2 节）。
//
// 这里不依赖浏览器的具体能力：哈希、缩略图、接口、等待都由调用方传入，所以流程本身可以单独测试。
//
//   检查限额 → 算哈希、生成缩略图 → 初始化（预留配额）→ 传文件（小文件一次传完，大文件分片）
//   → 传缩略图 → 完成
//
// 断网时不放弃：连不上服务器的分片隔一会儿重试，间隔逐次拉长；浏览器报告离线时等它恢复再试。
// 服务端明确拒绝的（配额满了、文件太大）不重试，并且取消这次上传，把预留的配额退回去。
import type { Attachment, AttachmentKind, UploadSession } from '@securenote/api-contract';
import { CLIENT_ERROR, isApiError } from '../../shell/core/api';
import type { AttachmentsGateway } from './attachments.gateway';

/** 同时上传几个分片。真实环境里实测：3 个时偶尔有请求被网络层重置，2 个没有出现，总耗时差不多。 */
export const PART_CONCURRENCY = 2;
/** 连不上服务器时的重试间隔，逐次拉长。全部试完还不行才放弃 */
export const RETRY_DELAYS_MS = [1000, 2000, 4000, 8000, 15_000, 30_000];
/** 不超过这个大小的文件算哈希（一次读进内存，交给浏览器算）。更大的文件没有哈希 */
export const HASH_MAX_BYTES = 16 * 1024 * 1024;

/** 可以在笔记里直接显示或播放的类型。与服务端的内联白名单一致，其余的一律按普通文件处理。 */
const IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/avif', 'image/bmp']);
const VIDEO_TYPES = new Set(['video/mp4', 'video/webm']);
const AUDIO_TYPES = new Set([
    'audio/mpeg',
    'audio/mp4',
    'audio/aac',
    'audio/ogg',
    'audio/wav',
    'audio/webm',
    'audio/flac',
]);

/**
 * 文件算哪一种附件。按类型判断，不看扩展名。
 * 浏览器显示不了的图片（SVG、HEIC、TIFF……）和播放不了的视频按普通文件处理：
 * 它们在笔记里显示成一个可以下载的卡片，而不是一张裂开的图。
 */
export function kindOf(mime: string): AttachmentKind {
    const type = mime.toLowerCase();
    if (IMAGE_TYPES.has(type)) return 'image';
    if (VIDEO_TYPES.has(type)) return 'video';
    if (AUDIO_TYPES.has(type)) return 'audio';
    return 'file';
}

/** 上传之前在本机就能发现的问题：不发请求，直接告诉用户。 */
export class UploadRejected extends Error {
    constructor(
        readonly reason: 'too_large' | 'video_disabled' | 'empty',
        readonly maxBytes?: number,
    ) {
        super(reason);
        this.name = 'UploadRejected';
    }
}

export interface UploadLimits {
    attachment_max_bytes: number;
    allow_video_upload: boolean;
}

export interface MediaInfo {
    /** 缩略图。生成不了时为 null */
    thumb: Blob | null;
    width: number | null;
    height: number | null;
    durationMs: number | null;
}

export interface UploadDeps {
    gateway: AttachmentsGateway;
    newId(): string;
    /** 当前的限额。读不到时返回 null，那就只靠服务端检查 */
    limits(): Promise<UploadLimits | null>;
    /** 文件内容的 SHA-256，Base64URL。算不了时返回 null */
    hash(file: Blob): Promise<string | null>;
    /** 图片和视频的尺寸、时长和缩略图。别的文件、或者生成不了时各项为 null */
    inspect(file: File, kind: AttachmentKind): Promise<MediaInfo>;
    sleep(ms: number): Promise<void>;
    /** 浏览器此刻认为有没有网络 */
    isOnline(): boolean;
    /** 等到浏览器报告网络恢复 */
    waitOnline(): Promise<void>;
}

/** 加密之后要上传的东西。 */
export interface SealedUpload {
    /** 分块密文 */
    body: Blob;
    /** 加密过的缩略图。没有缩略图时为 null */
    thumb: Blob | null;
    metaEnc: string;
    wrappedDek: string;
    noncePrefix: string;
}

/**
 * 私密附件：上传之前先在浏览器里加密。文件名、类型、尺寸都加密在元数据里，
 * 服务端只知道密文有多大（docs/11-attachments.md 第 6 节）。
 */
export type Sealer = (file: File, id: string, info: MediaInfo) => Promise<SealedUpload>;

export interface UploadOptions {
    /** 0–1 的进度 */
    onProgress?(ratio: number): void;
    signal?: AbortSignal;
    /** 传了它就是私密附件：先用它加密，上传的是密文 */
    seal?: Sealer;
}

const isNetworkError = (error: unknown): boolean => isApiError(error) && error.code === CLIENT_ERROR.network;

/** 连不上服务器时重试；别的错误直接抛出。 */
async function withRetry<T>(deps: UploadDeps, signal: AbortSignal | undefined, run: () => Promise<T>): Promise<T> {
    for (let attempt = 0; ; attempt++) {
        try {
            return await run();
        } catch (error) {
            if (!isNetworkError(error) || signal?.aborted) throw error;
            if (!deps.isOnline()) {
                // 明确知道断网了：等网络恢复，不消耗重试次数
                await deps.waitOnline();
                attempt = -1;
                continue;
            }
            const delay = RETRY_DELAYS_MS[attempt];
            if (delay === undefined) throw error;
            await deps.sleep(delay);
        }
    }
}

/** 上传一个文件，返回服务端确认的附件。 */
export async function uploadFile(file: File, deps: UploadDeps, options: UploadOptions = {}): Promise<Attachment> {
    const { gateway } = deps;
    const { signal } = options;
    const kind = kindOf(file.type);

    if (file.size === 0) throw new UploadRejected('empty');
    const limits = await deps.limits().catch(() => null);
    if (limits) {
        if (file.size > limits.attachment_max_bytes) throw new UploadRejected('too_large', limits.attachment_max_bytes);
        if (!limits.allow_video_upload && (kind === 'video' || file.type.toLowerCase().startsWith('video/'))) {
            throw new UploadRejected('video_disabled');
        }
    }

    const [info, sha256] = await Promise.all([
        deps.inspect(file, kind).catch((): MediaInfo => ({ thumb: null, width: null, height: null, durationMs: null })),
        // 私密附件传上去的是密文，明文的哈希不能交给服务端
        !options.seal && file.size <= HASH_MAX_BYTES ? deps.hash(file).catch(() => null) : Promise.resolve(null),
    ]);

    const id = deps.newId();
    // 私密附件：加密之后，要传的内容、缩略图和初始化时提交的字段都换成密文的那一套
    const sealed = options.seal ? await options.seal(file, id, info) : null;
    const body: Blob = sealed ? sealed.body : file;
    const thumb = sealed ? sealed.thumb : info.thumb;
    let session: UploadSession | null = null;
    try {
        session = await withRetry(deps, signal, () =>
            gateway.init(
                sealed
                    ? {
                          id,
                          scope: 'vault',
                          // 种类也不告诉服务端
                          kind: 'file',
                          size: body.size,
                          thumb_size: thumb?.size ?? 0,
                          // 明文的那几项一律是空的：真正的值加密在 meta_enc 里
                          name: '',
                          mime: 'application/octet-stream',
                          width: null,
                          height: null,
                          duration_ms: null,
                          sha256: null,
                          meta_enc: sealed.metaEnc,
                          wrapped_dek: sealed.wrappedDek,
                          nonce_prefix: sealed.noncePrefix,
                      }
                    : {
                          id,
                          scope: 'normal',
                          kind,
                          size: file.size,
                          thumb_size: info.thumb?.size ?? 0,
                          name: file.name.slice(0, 255),
                          mime: file.type || 'application/octet-stream',
                          width: info.width,
                          height: info.height,
                          duration_ms: info.durationMs,
                          sha256,
                      },
            ),
        );
        if (session.attachment.status === 'committed') return session.attachment;

        await sendBody(body, id, session, deps, options);
        if (thumb) {
            // 缩略图传不上去不妨碍附件本身：服务端在完成时发现没有，就当作没有缩略图
            await gateway.putThumb(id, thumb).catch(() => undefined);
        }
        try {
            return await withRetry(deps, signal, () => gateway.complete(id));
        } catch (error) {
            // 服务端说还缺分片（记录分片的那次写入丢了）：按它说的补上，再完成一次
            if (!(isApiError(error) && error.code === 'conflict' && Array.isArray(error.details.missing_parts))) {
                throw error;
            }
            const again = await withRetry(deps, signal, () => gateway.getUpload(id));
            await sendBody(body, id, again, deps, options);
            return await withRetry(deps, signal, () => gateway.complete(id));
        }
    } catch (error) {
        // 没传成：把预留的配额退回去。这一步自己失败也没关系，服务端过几天会清掉没完成的上传
        if (session) void gateway.cancel(id).catch(() => undefined);
        throw error;
    }
}

/** 把文件内容传上去：小文件一次传完，大文件按服务端给的分片大小逐片上传，已经传完的跳过。 */
async function sendBody(
    file: Blob,
    id: string,
    session: UploadSession,
    deps: UploadDeps,
    { onProgress, signal }: UploadOptions,
): Promise<void> {
    const { gateway } = deps;
    const { mode, part_size: partSize, total_parts: totalParts, completed_parts: completed } = session.upload;
    /** 每个分片已经发出去的字节数。重试时从 0 重新算 */
    const sent = new Map<number, number>();
    const sizeOf = (part: number): number =>
        mode === 'single' ? file.size : part < totalParts ? partSize : file.size - partSize * (totalParts - 1);
    for (const part of completed) sent.set(part, sizeOf(part));
    const report = () => {
        let total = 0;
        for (const loaded of sent.values()) total += loaded;
        onProgress?.(Math.min(1, total / file.size));
    };
    report();

    const pending: number[] = [];
    for (let part = 1; part <= totalParts; part++) if (!completed.includes(part)) pending.push(part);

    const sendPart = (part: number): Promise<void> =>
        withRetry(deps, signal, () => {
            const track = {
                onProgress: (loaded: number) => (sent.set(part, Math.min(loaded, sizeOf(part))), report()),
                signal,
            };
            sent.set(part, 0);
            return mode === 'single'
                ? gateway.putBody(id, file, track)
                : gateway.putPart(
                      id,
                      part,
                      file.slice((part - 1) * partSize, (part - 1) * partSize + sizeOf(part)),
                      track,
                  );
        }).then(() => {
            sent.set(part, sizeOf(part));
            report();
        });

    // 几个分片同时传。任何一个彻底失败，其余的做完手上那片就停
    let failure: unknown = null;
    const worker = async (): Promise<void> => {
        for (;;) {
            const part = pending.shift();
            if (part === undefined || failure !== null) return;
            try {
                await sendPart(part);
            } catch (error) {
                failure = error;
            }
        }
    };
    await Promise.all(Array.from({ length: Math.min(PART_CONCURRENCY, pending.length) }, worker));
    if (failure !== null) throw failure;
}
