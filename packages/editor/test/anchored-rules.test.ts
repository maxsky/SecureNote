// @vitest-environment node
// marked 的几条块级规则换成了只试开头的写法（src/convert/manager.ts 的 anchorBlockRules）：
// 切出来的块必须和原版完全一样；原版的规则也必须仍然以 ^ 开头，否则换过之后匹配范围就变了。
import { expect, test } from 'vitest';

import { ANCHORED_BLOCK_RULES, createSafeMarked } from '../src/convert/manager';
import { generateMarkdown } from './fixtures/generate-markdown';
import { importCases, securityCases } from './fixtures/markdown-cases';

/** 每条规则的开头、中间打断段落、边界不成立的样子 */
const EDGES = [
    '> 引用\n续行\n\n> 另一段\n> - 列表\n>\n> ```\n> 代码\n> ```',
    '段落\n> 引用打断\n\n***\n段落\n---\n\n- - -\n文字 ---\n___',
    '标题\n===\n\n两行\n标题\n---\n\n    缩进\n---',
    '<div>\n块\n</div>\n\n文字 <div>\n\n<!-- 注释\n\n跨空行 -->\n\n<script>\n\n</script>\n尾',
    '| a | b |\n|---|:-:|\n| 1 | 2 |\n\na | b\n--|--\n1 | 2\n> 引用\n\n| 不是表格 |\n文字',
    '- 项\n\n  > 引用\n\n  | a | b |\n  |---|---|\n  | 1 | 2 |\n\n  ***\n1. 一\n   标题\n   ---',
    '[a]: https://example.com\n标题\n===\n\n[b]:\n> 引用',
];

const original = () => createSafeMarked({ anchored: false });

test.each([...importCases, ...securityCases].map((item) => [item.id, item.md] as const))('用例 %s', (_id, md) => {
    expect(createSafeMarked().lexer(md)).toEqual(original().lexer(md));
});

test('边界写法和长文档切块相同，连续解析互不影响', () => {
    const marked = createSafeMarked();
    for (const md of [...EDGES, EDGES.join('\n\n'), generateMarkdown(100 * 1024), ...EDGES]) {
        expect(marked.lexer(md)).toEqual(original().lexer(md));
    }
});

test('原版的规则都从 ^ 开始，没有顶层的「或」', () => {
    const marked = original();
    marked.lexer('x');
    for (const name of ANCHORED_BLOCK_RULES) {
        const { source } = marked.defaults.tokenizer!.rules.block[name];
        expect(source.startsWith('^'), name).toBe(true);
        let depth = 0;
        let inClass = false;
        for (let i = 0; i < source.length; i++) {
            const char = source[i];
            if (char === '\\') i++;
            else if (inClass) inClass = char !== ']';
            else if (char === '[') inClass = true;
            else if (char === '(') depth++;
            else if (char === ')') depth--;
            else if (char === '|') expect(depth, name).toBeGreaterThan(0);
        }
    }
});

// 单元测试跑在 V8 上，量不出 Safari 的耗时，所以直接看规则：少了 y 标志，长文档在 Safari 里又会按平方变慢
test('解析时用的确实是只试开头的规则', () => {
    const marked = createSafeMarked();
    marked.lexer('x');
    for (const name of ANCHORED_BLOCK_RULES) {
        expect(marked.defaults.tokenizer!.rules.block[name].sticky, name).toBe(true);
    }
});
