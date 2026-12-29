// 附件的接口（docs/10-api.md 第 2.6 节，docs/11-attachments.md）。
import type {
    Attachment,
    AttachmentInit,
    AttachmentRestore,
    AttachmentUsage,
    UploadSession,
} from '@securenote/api-contract';
import { api, fetchBinary, patientFetch, sendBinary, unwrap } from '../../shell/core/api';

export interface BinaryOptions {
    /** 已经发出去多少字节 */
    onProgress?: (loaded: number) => void;
    signal?: AbortSignal;
}

export interface AttachmentsGateway {
    /** 初始化上传。同一个 id 再调用一次返回当前的进度（续传） */
    init(body: AttachmentInit): Promise<UploadSession>;
    getUpload(id: string): Promise<UploadSession>;
    putBody(id: string, body: Blob, options?: BinaryOptions): Promise<void>;
    putPart(id: string, part: number, body: Blob, options?: BinaryOptions): Promise<void>;
    putThumb(id: string, body: Blob): Promise<void>;
    complete(id: string): Promise<Attachment>;
    cancel(id: string): Promise<void>;
    /** 最大的若干个附件，以及引用它们的笔记 */
    listLargest(limit: number): Promise<AttachmentUsage[]>;
    /** 从备份恢复时：把一个已经被回收、文件还在的附件放回来 */
    restore(id: string, body: AttachmentRestore): Promise<Attachment>;
}

export const fileUrl = (id: string): string => `/api/v1/files/${id}`;
export const thumbUrl = (id: string): string => `/api/v1/files/${id}/thumb`;

/**
 * 把一个附件的文件（或缩略图）整个下载下来。私密附件得到的是密文，由调用方解密；
 * 普通附件在移入私密笔记本、导出时也这样取。服务端明确拒绝时抛出 ApiError（已经不在了是 404）。
 */
export const downloadFile = (
    id: string,
    variant: 'body' | 'thumb' = 'body',
    onProgress?: (loaded: number, total: number | null) => void,
): Promise<Blob> => fetchBinary(variant === 'thumb' ? thumbUrl(id) : fileUrl(id), { onProgress });

export const attachmentsGateway: AttachmentsGateway = {
    init: (body) => unwrap(api.POST('/api/v1/attachments', { body })),
    getUpload: (id) => unwrap(api.GET('/api/v1/attachments/{id}/upload', { params: { path: { id } } })),
    putBody: (id, body, options) => sendBinary('PUT', `/api/v1/attachments/${id}/body`, body, options),
    putPart: (id, part, body, options) => sendBinary('PUT', `/api/v1/attachments/${id}/parts/${part}`, body, options),
    putThumb: (id, body) =>
        sendBinary('PUT', `/api/v1/attachments/${id}/thumb`, body, { contentType: body.type || 'image/jpeg' }),
    // 服务端要在 R2 里合并全部分片：大文件可能超过普通接口的 30 秒
    complete: (id) =>
        unwrap(api.POST('/api/v1/attachments/{id}/complete', { params: { path: { id } }, fetch: patientFetch })),
    cancel: async (id) => {
        await unwrap(api.DELETE('/api/v1/attachments/{id}/upload', { params: { path: { id } } }));
    },
    listLargest: async (limit) =>
        (await unwrap(api.GET('/api/v1/attachments', { params: { query: { limit } } }))).items,
    restore: (id, body) => unwrap(api.POST('/api/v1/attachments/{id}/restore', { params: { path: { id } }, body })),
};
