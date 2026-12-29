// 正文大小上限（规范第 8 节）。上限按 UTF-8 字节计，与服务端的检查一致。
import { SIZE_LIMITS, SIZE_WARNING_RATIO } from './constants';
import type { SizePart, SizeReport } from './types';

/** 字符串编码成 UTF-8 后的字节数。不分配缓冲区，768 KiB 的源码也只是一次线性扫描 */
export function utf8Length(text: string): number {
    let bytes = 0;
    for (let i = 0; i < text.length; i += 1) {
        const code = text.charCodeAt(i);
        if (code < 0x80) bytes += 1;
        else if (code < 0x800) bytes += 2;
        else if (code >= 0xd800 && code <= 0xdbff && i + 1 < text.length) {
            // 代理对：两个 UTF-16 单元合起来是 4 个字节
            const next = text.charCodeAt(i + 1);
            if (next >= 0xdc00 && next <= 0xdfff) {
                bytes += 4;
                i += 1;
            } else bytes += 3;
        } else bytes += 3;
    }
    return bytes;
}

const part = (bytes: number, limit: number): SizePart => ({ bytes, limit });
const over = (p: SizePart, ratio: number) => p.bytes > p.limit * ratio;

function report(markdown: SizePart, doc?: SizePart): SizeReport {
    const parts = doc ? [doc, markdown] : [markdown];
    return {
        exceeded: parts.some((p) => over(p, 1)),
        // 「达到 80%」：恰好等于也算
        warning: parts.some((p) => p.bytes >= p.limit * SIZE_WARNING_RATIO),
        ...(doc ? { doc } : {}),
        markdown,
    };
}

/** 富文本笔记：文档 JSON（序列化后的文本）和派生的 Markdown 各有上限 */
export function measureRich(docJson: string, markdown: string): SizeReport {
    return report(
        part(utf8Length(markdown), SIZE_LIMITS.richMarkdown),
        part(utf8Length(docJson), SIZE_LIMITS.richJson),
    );
}

/** Markdown 笔记：只有源码一项 */
export function measureMarkdown(source: string): SizeReport {
    return report(part(utf8Length(source), SIZE_LIMITS.markdownSource));
}

/**
 * 把「大小变化」变成「该不该提示」：只在跨过 80% 或 100% 的那一刻提示一次，
 * 回落之后再次跨过会再提示。
 */
export function createSizeWatcher(notify: (code: 'size-warning' | 'size-exceeded') => void) {
    let level: 0 | 1 | 2 = 0;
    return {
        update(size: SizeReport) {
            const next = size.exceeded ? 2 : size.warning ? 1 : 0;
            if (next > level) notify(next === 2 ? 'size-exceeded' : 'size-warning');
            level = next;
        },
        reset() {
            level = 0;
        },
    };
}
