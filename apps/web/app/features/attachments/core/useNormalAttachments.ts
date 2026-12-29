// 普通区的附件怎么显示、怎么上传（docs/11-attachments.md 第 7 节，docs/14-web-client.md 第 5.6 节）。
//
// 图片、音视频直接用接口的地址，浏览器带着会话 cookie 去取；上传的是文件本身。
// 私密笔记本的那一份在 features/vault/core/useVaultAttachments.ts：同样的接口，中间多了加解密。
//
// 普通区这个空间在应用启动时就被引用到（登出时要清它的缓存），所以这个文件会进首屏的包。
// 上传的那一整套（限额、哈希、缩略图、分片、重试）因此不在这里直接引用，第一次上传时才加载。
import { ref } from 'vue';
import type { SpaceAttachments } from '../../notes/core/space';
import { useNotify } from '../../shell/core/notify';
import { attachmentsGateway, fileUrl, thumbUrl } from './attachments.gateway';
import { useUploadsStore } from './uploads.store';
import type { Uploader } from './useUploader';

export function useNormalAttachments(): SpaceAttachments {
    // 提示和「正在上传几个文件」要在 setup 里取得，先拿好
    const notify = useNotify();
    const uploads = useUploadsStore();
    let uploader: Promise<Uploader> | null = null;
    const loadUploader = (): Promise<Uploader> => {
        uploader ??= import('./useUploader').then(
            ({ createUploader }) => createUploader(notify, uploads),
            (error: unknown) => {
                // 没加载下来（断网）：下次再试
                uploader = null;
                throw error;
            },
        );
        return uploader;
    };

    return {
        resolve: async (id) => ({ url: fileUrl(id), release: () => undefined }),
        // 视频的封面。先问一下有没有缩略图，免得去取一个不存在的地址
        resolveThumbnail: async (id) => {
            const { attachment } = await attachmentsGateway.getUpload(id);
            if (!attachment.has_thumb) throw new Error('This attachment has no thumbnail');
            return { url: thumbUrl(id), release: () => undefined };
        },
        upload: async (file, onProgress) => (await loadUploader()).upload(file, onProgress),
        // 文件卡片：一律下载，不在浏览器里打开
        open: (id) => {
            const link = document.createElement('a');
            link.href = fileUrl(id);
            link.download = '';
            link.rel = 'noopener';
            link.click();
        },
        // 地址是现成的，没有要等的事
        activity: ref(''),
    };
}
