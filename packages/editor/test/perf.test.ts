// @vitest-environment node
// 解析性能（docs/13-editor-spec.md 10.4 节）。
// 官方的任务列表和表格的解析规则是平方级的：1 MiB 的源码要 3 秒以上。本包给这两条规则各加了一层
// 前置判断，结果相同，耗时降到一百毫秒左右。这里钉住两件事：结果确实相同；长文档确实不慢。
import { getSchema } from '@tiptap/core';
import { expect, test } from 'vitest';

import { createBlockParser, createOutlineReader, markdownToDoc } from '../src/convert';
import { headingsOfDoc } from '../src/core/outline';
import { createManager } from '../src/convert/manager';
import { schemaExtensions } from '../src/schema/extensions';
import { generateMarkdown } from './fixtures/generate-markdown';

const timed = <T>(run: () => T): [T, number] => {
    const started = performance.now();
    const result = run();
    return [result, performance.now() - started];
};

test('加了前置判断的规则与官方原样的规则解析结果完全相同', () => {
    // 用 200 KiB：官方规则在 1 MiB 上要跑好几秒
    const md = generateMarkdown(200 * 1024);
    const official = schemaExtensions({}, { officialTokenizers: true });
    expect(Object.keys(getSchema(official).nodes)).toEqual(Object.keys(getSchema(schemaExtensions()).nodes));
    const [slow, slowMs] = timed(() => createManager(official).parse(md));
    const [fast, fastMs] = timed(() => createManager(schemaExtensions()).parse(md));
    console.log(`200 KiB：官方规则 ${slowMs.toFixed(0)} ms，加前置判断后 ${fastMs.toFixed(0)} ms`);
    expect(JSON.stringify(fast)).toBe(JSON.stringify(slow));
});

test('1 MiB 的源码：整篇解析、按块解析、改一个字之后的增量解析', () => {
    const md = generateMarkdown(1024 * 1024);
    // 先跑一遍小的，把解析器的初始化和 JIT 预热排除在外
    markdownToDoc(generateMarkdown(20 * 1024));

    const [full, fullMs] = timed(() => markdownToDoc(md));
    expect(full.fallback).toBe(false);

    const parse = createBlockParser();
    const [blocks, firstMs] = timed(() => parse(md));
    // 在文档中间某一行的句号后面加一个字：只改动一个块，不改变块的划分
    const middle = md.indexOf('。\n\n', md.length / 2) + 1;
    const edited = `${md.slice(0, middle)}改${md.slice(middle)}`;
    const [again, incrementalMs] = timed(() => parse(edited));
    const reused = again.filter((block, index) => block.nodes === blocks[index]?.nodes).length;

    console.log(
        `1 MiB（${blocks.length} 个顶层块）：整篇解析并校验 ${fullMs.toFixed(0)} ms，` +
            `按块首次 ${firstMs.toFixed(0)} ms，改一个字后 ${incrementalMs.toFixed(0)} ms（复用 ${reused} 块）`,
    );
    expect(again.length).toBe(blocks.length);
    expect(reused).toBe(blocks.length - 1);
    // 阈值留了很大的余量（实测是几十到一两百毫秒）。平方级的规则回来的话会是几秒，一定超
    expect(fullMs).toBeLessThan(1500);
    expect(incrementalMs).toBeLessThan(1000);
});

test('目录：1 MiB 的源码取目录、改一个字后再取；上千个标题的文档 JSON 取目录', () => {
    const md = generateMarkdown(1024 * 1024);
    const parse = createBlockParser();
    const outlineOf = createOutlineReader();
    const blocks = parse(md);
    const [first, firstMs] = timed(() => outlineOf(blocks));
    // 改一处正文：没变的块还是同一个对象，标题的文字直接从缓存里取
    const middle = md.indexOf('。\n\n', md.length / 2) + 1;
    const again = parse(`${md.slice(0, middle)}改${md.slice(middle)}`);
    const [second, secondMs] = timed(() => outlineOf(again));
    expect(second).toEqual(first);

    const doc = {
        type: 'doc',
        content: Array.from({ length: 5000 }, (_, i) =>
            i % 2
                ? { type: 'paragraph', content: [{ type: 'text', text: `第 ${i} 段正文` }] }
                : { type: 'heading', attrs: { level: (i % 4) + 1 }, content: [{ type: 'text', text: `第 ${i} 节` }] },
        ),
    };
    const [headings, docMs] = timed(() => headingsOfDoc(doc));
    expect(headings.entries).toHaveLength(2500);

    console.log(
        `目录：1 MiB（${blocks.length} 块、${first.length} 个标题）首次 ${firstMs.toFixed(1)} ms，` +
            `改一个字后 ${secondMs.toFixed(1)} ms；2500 个标题的文档 JSON ${docMs.toFixed(1)} ms`,
    );
    // 和解析比是零头（解析要几十到一两百毫秒）。阈值留了很大的余量
    expect(firstMs).toBeLessThan(200);
    expect(secondMs).toBeLessThan(100);
    expect(docMs).toBeLessThan(100);
});
