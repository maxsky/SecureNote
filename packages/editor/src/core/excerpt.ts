// 文档 → 摘要：列表里显示的一小段纯文本。
import { EXCERPT_MAX_LENGTH } from './constants';
import type { DocNode } from './types';

/** 这些节点没有可读的文字，摘要里跳过 */
const SILENT = new Set(['image', 'video', 'audio', 'horizontalRule']);

/**
 * 按文档顺序取文字，块与块之间用一个空格隔开，连续的空白压成一个，最长 `max` 个字符。
 * 公式取源码，文件取文件名，图表（mermaid 代码块）和图片不出现在摘要里。
 */
export function docToExcerpt(doc: DocNode, max = EXCERPT_MAX_LENGTH): string {
    const parts: string[] = [];
    // 多取一些再裁剪：压缩空白之后才知道真实长度，留出余量避免提前停下
    let budget = max * 4 + 64;

    const push = (text: string) => {
        if (!text) return;
        parts.push(text);
        budget -= text.length;
    };

    const walk = (node: DocNode): void => {
        if (budget <= 0 || !node.type || SILENT.has(node.type)) return;
        if (node.type === 'text') return push(node.text ?? '');
        if (node.type === 'hardBreak') return push(' ');
        if (node.type === 'inlineMath' || node.type === 'blockMath') {
            push(String(node.attrs?.latex ?? ''));
        } else if (node.type === 'file') {
            push(String(node.attrs?.name ?? ''));
        } else if (node.type === 'codeBlock' && node.attrs?.language === 'mermaid') {
            return;
        }
        for (const child of node.content ?? []) {
            walk(child);
            if (budget <= 0) return;
        }
        // 行内节点（标记是文字节点的属性，不会走到这里）之外的都是块，块尾补一个分隔
        if (node.type !== 'inlineMath') push(' ');
    };
    walk(doc);

    const text = parts.join('').replace(/\s+/g, ' ').trim();
    // 按码点裁剪，不把代理对（表情、生僻字）从中间切开
    const points = Array.from(text);
    return points.length > max ? points.slice(0, max).join('') : text;
}
