// @vitest-environment node
// 桌面版阅读视图的解析（src/reader）：分窗切块要和整篇一次切完的一样，节点要整理成原生视图能直接画的样子。
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, test } from 'vitest';

import { createBlockParser, docToMarkdown } from '../src/convert';
import { getShared } from '../src/convert/manager';
import { splitBlocks } from '../src/convert/windowed';
import { readMarkdown, readRich, type Reader } from '../src/reader';
import { highlightRuns } from '../src/reader/highlight';
import { prepareNode } from '../src/reader/prepare';
import { generateMarkdown } from './fixtures/generate-markdown';
import { importCases, securityCases } from './fixtures/markdown-cases';
import { samples } from './fixtures/samples';

const DOCS = join(import.meta.dirname, '../../../docs');
const cases = [
    ...samples.map((sample) => docToMarkdown(sample.doc)),
    ...[...importCases, ...securityCases].map((c) => c.md),
];

/** 固定种子的打乱：让每一种块都碰上窗口的边界 */
function shuffled(items: string[], seed: number): string[] {
    const out = [...items];
    let s = seed;
    for (let i = out.length - 1; i > 0; i -= 1) {
        s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
        const j = s % (i + 1);
        [out[i], out[j]] = [out[j]!, out[i]!];
    }
    return out;
}

const long = (line: (i: number) => string, count: number) =>
    Array.from({ length: count }, (_, i) => line(i)).join('\n');

const sources: [string, string][] = [
    ...readdirSync(DOCS)
        .filter((name) => name.endsWith('.md'))
        .map((name): [string, string] => [name, readFileSync(join(DOCS, name), 'utf8')]),
    ['生成的 120 KiB', generateMarkdown(120 * 1024)],
    ...Array.from({ length: 12 }, (_, i): [string, string] => [`样例打乱 ${i}`, shuffled(cases, i + 1).join('\n\n')]),
    ['很长的代码块', `前\n\n\`\`\`ts\n${long((i) => (i % 9 ? `const a${i} = 1;` : ''), 900)}\n\`\`\`\n\n后`],
    ['没闭合的代码块', `前\n\n\`\`\`ts\n${long((i) => (i % 9 ? `const a${i} = 1;` : ''), 900)}`],
    ['中间有空行的公式', `前\n\n$$\n${long((i) => (i % 5 ? `x_{${i}} \\\\` : ''), 600)}\n$$\n\n后\n\n$$\ny\n$$`],
    ['没闭合的公式', `前\n\n$$\n${long((i) => (i % 5 ? `x_{${i}} \\\\` : ''), 600)}`],
    ['很长的列表', long((i) => `${'    '.repeat(i % 3)}- 第 ${i} 项${i % 7 ? '' : '\n'}`, 400)],
    ['很长的表格', `| a | b |\n|---|---|\n${long((i) => `| ${i} | **x** |`, 300)}\n\n后`],
    ['HTML 注释', `<!-- ${long((i) => (i % 4 ? `行 ${i}` : ''), 500)} -->\n\n后`],
    ['很多空行', `前${'\n'.repeat(5000)}后`],
    ['一行很长', `${'很长的一行，'.repeat(3000)}\n\n后`],
];

const readAll = (reader: Reader, size = 1000) => {
    const out = [];
    for (let batch = reader(size); batch; batch = reader(size)) out.push(...batch);
    return out;
};

describe('分窗切块和整篇一次切完的一样', () => {
    const marked = getShared().manager.instance;

    test.each(sources)('%s', (_name, source) => {
        const text = source.replace(/\r\n?/g, '\n');
        const whole = (marked.lexer(text) as { type: string; raw: string }[]).map(({ type, raw }) => [type, raw]);
        const split = [...splitBlocks(marked as never, text)].map(({ type, raw }) => [type, raw]);
        expect(split).toEqual(whole);
    });

    test.each(sources)('%s：解析出的节点和网页预览的一样', (_name, source) => {
        const want = createBlockParser()(source).flatMap((block) => block.nodes.map((node) => prepareNode(node)));
        expect(readAll(readMarkdown(source))).toEqual(want);
    });
});

test('分批：每批至少要的那么多，完了是 null', () => {
    const reader = readMarkdown('一\n\n二\n\n三');
    expect(reader(1)).toHaveLength(1);
    expect(reader(1000)).toHaveLength(2);
    expect(reader(1000)).toBeNull();
    expect(readMarkdown('')(1000)).toBeNull();
});

describe('整理成原生视图能画的节点', () => {
    const inline = (md: string) => (readAll(readMarkdown(md))[0] as { content: unknown[] }).content;

    test('行内样式拼成一串，链接只认放行的协议', () => {
        expect(inline('***a*** `b` [c](https://example.com) [d](javascript:alert(1))')).toEqual([
            { type: 'text', text: 'a', style: expect.stringMatching(/^(bi|ib)$/) },
            { type: 'text', text: ' ' },
            { type: 'text', text: 'b', style: 'c' },
            { type: 'text', text: ' ' },
            { type: 'text', text: 'c', href: 'https://example.com' },
            { type: 'text', text: ' [d](javascript:alert(1))' },
        ]);
    });

    test('颜色：预设是名字，自定义的带上深色主题的色值，不合法的不要', () => {
        const text = (type: string, color: unknown) => ({
            type: 'text',
            text: 'x',
            marks: [{ type, attrs: { color } }],
        });
        expect(prepareNode(text('textColor', 'red'))).toMatchObject({ color: 'red' });
        expect(prepareNode(text('textColor', '#000080'))).toMatchObject({
            color: ['#000080', expect.stringMatching(/^#[0-9a-f]{6}$/)],
        });
        expect(prepareNode(text('textColor', 'url(x)'))).not.toHaveProperty('color.0');
        expect(prepareNode(text('highlight', null))).toMatchObject({ highlight: 'yellow' });
    });

    test('代码高亮从表情中间切开时拼回去：半个字符过不了 JSON', () => {
        const runs = highlightRuns('ruby', 'x = $😀 + 1')!;
        expect(runs.map((run) => run[1]).join('')).toBe('x = $😀 + 1');
        for (const run of runs) expect(run[1]).not.toMatch(/[\uD800-\uDBFF]$|^[\uDC00-\uDFFF]/);
    });

    test('媒体：附件给 id，https 给域名，http 只当链接，其它的只有地址', () => {
        const media = (attrs: object) => prepareNode({ type: 'image', attrs });
        expect(media({ attachmentId: 'img-1', alt: '图', width: 320 })).toMatchObject({
            id: 'img-1',
            name: '图',
            width: 320,
        });
        expect(media({ src: 'https://img.example.com/a.png' })).toMatchObject({ host: 'img.example.com' });
        expect(media({ src: 'http://example.com/a.png' })).toMatchObject({ link: true });
        const other = media({ src: 'data:image/png;base64,AA' });
        expect(other).not.toHaveProperty('host');
        expect(other).not.toHaveProperty('link');
    });

    test('代码高亮的文字拼起来和原文一样', () => {
        for (const source of sources.slice(0, 20)) {
            for (const node of readAll(readMarkdown(source[1]))) {
                if (node.type !== 'code' || !node.runs) continue;
                expect(node.runs.map((run) => run[1]).join('')).toBe(node.text);
            }
        }
    });

    test('坏的、更新版本的文档：认识的照样给，不抛错', () => {
        expect(
            readAll(readRich('{"type":"doc","content":[{"type":"new"},{"type":"paragraph","content":3},null]}')),
        ).toEqual([
            { type: 'unknown', name: 'new' },
            { type: 'paragraph', content: [] },
            { type: 'unknown', name: '?' },
        ]);
        expect(readAll(readRich('null'))).toEqual([]);
        let deep: object = { type: 'paragraph' };
        for (let i = 0; i < 3000; i += 1) deep = { type: 'blockquote', content: [deep] };
        expect(readAll(readRich(JSON.stringify({ type: 'doc', content: [deep] })))).toHaveLength(1);
    });
});
