// @vitest-environment node
// 目录：从文档 JSON 和 Markdown 源码里取标题（docs/13-editor-spec.md 第 6 节的「目录」）。
// 三种编辑器里的接口（回调的时机、跳转不算改动）在 outline.jsdom.test.ts，滚动在浏览器测试 e2e/outline.spec.ts。
import { describe, expect, test } from 'vitest';

import type { DocNode } from '../src';
import { createBlockParser, createOutlineReader } from '../src/convert';
import {
    headingLevel,
    headingsOfDoc,
    headingText,
    lastAtOrBefore,
    outlineIndexOf,
    sameHeadings,
    toOutline,
} from '../src/core/outline';
import { createPreviewEngine } from '../src/source/preview-engine';

const text = (value: string, ...marks: string[]): DocNode => ({
    type: 'text',
    text: value,
    ...(marks.length ? { marks: marks.map((type) => ({ type })) } : {}),
});
const heading = (level: unknown, ...content: DocNode[]): DocNode => ({ type: 'heading', attrs: { level }, content });
const paragraph = (...content: DocNode[]): DocNode => ({ type: 'paragraph', content });
const doc = (...content: unknown[]): DocNode => ({ type: 'doc', content: content as DocNode[] });

describe('标题的文字', () => {
    test('去掉标记；公式取源码；换行算一个空格；首尾空白去掉、中间的压成一个', () => {
        expect(
            headingText(
                heading(
                    2,
                    text('  第一章 ', 'bold'),
                    text('斜体', 'italic'),
                    { type: 'text', text: '链接', marks: [{ type: 'link', attrs: { href: 'https://a.example' } }] },
                    text(' 代码', 'code'),
                    { type: 'hardBreak' },
                    text('公式 '),
                    { type: 'inlineMath', attrs: { latex: 'E=mc^2' } },
                    text('\t  完  '),
                ),
            ),
        ).toBe('第一章 斜体链接 代码 公式 E=mc^2 完');
    });

    test('空标题、只有空白的标题是空串', () => {
        expect(headingText(heading(1))).toBe('');
        expect(headingText(heading(1, text('   '), { type: 'hardBreak' }))).toBe('');
    });

    test('不认识的行内节点取它里面的文字，没有文字的略去；结构不对的地方按「没有」处理', () => {
        const odd = {
            type: 'heading',
            attrs: { level: 1 },
            content: [
                { type: 'mention', content: [text('张三')] },
                { type: 'emoji' },
                null,
                7,
                { type: 'text', text: 42 },
                { type: 'inlineMath' },
                text('尾'),
            ],
        } as unknown as DocNode;
        expect(headingText(odd)).toBe('张三尾');
    });

    test('故意构造的深层嵌套不会撑爆调用栈', () => {
        let deep: DocNode = text('底');
        for (let i = 0; i < 100_000; i += 1) deep = { type: 'span', content: [deep] };
        expect(headingText(heading(1, text('顶'), deep))).toBe('顶');
    });

    test('级别（只读渲染器画标题也用它）：不合法的按 1 级，小数去掉小数部分，超出的夹到 1–4', () => {
        expect([1, 2, 3, 4, 5, 0, -1, '3', 'x', null, undefined, 2.5, 0.5, Infinity].map(headingLevel)).toEqual([
            1, 2, 3, 4, 4, 1, 1, 3, 1, 1, 1, 2, 1, 4,
        ]);
    });
});

describe('文档 JSON 里的目录', () => {
    test('只收顶层的标题，各级都有；引用、列表、任务、表格里的标题不收', () => {
        const nested = doc(
            heading(1, text('一')),
            paragraph(text('正文')),
            { type: 'blockquote', content: [heading(2, text('引用里的'))] },
            {
                type: 'bulletList',
                content: [{ type: 'listItem', content: [paragraph(text('项')), heading(3, text('列表里的'))] }],
            },
            {
                type: 'table',
                content: [
                    { type: 'tableRow', content: [{ type: 'tableCell', content: [heading(2, text('表格里的'))] }] },
                ],
            },
            heading(2, text('二')),
            heading(3, text('三')),
            heading(4, text('四')),
            heading(1),
        );
        expect(headingsOfDoc(nested)).toEqual({
            entries: [
                { level: 1, text: '一' },
                { level: 2, text: '二' },
                { level: 3, text: '三' },
                { level: 4, text: '四' },
                { level: 1, text: '' },
            ],
            blocks: [0, 5, 6, 7, 8],
        });
    });

    test('没有标题时是空的；根不是 doc、内容不是数组时也是空的', () => {
        const empty = { entries: [], blocks: [] };
        expect(headingsOfDoc(doc(paragraph(text('只有正文'))))).toEqual(empty);
        expect(headingsOfDoc(doc())).toEqual(empty);
        for (const broken of [null, 42, '字', [], { type: 'doc', content: '不是数组' }, heading(1, text('根'))]) {
            expect(headingsOfDoc(broken as unknown as DocNode)).toEqual(empty);
        }
    });

    test('顶层里夹着结构不对的节点：位置照样按顶层节点数', () => {
        const odd = doc(null, 1, '字', heading('9', text('四级')), { type: 'heading' });
        expect(headingsOfDoc(odd)).toEqual({
            entries: [
                { level: 4, text: '四级' },
                { level: 1, text: '' },
            ],
            blocks: [3, 4],
        });
    });

    test('编号按出现顺序；交出去的目录是冻结的', () => {
        const items = toOutline([
            { level: 1, text: '甲' },
            { level: 2, text: '乙' },
        ]);
        expect(items).toEqual([
            { id: 'h0', level: 1, text: '甲' },
            { id: 'h1', level: 2, text: '乙' },
        ]);
        expect(Object.isFrozen(items)).toBe(true);
        expect(Object.isFrozen(items[0])).toBe(true);
        expect(outlineIndexOf(items, 'h1')).toBe(1);
        for (const id of ['h2', 'h01', 'H1', '1', '', 'h-1', null, 1]) expect(outlineIndexOf(items, id)).toBe(-1);
    });

    test('两版是否一样：级别、文字、个数、顺序都要一样', () => {
        const a = [
            { level: 1 as const, text: '甲' },
            { level: 2 as const, text: '乙' },
        ];
        expect(
            sameHeadings(
                a,
                a.map((entry) => ({ ...entry })),
            ),
        ).toBe(true);
        expect(sameHeadings(a, [a[0]!])).toBe(false);
        expect(sameHeadings(a, [a[0]!, { level: 3, text: '乙' }])).toBe(false);
        expect(sameHeadings(a, [a[0]!, { level: 2, text: '丙' }])).toBe(false);
        expect(sameHeadings(a, [a[1]!, a[0]!])).toBe(false);
        expect(sameHeadings([], [])).toBe(true);
    });

    test('「最后一个不超过」的二分查找：没有时是 -1，相等算在内', () => {
        const tops = [0, 10, 10, 30];
        const find = (target: number) => lastAtOrBefore(tops.length, (i) => tops[i]!, target);
        expect([-5, 0, 5, 10, 29, 30, 99].map(find)).toEqual([-1, 0, 0, 2, 2, 3, 3]);
        expect(lastAtOrBefore(0, () => 0, 100)).toBe(-1);
    });
});

/** Markdown 源码的目录：按预览会显示出来的标题 */
function outlineOfMarkdown(markdown: string) {
    return createOutlineReader()(createBlockParser()(markdown));
}

describe('Markdown 的目录：以预览会显示出来的标题为准', () => {
    test('ATX 和 Setext 两种写法，带行号', () => {
        const source = [
            '# 一级', // 0
            '',
            '正文',
            '',
            '## 二级 ##', // 4：结尾的 # 不算文字
            '### 三级',
            '#### 四级',
            '',
            'Setext 一级', // 8
            '===',
            '',
            'Setext 二级', // 11
            '---',
        ].join('\n');
        expect(outlineOfMarkdown(source)).toEqual([
            { level: 1, text: '一级', line: 0 },
            { level: 2, text: '二级', line: 4 },
            { level: 3, text: '三级', line: 5 },
            { level: 4, text: '四级', line: 6 },
            { level: 1, text: 'Setext 一级', line: 8 },
            { level: 2, text: 'Setext 二级', line: 11 },
        ]);
    });

    test('列表和引用里的 #、代码块里的 #、不带空格的 #、转义的 #、五级以上的都不算', () => {
        const source = [
            '- # 列表里',
            '1. ## 编号列表里',
            '- [ ] # 任务里',
            '',
            '> # 引用里',
            '',
            '```',
            '# 代码块里',
            '```',
            '',
            '    # 缩进代码块里',
            '',
            '#没有空格',
            '',
            '\\# 转义的',
            '',
            '##### 五级',
            '',
            '| # 表格里 |',
            '|---|',
            '| # x |',
            '',
            '<h1>原始 HTML</h1>',
            '',
            '# 唯一的标题',
        ].join('\n');
        expect(outlineOfMarkdown(source)).toEqual([{ level: 1, text: '唯一的标题', line: 24 }]);
    });

    test('空标题是空串；标记、链接、公式按文字', () => {
        const source = ['#', '', '## **粗体** *斜体* `代码` [链接](https://a.example) $x^2$ ~~删~~'].join('\n');
        expect(outlineOfMarkdown(source)).toEqual([
            { level: 1, text: '', line: 0 },
            { level: 2, text: '粗体 斜体 代码 链接 x^2 删', line: 2 },
        ]);
    });

    test('\\r\\n 换行的源码，行号和 CodeMirror 数的一样', () => {
        expect(outlineOfMarkdown('# 甲\r\n\r\n正文\r\n\r\n## 乙\r\n')).toEqual([
            { level: 1, text: '甲', line: 0 },
            { level: 2, text: '乙', line: 4 },
        ]);
    });

    test('预览和只要目录的请求出自同一份解析，结果一样；只要目录的请求不打乱预览的增量传输', () => {
        const handle = createPreviewEngine();
        const markdown = '# 甲\n\n正文\n\n- # 不算\n\n## 乙';
        const preview = handle({ seq: 1, type: 'preview', markdown, fresh: true });
        const outline = handle({ seq: 2, type: 'outline', markdown });
        if (preview.type !== 'preview' || outline.type !== 'outline') throw new Error('响应的类型不对');
        expect(preview.outline).toEqual([
            { level: 1, text: '甲', line: 0 },
            { level: 2, text: '乙', line: 6 },
        ]);
        expect(outline.outline).toEqual(preview.outline);
        // 中间夹了一次只要目录的请求，下一次预览仍然认为对方手里已经有这些块
        const again = handle({ seq: 3, type: 'preview', markdown });
        if (again.type !== 'preview') throw new Error('响应的类型不对');
        expect(again.blocks.every((block) => block.nodes === undefined)).toBe(true);
    });
});
