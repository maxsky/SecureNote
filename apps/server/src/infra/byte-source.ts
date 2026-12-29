/** 成块地读一个响应体。运行时自己的流每次只给几 KB，在 JS 里来回太多，要它攒够了再给 */
export class ByteSource {
    private readonly byob: ReadableStreamBYOBReader | null;
    private readonly plain: ReadableStreamDefaultReader<Uint8Array> | null;

    /** @param stallMs 一次读等多久没有结果就算断了 */
    constructor(
        body: ReadableStream,
        private readonly stallMs: number,
    ) {
        let byob: ReadableStreamBYOBReader | null = null;
        try {
            byob = body.getReader({ mode: 'byob' });
        } catch {
            // 不是字节流（测试里用 JS 写的流）：一块一块读
        }
        this.byob = byob;
        this.plain = byob ? null : body.getReader();
    }

    /** 至少 minBytes 个字节，最后一块可以少；没有了是 null */
    async read(minBytes: number): Promise<Uint8Array | null> {
        let timer: ReturnType<typeof setTimeout> | undefined;
        const stalled = new Promise<never>((_, reject) => {
            timer = setTimeout(() => reject(new Error('stalled')), this.stallMs);
        });
        try {
            return await Promise.race([
                this.byob ? this.readBytes(this.byob, minBytes) : this.gather(minBytes),
                stalled,
            ]);
        } finally {
            clearTimeout(timer);
        }
    }

    async cancel(): Promise<void> {
        await (this.byob ?? this.plain)!.cancel().catch(() => {});
    }

    private async readBytes(reader: ReadableStreamBYOBReader, minBytes: number): Promise<Uint8Array | null> {
        const { value } = await reader.readAtLeast(minBytes, new Uint8Array(minBytes));
        return value?.byteLength ? value : null;
    }

    private async gather(minBytes: number): Promise<Uint8Array | null> {
        const chunks: Uint8Array[] = [];
        let size = 0;
        while (size < minBytes) {
            const { done, value } = await this.plain!.read();
            if (done) break;
            chunks.push(value);
            size += value.byteLength;
        }
        if (size === 0) return null;
        const all = new Uint8Array(size);
        let offset = 0;
        for (const chunk of chunks) {
            all.set(chunk, offset);
            offset += chunk.byteLength;
        }
        return all;
    }
}
