// 编辑器宿主的上传入口：把文件排队、逐个上传，失败时告诉用户原因。
import type { Attachment } from '@securenote/api-contract';
import type { UploadedAttachment } from '@securenote/editor';
import { settingsGateway } from '../../settings/core/settings.gateway';
import { type Notifier, useNotify } from '../../shell/core/notify';
import { uuidv7 } from '../../../utils/helper/id';
import { attachmentsGateway } from './attachments.gateway';
import { inspectMedia, sha256Base64Url } from './media.client';
import { describeUploadError } from './texts';
import { kindOf, type SealedUpload, type Sealer, type UploadDeps, uploadFile, type UploadLimits } from './upload';
import { useUploadsStore } from './uploads.store';

/** 限额读一次之后用多久。期间主人在设置里改了也没关系，服务端还会再检查一遍 */
const LIMITS_TTL_MS = 60_000;
let limitsCache: { at: number; value: UploadLimits } | null = null;

async function currentLimits(): Promise<UploadLimits | null> {
    if (limitsCache && Date.now() - limitsCache.at < LIMITS_TTL_MS) return limitsCache.value;
    const { limits } = await settingsGateway.getSettings();
    limitsCache = { at: Date.now(), value: limits };
    return limits;
}

const deps: UploadDeps = {
    gateway: attachmentsGateway,
    newId: () => uuidv7(),
    limits: currentLimits,
    hash: sha256Base64Url,
    inspect: inspectMedia,
    sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    isOnline: () => navigator.onLine,
    waitOnline: () => new Promise((resolve) => window.addEventListener('online', () => resolve(), { once: true })),
};

/** 上传一个文件，不经过编辑器的排队和提示。导入时用：它自己一个一个地传，失败了记进报告。 */
export const uploadDirect = (file: File) => uploadFile(file, deps);

/**
 * 私密附件的上传：先在浏览器里加密，传上去的是密文（docs/11-attachments.md 第 6 节）。
 * 上传前的限额检查照常在本机做：密文的类型服务端看不到，「不允许上传视频」只有这里拦得住。
 */
export interface SealedUploads {
    /**
     * 这一次上传用的加密步骤（attachments/core/vault-attachments.ts 的 createSealer）。
     * onProgress 报告加密到了第几块
     */
    sealer(onProgress: (done: number, total: number) => void): Promise<Sealer>;
    /** 传完之后：这个附件的密文元数据和原文件。拿着它们马上就能显示，不用等同步、也不用再下载解密 */
    uploaded?(id: string, sealed: SealedUpload, file: File): void;
}

/** 加密占进度的这一段，剩下的是上传 */
const SEAL_SHARE = 0.3;

/** 传一个私密附件，不经过编辑器的排队和提示。导入、从普通区移入时用。 */
export async function uploadSealedDirect(
    file: File,
    sealed: SealedUploads,
    onProgress?: (ratio: number) => void,
): Promise<Attachment> {
    const seal = await sealed.sealer((done, total) => onProgress?.((total > 0 ? done / total : 1) * SEAL_SHARE));
    const made: { sealed: SealedUpload | null } = { sealed: null };
    const attachment = await uploadFile(file, deps, {
        seal: async (source, id, info) => (made.sealed = await seal(source, id, info)),
        onProgress: (ratio) => onProgress?.(SEAL_SHARE + (1 - SEAL_SHARE) * ratio),
    });
    if (made.sealed) sealed.uploaded?.(attachment.id, made.sealed, file);
    return attachment;
}

/** 文件一个一个传（每个文件内部同时传两个分片）：几个大文件同时传只会互相抢带宽 */
let queue: Promise<unknown> = Promise.resolve();

export interface Uploader {
    upload(file: File, onProgress?: (ratio: number) => void): Promise<UploadedAttachment>;
}

/**
 * 排队上传。提示和「正在上传几个文件」由调用方传入：它们要在组件的 setup 里取得，
 * 而这个文件可以等到真的要上传时才加载（见 useNormalAttachments.ts）。
 * @param sealed 给了它就是私密附件：每个文件先加密再上传
 */
export function createUploader(
    notify: Pick<Notifier, 'error'>,
    uploads: { begin(): void; end(): void },
    sealed?: SealedUploads,
): Uploader {
    /** 上传一个文件。失败时已经提示过用户，这里照样抛出，让编辑器去掉占位。 */
    function upload(file: File, onProgress?: (ratio: number) => void): Promise<UploadedAttachment> {
        uploads.begin();
        const run = queue.then((): Promise<UploadedAttachment> =>
            sealed
                ? // 服务端不知道私密附件的文件名和种类（一律是 file），编辑器要的这几项取自文件本身
                  uploadSealedDirect(file, sealed, onProgress).then((attachment) => ({
                      id: attachment.id,
                      name: file.name.slice(0, 255),
                      size: file.size,
                      kind: kindOf(file.type),
                  }))
                : uploadFile(file, deps, { onProgress }).then((attachment) => ({
                      id: attachment.id,
                      name: attachment.name,
                      size: attachment.size,
                      kind: attachment.kind,
                  })),
        );
        queue = run.catch(() => undefined);
        return run
            .catch((error: unknown) => {
                notify.error(describeUploadError(error, file.name));
                throw error;
            })
            .finally(() => uploads.end());
    }

    return { upload };
}

/** 在组件的 setup 里用的写法。 */
export function useUploader(sealed?: SealedUploads): Uploader {
    return createUploader(useNotify(), useUploadsStore(), sealed);
}
