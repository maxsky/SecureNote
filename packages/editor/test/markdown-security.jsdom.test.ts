// @vitest-environment jsdom
// 安全测试必须在有 DOM 的环境里跑，原因见 test/shared/security.ts 的开头。
import StarterKit from '@tiptap/starter-kit';
import { MarkdownManager } from '@tiptap/markdown';
import { Marked } from 'marked';
import { describe, expect, test } from 'vitest';

import { markdownToDoc } from '../src/convert';
import { ImageNode } from '../src/schema/extensions';
import { securityCases } from './fixtures/markdown-cases';
import { typesIn } from './helpers';
import { defineSecurityTests } from './shared/security';

test('这个文件在有 DOM 的环境里跑', () => {
    expect(typeof window.DOMParser).toBe('function');
});

describe('对照：不加固时，同样的环境里原始 HTML 确实会被解析成节点', () => {
    // 这一条证明上面那句话，也证明本文件的环境能测出问题：
    // 如果哪天它失败了，说明官方的默认行为变了，下面的安全测试可能不再有意义，需要重新评估。
    test('官方默认配置下 <img src="https://…"> 变成了图片节点', () => {
        const stock = new MarkdownManager({ extensions: [StarterKit, ImageNode], marked: new Marked() as never });
        const doc = stock.parse('<img src="https://tracker.example.com/p.gif">');
        expect([...typesIn(doc)]).toContain('image');
    });

    test('加固后同样的输入只是文字', () => {
        const { doc } = markdownToDoc('<img src="https://tracker.example.com/p.gif">');
        expect([...typesIn(doc)].sort()).toEqual(['doc', 'paragraph', 'text']);
    });
});

defineSecurityTests();

test('解析结果与没有 DOM 的环境里逐字节相同', async () => {
    // 加固后不再有依赖 DOM 的路径，这也是预览的解析能放进 Worker 的前提。
    // Node 里的结果由 markdown-security.test.ts 写成快照文件，这里对同一份快照断言。
    const result = Object.fromEntries(securityCases.map((c) => [c.id, markdownToDoc(c.md).doc]));
    await expect(JSON.stringify(result, null, 2)).toMatchFileSnapshot('./__snapshots__/security-parse.snap');
});
