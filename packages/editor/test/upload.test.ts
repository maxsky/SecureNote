// @vitest-environment node
// 上传里不依赖编辑器库的部分：能不能上传、占位的位置怎么跟着文档变、文件名怎么变成说明文字。
import { describe, expect, test, vi } from 'vitest';

import type { NoticeCode, UploadedAttachment } from '../src';
import { canUpload, fileStem, mapPendingUploads, requestUploader } from '../src/core/upload';

describe('能不能上传', () => {
    const upload = async (): Promise<UploadedAttachment> => ({ id: 'a', name: 'a', size: 1, kind: 'file' });
    const context = (enabled: boolean, uploader?: () => typeof upload | undefined) => ({
        notify: vi.fn<(code: NoticeCode) => void>(),
        attachmentsEnabled: () => enabled,
        ...(uploader ? { uploader } : {}),
    });

    test('实例没有启用附件：请宿主提示 attachments-disabled，不管宿主有没有上传接口', () => {
        const disabled = context(false, () => upload);
        expect(canUpload(disabled)).toBe(false);
        expect(requestUploader(disabled)).toBeNull();
        expect(disabled.notify.mock.calls).toEqual([['attachments-disabled']]);
    });

    test('启用了附件但宿主没有提供上传接口：请宿主提示 upload-unavailable', () => {
        for (const missing of [context(true), context(true, () => undefined)]) {
            expect(canUpload(missing)).toBe(false);
            expect(requestUploader(missing)).toBeNull();
            expect(missing.notify.mock.calls).toEqual([['upload-unavailable']]);
        }
    });

    test('两个条件都满足：拿到宿主的上传接口，不提示', () => {
        const ready = context(true, () => upload);
        expect(canUpload(ready)).toBe(true);
        expect(requestUploader(ready)).toBe(upload);
        expect(ready.notify).not.toHaveBeenCalled();
    });
});

describe('文件名去掉扩展名', () => {
    test.each([
        ['照片.png', '照片'],
        ['archive.tar.gz', 'archive.tar'],
        ['没有扩展名', '没有扩展名'],
        ['.gitignore', '.gitignore'],
        ['结尾是点.', '结尾是点'],
        ['', ''],
    ])('%j → %j', (name, stem) => {
        expect(fileStem(name)).toBe(stem);
    });
});

describe('占位的位置跟着文档变', () => {
    const at = (...entries: [id: number, pos: number][]) => entries.map(([id, pos]) => ({ id, pos }));
    /** 在 from 处插入 length 个字符：前面的位置不动，后面的往后挪 */
    const inserted = (from: number, length: number) => (pos: number) => (pos > from ? pos + length : pos);

    test('没有上传有结果时，每个占位各自换算；位置没变的还是原来的对象', () => {
        const pending = at([1, 5], [2, 9]);
        const next = mapPendingUploads(pending, inserted(7, 3));
        expect(next).toEqual(at([1, 5], [2, 12]));
        expect(next[0]).toBe(pending[0]);
    });

    test('占位所在的内容被删掉（换算不出位置）：这个占位消失', () => {
        expect(mapPendingUploads(at([1, 5], [2, 9]), (pos) => (pos === 5 ? null : pos))).toEqual(at([2, 9]));
    });

    test('上传失败（没有插入内容）：只去掉它自己的占位', () => {
        expect(mapPendingUploads(at([1, 5], [2, 5], [3, 9]), (pos) => pos, { id: 2 })).toEqual(at([1, 5], [3, 9]));
    });

    test('同一个位置上的几个占位：内容插进去之后，先选的文件在它前面，后选的在它后面', () => {
        // 第 2 个文件先传完，内容占了 5–8
        const next = mapPendingUploads(at([1, 5], [2, 5], [3, 5], [4, 20]), inserted(5, 3), {
            id: 2,
            range: { from: 5, to: 8 },
        });
        expect(next).toEqual(at([1, 5], [3, 8], [4, 23]));
        // 接着第 3 个传完，占了 8–11；最后第 1 个，占了 5–9：三段内容的先后就是文件的先后
        const then = mapPendingUploads(next, inserted(8, 3), { id: 3, range: { from: 8, to: 11 } });
        expect(then).toEqual(at([1, 5], [4, 26]));
        expect(mapPendingUploads(then, inserted(5, 4), { id: 1, range: { from: 5, to: 9 } })).toEqual(at([4, 30]));
    });

    test('有结果的那个上传已经不在了：其余的照常换算', () => {
        expect(mapPendingUploads(at([1, 5]), inserted(0, 2), { id: 9, range: { from: 0, to: 2 } })).toEqual(at([1, 7]));
    });
});
