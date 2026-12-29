// @vitest-environment node
// 预览用的「按顶层块解析并缓存」（docs/13-editor-spec.md 10.4 节）。在 Worker 里跑，所以这里用没有 DOM 的环境。
import { describe, expect, test } from 'vitest';

import type { DocNode } from '../src';
import { analyzeBlocks, createBlockParser, docToMarkdown, markdownToDoc } from '../src/convert';
import { generateMarkdown } from './fixtures/generate-markdown';
import { importCases, securityCases } from './fixtures/markdown-cases';
import { samples } from './fixtures/samples';

const flatten = (blocks: { nodes: DocNode[] }[]) => blocks.flatMap((block) => block.nodes);
/** 整篇解析时多出来的空行会变成空段落，按块解析没有它们；比较时两边都去掉空段落 */
const withoutEmptyParagraphs = (nodes: DocNode[] = []) =>
    nodes.filter((node) => !(node.type === 'paragraph' && !node.content?.length));

describe('按块解析与整篇解析的结果一致', () => {
    const sources = [
        ...samples.map((sample) => [sample.id, docToMarkdown(sample.doc)] as const),
        ...importCases.map((c) => [c.id, c.md] as const),
        ...securityCases.map((c) => [`security:${c.id}`, c.md] as const),
    ];
    const parse = createBlockParser();

    test.each(sources)('%s', (_id, md) => {
        expect(withoutEmptyParagraphs(flatten(parse(md)))).toEqual(
            withoutEmptyParagraphs(markdownToDoc(md).doc.content),
        );
    });

    test('120 KiB 的生成文档', () => {
        const md = generateMarkdown(120 * 1024);
        expect(withoutEmptyParagraphs(flatten(parse(md)))).toEqual(
            withoutEmptyParagraphs(markdownToDoc(md).doc.content),
        );
    });
});

describe('行号与缓存', () => {
    test('每一块带着它在源码里的起始行', () => {
        const parse = createBlockParser();
        const md = '# 标题\n\n第一段\n接着写\n\n\n- a\n- b\n\n```js\nlet a\n```\n';
        expect(parse(md).map((block) => [block.line, block.nodes[0]!.type])).toEqual([
            [0, 'heading'],
            [2, 'paragraph'],
            [6, 'bulletList'],
            [9, 'codeBlock'],
        ]);
    });

    test('没变的块复用上一次的结果（同一个对象），只重新解析变化的块', () => {
        const parse = createBlockParser();
        const before = parse('# 标题\n\n第一段\n\n第二段\n');
        const after = parse('# 标题\n\n第一段改了\n\n第二段\n');
        expect(after[0]!.nodes).toBe(before[0]!.nodes);
        expect(after[2]!.nodes).toBe(before[2]!.nodes);
        expect(after[1]!.nodes).not.toBe(before[1]!.nodes);
        expect(after[1]!.key).not.toBe(before[1]!.key);
        expect(after[0]!.key).toBe(before[0]!.key);
    });

    test('在开头插入一段：后面的块行号平移，内容仍然命中缓存', () => {
        const parse = createBlockParser();
        const before = parse('第一段\n\n第二段\n');
        const after = parse('新的一段\n\n第一段\n\n第二段\n');
        expect(after.map((block) => block.line)).toEqual([0, 2, 4]);
        expect(after[1]!.nodes).toBe(before[0]!.nodes);
        expect(after[2]!.nodes).toBe(before[1]!.nodes);
    });

    test('链接引用定义变了，用到它的块重新解析，其它块不受影响', () => {
        const parse = createBlockParser();
        const before = parse('[文字][r]\n\n普通段落\n\n[r]: https://example.com/a\n');
        const after = parse('[文字][r]\n\n普通段落\n\n[r]: https://example.com/b\n');
        const href = (blocks: typeof before) => blocks[0]!.nodes[0]!.content![0]!.marks![0]!.attrs!.href;
        expect(href(before)).toBe('https://example.com/a');
        expect(href(after)).toBe('https://example.com/b');
        expect(after[1]!.nodes).toBe(before[1]!.nodes);
    });

    test('没闭合的代码块后面有引用定义时，定义不会被吞进别的块', () => {
        const parse = createBlockParser();
        const blocks = parse('[r]: https://example.com\n\n[文字][r]\n\n```js\nlet a = 1');
        expect(blocks.map((block) => block.nodes[0]!.type)).toEqual(['paragraph', 'codeBlock']);
        expect(blocks[1]!.nodes[0]!.content![0]!.text).toBe('let a = 1');
    });

    test('段落里夹着图片：一个块里有多个节点', () => {
        const parse = createBlockParser();
        const blocks = parse('前面 ![图](https://img.example.com/a.png) 后面');
        expect(blocks).toHaveLength(1);
        expect(blocks[0]!.nodes.map((node) => node.type)).toEqual(['paragraph', 'image', 'paragraph']);
    });

    test('空源码没有块', () => {
        expect(createBlockParser()('')).toEqual([]);
        expect(createBlockParser()('\n\n  \n')).toEqual([]);
    });
});

test('摘要和附件引用从按块解析的结果里取', () => {
    const md =
        '# 标题\n\n正文 **粗体**\n\n![图](sn-attachment:img-1)\n\n![视频](sn-attachment:vid-1#video)\n\n`sn-attachment:in-code`\n';
    expect(analyzeBlocks(md, createBlockParser()(md))).toEqual({
        excerpt: '标题 正文 粗体 sn-attachment:in-code',
        attachmentIds: ['img-1', 'vid-1'],
    });
});
