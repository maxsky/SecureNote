// 固定样例测试的本体。Node 和 jsdom 两个环境各跑一遍（markdown-fixtures*.test.ts）：
// 转换器在两种环境里的结果必须一样，否则 Worker 里的预览和主线程里的导入会对不上。
import { describe, expect, test } from 'vitest';

import { checkDocument, docToMarkdown, getEditorSchema, markdownToDoc } from '../../src/convert';
import { samples } from '../fixtures/samples';
import { diff } from '../helpers';

/** 转成 Markdown 再转回来与原文档不等价的样例，以及原因。多一个或少一个都要有人看过 */
const NOT_ROUND_TRIPPABLE: Record<string, string> = {
    'text-color': 'Markdown 里没有文字颜色，转回来只剩文字',
    tableEdge: '单元格里的两个段落被压平成一个段落加换行（规范第 5 节）',
    marksNoSpace: '紧贴强调边界的标点被移到标记外（规范 5.0 节）',
    cjkEmphasis: '同上',
    imageAttachment: '图片的显示宽度丢失（规范第 5 节）',
    file: '文件只保留为链接，大小丢失（规范第 5 节）',
    mixed: '其中的文件节点丢失大小',
};

export function defineFixtureTests() {
    describe('固定样例：文档 → Markdown', () => {
        test.each(samples.map((sample) => [sample.id, sample] as const))('%s', (_id, sample) => {
            const checked = checkDocument(sample.doc);
            expect(checked.editable, `样例本身不符合 schema：${JSON.stringify(checked)}`).toBe(true);
            expect(docToMarkdown(sample.doc)).toBe(sample.expected);
        });

        test('每一种节点和标记都有样例，且输出非空', () => {
            // 没有序列化规则的节点不报错、不警告，直接输出空字符串。所以要逐个确认
            const schema = getEditorSchema();
            const seen = new Set<string>();
            const walk = (node: { type?: string; marks?: { type: string }[]; content?: unknown[] }) => {
                if (node.type) seen.add(node.type);
                for (const mark of node.marks ?? []) seen.add(`mark:${mark.type}`);
                (node.content as (typeof node)[] | undefined)?.forEach(walk);
            };
            samples.forEach((sample) => walk(sample.doc));
            const all = [...Object.keys(schema.nodes), ...Object.keys(schema.marks).map((name) => `mark:${name}`)];
            expect(all.filter((name) => !seen.has(name))).toEqual([]);
            for (const sample of samples) {
                expect(docToMarkdown(sample.doc).trim(), sample.id).not.toBe('');
            }
        });
    });

    describe('固定样例：Markdown → 文档（往返）', () => {
        test('除了已知会丢失信息的样例，转回来的文档与原文档完全相同', () => {
            const failed: Record<string, string[]> = {};
            for (const sample of samples) {
                const original = checkDocument(sample.doc);
                if (!original.editable) throw new Error(sample.id);
                const back = markdownToDoc(docToMarkdown(sample.doc));
                expect(back.fallback, `${sample.id}: ${back.error}`).toBe(false);
                const difference = diff(original.doc, back.doc);
                if (difference.length) failed[sample.id] = difference;
            }
            expect(Object.keys(failed).sort()).toEqual(Object.keys(NOT_ROUND_TRIPPABLE).sort());
        });

        test('强调边界的标点移到标记外之后，再解析时强调是成立的', () => {
            const { doc } = markdownToDoc('**注意**：这里要小心；参见《*手册*》第三章');
            const paragraph = doc.content![0]!;
            expect(paragraph.content!.map((node) => [node.text, (node.marks ?? []).map((m) => m.type)])).toEqual([
                ['注意', ['bold']],
                ['：这里要小心；参见《', []],
                ['手册', ['italic']],
                ['》第三章', []],
            ]);
        });
    });
}
