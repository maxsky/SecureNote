// 解析服务（source/preview.ts）：编辑器销毁时，正在读出来的那份内容要能读完。
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createParseClient } from '../src/source/preview';
import type { PreviewRequest, PreviewResponse } from '../src/source/preview-engine';

/** 假的 Worker：收下请求，什么时候回应由用例决定 */
class FakeWorker {
    static last: FakeWorker;
    readonly received: PreviewRequest[] = [];
    readonly terminate = vi.fn();
    private listener: ((event: { data: PreviewResponse }) => void) | null = null;

    constructor() {
        FakeWorker.last = this;
    }

    addEventListener(type: string, listener: (event: { data: PreviewResponse }) => void): void {
        if (type === 'message') this.listener = listener;
    }

    postMessage(request: PreviewRequest): void {
        this.received.push(request);
    }

    answer(type: PreviewRequest['type']): void {
        const { seq } = this.received.find((request) => request.type === type)!;
        this.listener?.({ data: { seq, type: 'analyze', excerpt: '摘要', attachmentIds: [] } });
    }
}

afterEach(() => {
    vi.unstubAllGlobals();
});

describe('解析服务的销毁', () => {
    it('还在读离开前的内容：读完才结束 Worker', async () => {
        vi.stubGlobal('Worker', FakeWorker);
        const client = createParseClient();
        const reading = client.analyze('没保存的改动');
        void client.preview('没保存的改动', false);
        client.destroy();
        const worker = FakeWorker.last;
        expect(worker.terminate).not.toHaveBeenCalled();
        worker.answer('analyze');
        await expect(reading).resolves.toMatchObject({ excerpt: '摘要' });
        // 预览没用了，不等它
        expect(worker.terminate).toHaveBeenCalledOnce();
    });

    it('没有在读的内容：立刻结束 Worker', () => {
        vi.stubGlobal('Worker', FakeWorker);
        const client = createParseClient();
        void client.preview('正文', false);
        client.destroy();
        expect(FakeWorker.last.terminate).toHaveBeenCalledOnce();
    });
});
