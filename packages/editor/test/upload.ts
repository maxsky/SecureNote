// 上传的测试共用的东西：一个由测试控制的假上传接口，和带文件的粘贴、拖入事件。
import { vi } from 'vitest';

import type { UploadedAttachment } from '../src';

/** 等上传的结果传到编辑器：Promise 的回调都跑完 */
export const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

export const fileOf = (name: string, type = '', content = 'x') => new File([content], name, { type });

function kindOf(file: File): UploadedAttachment['kind'] {
    const type = file.type.split('/')[0];
    return type === 'image' || type === 'video' || type === 'audio' ? type : 'file';
}

export interface FakeUpload {
    file: File;
    /** 上报进度（0–1） */
    progress(ratio: number): void;
    /** 上传成功。附件 id 默认是 att-<第几次调用>，类型按文件的 MIME 类型；可以用 result 覆盖 */
    succeed(result?: Partial<UploadedAttachment>): Promise<void>;
    /** 上传失败 */
    fail(): Promise<void>;
}

/** 假的 uploadAttachment：每次调用记在 calls 里，什么时候成功、失败、上报进度由测试决定 */
export function fakeUploader() {
    const calls: FakeUpload[] = [];
    const uploadAttachment = vi.fn(
        (file: File, onProgress?: (ratio: number) => void) =>
            new Promise<UploadedAttachment>((resolve, reject) => {
                const id = `att-${calls.length + 1}`;
                calls.push({
                    file,
                    progress: (ratio) => onProgress?.(ratio),
                    async succeed(result = {}) {
                        resolve({ id, name: file.name, size: file.size, kind: kindOf(file), ...result });
                        await settle();
                    },
                    async fail() {
                        reject(new Error('上传失败'));
                        await settle();
                    },
                });
            }),
    );
    return { uploadAttachment, calls };
}

/** 带文件的粘贴事件。jsdom 没有 DataTransfer，这里只给出编辑器会读的那几样 */
export function pasteEvent(files: File[], data: Record<string, string> = {}): Event {
    return Object.assign(new Event('paste', { bubbles: true, cancelable: true }), {
        clipboardData: { files, getData: (type: string) => data[type] ?? '' },
    });
}

/** 带文件的拖入事件 */
export function dropEvent(files: File[]): Event {
    return Object.assign(new Event('drop', { bubbles: true, cancelable: true }), {
        clientX: 10,
        clientY: 10,
        dataTransfer: { files, getData: () => '' },
    });
}
