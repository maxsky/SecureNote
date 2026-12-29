// 私密笔记本里的附件怎么显示、怎么上传（docs/11-attachments.md 第 6、7 节）。
//
// 和普通区的那一份（attachments/core/useNormalAttachments.ts）是同一个接口：
//   显示：下载密文 → 解密 → Blob URL（vault-files.ts）。上锁时这些地址全部失效
//   上传：先在浏览器里分块加密，传上去的是密文；文件名、类型、尺寸加密在元数据里
//   文件卡片：解密之后交给浏览器保存
// 视频首版是整个下载、解密之后才能播放：大的要等一会儿，这里给出进度，超过 200 MB 时先说一声。
import { computed, onBeforeUnmount, ref } from 'vue';
import { kindOf } from '../../attachments/core/upload';
import { useUploader } from '../../attachments/core/useUploader';
import type { SpaceAttachments } from '../../notes/core/space';
import { ApiError } from '../../shell/core/api';
import { useNotify } from '../../shell/core/notify';
import { describeCommonError } from '../../shell/core/texts';
import { saveBlob } from '../../../utils/helper/download';
import { VAULT_TEXT } from './texts';
import type { VaultFiles } from './vault-files';
import { currentVaultFiles, keepVaultUnlocked, vaultSealedUploads } from './vault-session';

/** 超过这么大的视频：先提示要等（docs/11-attachments.md 第 6.1 节） */
export const LARGE_VIDEO_BYTES = 200 * 1024 * 1024;
/** 超过这么大的附件：下载、解密的时候显示进度。再小的一眨眼就好了，显示进度只会闪一下 */
export const PROGRESS_BYTES = 16 * 1024 * 1024;

function unlocked(): VaultFiles {
    const files = currentVaultFiles();
    // 本机已经是上锁状态了，这不是服务端返回的错误
    if (!files) throw new ApiError('vault_locked', 423, 'The vault is locked');
    return files;
}

export function useVaultAttachments(): SpaceAttachments {
    const text = VAULT_TEXT.attachments;
    const notify = useNotify();
    const uploader = useUploader(vaultSealedUploads(true));

    /** 正在下载、解密的大附件，以及各自的进度 */
    const preparing = ref(new Map<string, number>());
    const activity = computed(() => {
        if (preparing.value.size === 0) return '';
        const ratios = [...preparing.value.values()];
        return text.preparing(Math.floor((ratios.reduce((sum, ratio) => sum + ratio, 0) / ratios.length) * 100));
    });
    const report = (id: string, ratio: number | null): void => {
        const next = new Map(preparing.value);
        if (ratio === null) next.delete(id);
        else next.set(id, ratio);
        preparing.value = next;
    };

    /** 编辑栏关掉之后还没用完的地址：一并交还 */
    const held = new Set<() => void>();
    onBeforeUnmount(() => {
        for (const release of [...held]) release();
    });

    async function resolve(id: string, variant: 'body' | 'thumb'): Promise<{ url: string; release(): void }> {
        const files = unlocked();
        let watched = false;
        if (variant === 'body') {
            const meta = await files.info(id);
            watched = meta.size >= PROGRESS_BYTES;
            if (meta.size >= LARGE_VIDEO_BYTES && kindOf(meta.mime) === 'video') {
                notify.info(text.largeVideo(meta.name, Math.round(meta.size / (1024 * 1024))));
            }
        }
        try {
            const resolved = await files.resolve(
                id,
                variant,
                watched ? (ratio) => report(id, Math.min(ratio, 0.99)) : undefined,
            );
            const release = (): void => {
                held.delete(release);
                resolved.release();
            };
            held.add(release);
            return { url: resolved.url, release };
        } finally {
            if (watched) report(id, null);
        }
    }

    return {
        resolve: (id) => resolve(id, 'body'),
        resolveThumbnail: (id) => resolve(id, 'thumb'),
        // 加密和上传都要用到钥匙：传一个大文件的这段时间不自动上锁
        upload: (file, onProgress) => keepVaultUnlocked(() => uploader.upload(file, onProgress)),
        open: (id) => {
            void (async () => {
                try {
                    const files = unlocked();
                    const meta = await files.info(id);
                    const watched = meta.size >= PROGRESS_BYTES;
                    try {
                        const file = await files.file(
                            id,
                            watched ? (ratio) => report(id, Math.min(ratio, 0.99)) : undefined,
                        );
                        saveBlob(file, file.name);
                    } finally {
                        if (watched) report(id, null);
                    }
                } catch (error) {
                    notify.error(text.downloadFailed(describeCommonError(error)));
                }
            })();
        },
        activity,
    };
}
