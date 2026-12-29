// 需要浏览器才能做的两件事：算文件的哈希，取图片和视频的尺寸并生成缩略图
//（docs/11-attachments.md 第 2 节：哈希和缩略图都由客户端生成，服务端没有那个 CPU）。
import type { AttachmentKind } from '@securenote/api-contract';
import type { MediaInfo } from './upload';

/** 缩略图最长边的像素数 */
const THUMB_EDGE = 480;
/** 缩略图的大小上限，与服务端一致。超过的不要 */
const THUMB_MAX_BYTES = 1024 * 1024;
/** 等视频解码出第一帧最多等多久 */
const VIDEO_TIMEOUT_MS = 8000;

const NONE: MediaInfo = { thumb: null, width: null, height: null, durationMs: null };

/** 文件内容的 SHA-256，Base64URL。整个文件读进内存交给浏览器算，所以只用于小文件。 */
export async function sha256Base64Url(file: Blob): Promise<string> {
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', await file.arrayBuffer()));
    let binary = '';
    for (const byte of digest) binary += String.fromCharCode(byte);
    return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** 把一幅画面缩小到最长边 480 像素，编码成 WebP（浏览器不支持时退到 JPEG）。 */
async function shrink(source: CanvasImageSource, width: number, height: number): Promise<Blob | null> {
    if (width <= 0 || height <= 0) return null;
    const scale = Math.min(1, THUMB_EDGE / Math.max(width, height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(width * scale));
    canvas.height = Math.max(1, Math.round(height * scale));
    const context = canvas.getContext('2d');
    if (!context) return null;
    context.drawImage(source, 0, 0, canvas.width, canvas.height);
    const encode = (type: string) => new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, 0.8));
    let blob = await encode('image/webp');
    // 不支持 WebP 编码的浏览器会悄悄给出 PNG，它可能很大：改用 JPEG
    if (!blob || blob.type !== 'image/webp') blob = await encode('image/jpeg');
    return blob && blob.size <= THUMB_MAX_BYTES ? blob : null;
}

async function inspectImage(file: File): Promise<MediaInfo> {
    const bitmap = await createImageBitmap(file);
    try {
        return {
            thumb: await shrink(bitmap, bitmap.width, bitmap.height),
            width: bitmap.width,
            height: bitmap.height,
            durationMs: null,
        };
    } finally {
        bitmap.close();
    }
}

/** 视频：读出尺寸和时长，取靠前的一帧做缩略图。 */
function inspectVideo(file: File): Promise<MediaInfo> {
    return new Promise<MediaInfo>((resolve) => {
        const url = URL.createObjectURL(file);
        const video = document.createElement('video');
        let settled = false;
        const finish = (info: MediaInfo) => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            video.removeAttribute('src');
            video.load();
            URL.revokeObjectURL(url);
            resolve(info);
        };
        const dimensions = (): MediaInfo => ({
            thumb: null,
            width: video.videoWidth || null,
            height: video.videoHeight || null,
            durationMs: Number.isFinite(video.duration) ? Math.round(video.duration * 1000) : null,
        });
        // 解不出画面（浏览器不支持这种编码）时至少把读到的尺寸和时长带回去
        const timer = setTimeout(() => finish(dimensions()), VIDEO_TIMEOUT_MS);
        video.muted = true;
        video.playsInline = true;
        video.preload = 'auto';
        video.onerror = () => finish(NONE);
        video.onloadeddata = () => {
            // 第一帧常常是黑的，往后挪一点
            const target = Math.min(1, (video.duration || 0) / 10);
            if (target > 0) video.currentTime = target;
            else void capture();
        };
        video.onseeked = () => void capture();
        const capture = async () => {
            const info = dimensions();
            const thumb = await shrink(video, video.videoWidth, video.videoHeight).catch(() => null);
            finish({ ...info, thumb });
        };
        video.src = url;
    });
}

/** 图片和视频的尺寸、时长、缩略图。别的种类没有这些。任何一步失败都只是没有缩略图，不妨碍上传。 */
export async function inspectMedia(file: File, kind: AttachmentKind): Promise<MediaInfo> {
    try {
        if (kind === 'image') return await inspectImage(file);
        if (kind === 'video') return await inspectVideo(file);
    } catch {
        // 解码失败
    }
    return NONE;
}
