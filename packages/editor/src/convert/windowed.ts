// 分窗切块：把 Markdown 切成顶层块，每次只让 marked 看开头的一小段。
//
// 桌面版在系统的 JavaScriptCore 里解析，程序内用它没有 JIT：marked 每切一块都要对着剩下的全文试一遍规则，
// 耗时按全文长度的平方增长。这里从剩下的源码里取一段（在行尾断开）去切，切出来的最后一块可能没写完，
// 留到下一段重新切；只切得出一块时把这一段加长。结果和整篇一次切完的一样（test/reader.test.ts 逐篇比对）。
import type { Marked, Token } from 'marked';

export type SourceBlock = Pick<Token, 'type' | 'raw'>;

/** 实测约 1,000 字符最快：再短，重复切的变多；再长，平方的部分变大 */
export const WINDOW = 1000;

/** 公式块要等到结束的 `$$` 才算数，没等到时会被当成段落。其它的块没写完时都是这一段里的最后一块 */
const MATH_OPEN = /^ {0,3}\$\$/;
const MATH_CLOSE = /\n[ \t]*\$\$[ \t]*(?:\n|$)/g;

function windowEnd(source: string, from: number): number {
    const newline = source.indexOf('\n', from);
    return newline < 0 ? source.length : newline + 1;
}

export function* splitBlocks(marked: Marked, source: string): Generator<SourceBlock> {
    let at = 0;
    let size = WINDOW;
    while (at < source.length) {
        const end = windowEnd(source, at + size);
        const tokens = new marked.Lexer(marked.defaults).blockTokens(source.slice(at, end), []);
        if (end < source.length) {
            const kept = settled(tokens, source, at, end);
            if (typeof kept === 'number') {
                size = kept;
                continue;
            }
            tokens.length = kept.count;
        }
        for (const { type, raw } of tokens) {
            at += raw.length;
            yield { type, raw };
        }
        size = WINDOW;
        if (end === source.length) return;
    }
}

/** 这一段里有几块已经写完；一块都没有时返回下一次要取多长 */
function settled(tokens: Token[], source: string, at: number, end: number): { count: number } | number {
    let last = tokens.length - 1;
    while (last >= 0 && tokens[last]!.type === 'space') last -= 1;
    // 只有空行：和后面的内容无关，但也留着最后一段，免得把连着的空行切成两块
    const count = Math.max(last, 0);
    let start = at;
    for (const token of tokens.slice(0, count)) {
        if (token.type === 'paragraph' && MATH_OPEN.test(token.raw)) {
            MATH_CLOSE.lastIndex = end - 1;
            const close = MATH_CLOSE.exec(source);
            // 后面有结束的 $$：这一段至少要取到那里
            if (close) return MATH_CLOSE.lastIndex - at;
        }
        start += token.raw.length;
    }
    return start > at ? { count } : (end - at) * 2;
}
