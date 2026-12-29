// 附件相关的界面文案：中文和英文各一份，按界面语言挑（docs/14-web-client.md 第 9 节）。
import { pickLocale, type Translation } from '../../../utils/helper/locale';
import { CLIENT_ERROR, isApiError } from '../../shell/core/api';
import { describeCommonError } from '../../shell/core/texts';
import { UploadRejected } from './upload';

const mb = (bytes: number): string => `${Math.floor(bytes / (1024 * 1024))} MB`;

const zh = {
    tooLarge: (name: string, max: number) => `「${name}」超过单个附件的大小上限（${mb(max)}），没有上传。`,
    tooLargeUnknown: (name: string) => `「${name}」超过单个附件的大小上限，没有上传。`,
    videoDisabled: (name: string) => `此实例不允许上传视频，「${name}」没有上传。可在设置 · 附件存储里打开。`,
    empty: (name: string) => `「${name}」是空文件，没有上传。`,
    storageFull: (name: string) => `附件总容量已达上限，「${name}」没有上传。可在设置里清理附件，或调高上限。`,
    disabled: '此实例未启用附件。',
    network: (name: string) => `「${name}」上传中断：连接服务器失败，请重新添加。`,
    failed: (name: string, reason: string) => `「${name}」上传失败：${reason}`,
    uploading: (count: number) => `正在上传 ${count} 个文件`,
    leave: '还有文件在上传，离开页面会中断上传。',
};

const en: Translation<typeof zh> = {
    tooLarge: (name, max) => `"${name}" exceeds the per-attachment limit (${mb(max)}) and wasn't uploaded.`,
    tooLargeUnknown: (name) => `"${name}" exceeds the per-attachment limit and wasn't uploaded.`,
    videoDisabled: (name) =>
        `Video uploads are disabled on this instance, so "${name}" wasn't uploaded. You can allow them in Settings → Attachment storage.`,
    empty: (name) => `"${name}" is empty and wasn't uploaded.`,
    storageFull: (name) =>
        `Attachment storage is full, so "${name}" wasn't uploaded. Free up space in Settings or raise the limit.`,
    disabled: "Attachments aren't enabled on this instance.",
    network: (name) => `Uploading "${name}" was interrupted: couldn't connect to the server. Add it again.`,
    failed: (name, reason) => `"${name}" failed to upload: ${reason}`,
    uploading: (count) => `Uploading ${count} file(s)`,
    leave: 'Files are still uploading. Leaving the page will interrupt them.',
};

export const ATTACHMENT_TEXT = pickLocale({ 'zh-CN': zh, en });

/** 一个文件没传上去：给用户看的原因。 */
export function describeUploadError(error: unknown, name: string): string {
    const text = ATTACHMENT_TEXT;
    if (error instanceof UploadRejected) {
        if (error.reason === 'too_large') return text.tooLarge(name, error.maxBytes ?? 0);
        if (error.reason === 'video_disabled') return text.videoDisabled(name);
        return text.empty(name);
    }
    if (isApiError(error)) {
        if (error.code === 'storage_full') return text.storageFull(name);
        if (error.code === 'too_large') {
            const max = error.details.max_bytes;
            return typeof max === 'number' ? text.tooLarge(name, max) : text.tooLargeUnknown(name);
        }
        if (error.code === 'attachment_type_disabled') return text.videoDisabled(name);
        if (error.code === 'attachments_disabled') return text.disabled;
        if (error.code === CLIENT_ERROR.network) return text.network(name);
    }
    return text.failed(name, describeCommonError(error));
}
