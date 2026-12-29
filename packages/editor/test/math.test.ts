// @vitest-environment node
// 公式的输入规则和 Markdown 规则（docs/13-editor-spec.md 4.5 节）。
// 最重要的是反例：「花了 $5 和 $6」这类金额写法不能变成公式。
import { describe, expect, test } from 'vitest';

import type { DocNode } from '../src';
import { docToMarkdown, markdownToDoc } from '../src/convert';
import { findTypedInlineMath, matchInlineMath } from '../src/schema/math';
import { nodesIn } from './helpers';

const maths = (md: string) =>
    nodesIn(markdownToDoc(md).doc)
        .filter((node) => node.type === 'inlineMath' || node.type === 'blockMath')
        .map((node) => `${node.type}:${node.attrs?.latex}`);

describe('输入规则：敲下结尾的 $ 时要不要变成公式', () => {
    test.each([
        ['质能 $E=mc^2$', 3, 'E=mc^2'],
        ['$x$', 0, 'x'],
        ['先 $a$ 再 $b_1 + c$', 8, 'b_1 + c'],
        ['公式里的 $\\text{价格 \\$5}$', 5, '\\text{价格 \\$5}'],
    ])('%s → 公式', (text, index, latex) => {
        expect(findTypedInlineMath(text)).toMatchObject({ index, latex });
    });

    test.each([
        ['花了 $5 和 $', '金额：第二个 $ 前面是空白'],
        ['花了 $5 和 $6', '没有以 $ 结尾'],
        ['价格是 $5，另一个是 $', '同上，中间隔着中文标点'],
        ['$5 or $', '英文里的金额'],
        ['价格 $5，$', '金额后面跟着标点：后面的数字还没敲出来'],
        ['从 $5-$', '金额区间'],
        ['$1,000、$', '带千分位的金额'],
        ['a $ b$', '开头的 $ 后面是空白'],
        ['$$', '两个 $ 之间没有内容（公式块的写法，由回车触发）'],
        ['转义的 \\$x$', '开头的 $ 被反斜杠转义'],
        ['没有开头 x$', '只有一个 $'],
        ['$', '只有一个 $'],
    ])('%s → 不是公式（%s）', (text) => {
        expect(findTypedInlineMath(text)).toBeNull();
    });

    test('结尾的 $ 后面紧跟数字时不算公式的结束', () => {
        // 「$5 和 $6」里第二个 $ 后面是 6
        expect(matchInlineMath('$5 和 $6')).toBeNull();
        expect(matchInlineMath('$x$ 后面')).toEqual({ raw: '$x$', latex: 'x' });
    });
});

describe('Markdown → 文档', () => {
    test.each([
        ['行内 $E = mc^2$ 结束', ['inlineMath:E = mc^2']],
        [
            '下标星号 $a_1 * b_2 * c_3$ 和 $\\frac{a}{b} \\\\ x \\{y\\}$',
            ['inlineMath:a_1 * b_2 * c_3', 'inlineMath:\\frac{a}{b} \\\\ x \\{y\\}'],
        ],
        ['公式里有美元符号 $\\text{价格 \\$5}$ 完', ['inlineMath:\\text{价格 \\$5}']],
        ['跨行 $a\nb$ 完', ['inlineMath:a\nb']],
        ['**粗体里 $x^2$ 的公式**', ['inlineMath:x^2']],
        ['| 列 |\n|---|\n| $x^2$ |', ['inlineMath:x^2']],
        ['- 项 $x$\n- [ ] 任务 $y$', ['inlineMath:x', 'inlineMath:y']],
        ['$$\n\\int_0^1 x^2 \\, dx\n$$', ['blockMath:\\int_0^1 x^2 \\, dx']],
        ['$$x^2 + y^2$$', ['blockMath:x^2 + y^2']],
        ['上一行\n$$\nx\n$$\n下一行', ['blockMath:x']],
        ['$$\na\n\nb\n$$', ['blockMath:a\n\nb']],
        ['$$\n\\text{含 $x$ 的文字}\n$$', ['blockMath:\\text{含 $x$ 的文字}']],
        ['> $$\n> x\n> $$', ['blockMath:x']],
        ['- 项\n\n  $$\n  x\n  $$', ['blockMath:x']],
        // 写在行内的 $$…$$ 按行内公式处理，不把段落劈开
        ['文字 $$x^2$$ 文字', ['inlineMath:x^2']],
    ])('%j', (md, expected) => {
        expect(maths(md)).toEqual(expected);
    });

    test.each([
        ['花了 $5 和 $6，没有公式'],
        ['花了 \\$5 和 \\$6'],
        ['首尾空格 $ x $'],
        ['代码 `$x$` 不是公式'],
        ['```\n$$\nx\n$$\n```'],
        ['没闭合 $x 完'],
        ['$$\nx'],
        ['空 $$ 完'],
    ])('%j 里没有公式', (md) => {
        expect(maths(md)).toEqual([]);
    });

    test('行内出现的 $$ 不会把段落从中间截断', () => {
        const doc = markdownToDoc('空 $$ 完').doc;
        expect(doc.content).toHaveLength(1);
        expect(doc.content![0]!.content![0]!.text).toBe('空 $$ 完');
    });
});

describe('文档 → Markdown → 文档', () => {
    const inlineDoc = (latex: string): DocNode => ({
        type: 'doc',
        content: [
            {
                type: 'paragraph',
                content: [
                    { type: 'text', text: '前 ' },
                    { type: 'inlineMath', attrs: { latex } },
                    { type: 'text', text: ' 后' },
                ],
            },
        ],
    });
    const blockDoc = (latex: string): DocNode => ({
        type: 'doc',
        content: [
            { type: 'paragraph', content: [{ type: 'text', text: '前' }] },
            { type: 'blockMath', attrs: { latex } },
            { type: 'paragraph', content: [{ type: 'text', text: '后' }] },
        ],
    });
    const lossless = [
        'E = mc^2',
        'a_1 * b_2 * c_3',
        '\\frac{a}{b} \\\\ x',
        '\\text{价格 \\$5}',
        'x < y > z & w',
        'a\nb',
        '\\begin{aligned}\na &= b \\\\\nc &= d\n\\end{aligned}',
        '[a](b) `c` ~d~ **e**',
    ];

    test.each(lossless)('%j 无损', (latex) => {
        expect(maths(docToMarkdown(inlineDoc(latex)))).toEqual([`inlineMath:${latex}`]);
        expect(maths(docToMarkdown(blockDoc(latex)))).toEqual([`blockMath:${latex}`]);
    });

    test('文字里的 $ 被转义，转回来不会变成公式', () => {
        const doc: DocNode = {
            type: 'doc',
            content: [{ type: 'paragraph', content: [{ type: 'text', text: '价格 $5 和 $6，以及 a$b$c' }] }],
        };
        const md = docToMarkdown(doc);
        expect(md).toBe('价格 \\$5 和 \\$6，以及 a\\$b\\$c');
        expect(markdownToDoc(md).doc).toEqual(doc);
    });

    test('有意接受的不等价：首尾空白、行内公式里的空行和裸的 $', () => {
        // 行内公式在 Markdown 里没有办法表达这几种情况，公式块可以
        expect(maths(docToMarkdown(inlineDoc(' x ')))).toEqual(['inlineMath:x']);
        expect(maths(docToMarkdown(inlineDoc('a\n\nb')))).toEqual(['inlineMath:a\nb']);
        expect(maths(docToMarkdown(inlineDoc('\\text{含 $x$ 的文字}')))).toEqual([
            'inlineMath:\\text{含 \\$x\\$ 的文字}',
        ]);
        expect(maths(docToMarkdown(blockDoc('a\n\nb')))).toEqual(['blockMath:a\n\nb']);
        expect(maths(docToMarkdown(blockDoc('\\text{含 $x$ 的文字}')))).toEqual(['blockMath:\\text{含 $x$ 的文字}']);
    });

    test('空的行内公式不输出，不破坏段落', () => {
        expect(docToMarkdown(inlineDoc(''))).toBe('前  后');
    });
});
