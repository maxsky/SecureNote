// @vitest-environment node
// 由纯文字和附件拼出正文（App 接收分享，M12 阶段 6）：分段、硬换行、链接、附件节点；Markdown 笔记的源码把文字原样保留。
// 最后一组核对和 App 的 Dart 版共用的测试向量（packages/shared/vectors/compose-markdown.json）。
import { readFileSync, writeFileSync } from 'node:fs';

import { describe, expect, test } from 'vitest';

import {
    attachmentIdsFromMarkdown,
    checkDocument,
    composeNote,
    markdownToDoc,
    markdownToExcerpt,
} from '../src/convert';
import type { DocNode, UploadedAttachment } from '../src';

const ID_A = '0190f5b2-7a3c-7def-8123-456789abcdef';
const ID_B = '0190f5b2-7a3c-7def-8123-456789abcde0';
const ID_C = '0190f5b2-7a3c-7def-8123-456789abcde1';

/** 文档里的纯文字，块与块之间用 | 隔开，硬换行写成 ⏎ */
function textOf(doc: DocNode): string {
    return (doc.content ?? [])
        .map((block) =>
            (block.content ?? []).map((node) => (node.type === 'hardBreak' ? '⏎' : (node.text ?? ''))).join(''),
        )
        .join('|');
}

describe('composeNote', () => {
    test('空行分段，段内的换行是硬换行，首尾的空白和多余的空行去掉', () => {
        const note = composeNote({ format: 'rich', text: '\n\n第一行\n第二行\n\n\n  \n第二段\n\n' });
        expect(textOf(note.doc!)).toBe('第一行⏎第二行|第二段');
        expect(note.excerpt).toBe('第一行 第二行 第二段');
        expect(checkDocument(note.doc).editable).toBe(true);
    });

    test('网址、邮箱变成链接；不认识的协议不变', () => {
        const note = composeNote({
            format: 'rich',
            text: '看这篇 https://example.com/a_b?x=1。也可以写信给 me@example.com，javascript:alert(1) 不算',
        });
        const nodes = note.doc!.content![0]!.content!;
        const links = nodes.filter((node) => node.marks?.some((mark) => mark.type === 'link'));
        expect(links.map((node) => [node.text, node.marks![0]!.attrs!.href])).toEqual([
            ['https://example.com/a_b?x=1', 'https://example.com/a_b?x=1'],
            ['me@example.com', 'mailto:me@example.com'],
        ]);
        expect(nodes.map((node) => node.text).join('')).toBe(
            '看这篇 https://example.com/a_b?x=1。也可以写信给 me@example.com，javascript:alert(1) 不算',
        );
    });

    test('附件按顺序排在文字后面，节点和编辑器里插入的一样', () => {
        const note = composeNote({
            format: 'rich',
            text: '旅行',
            attachments: [
                { id: ID_A, name: '海边.jpg', size: 2048, kind: 'image' },
                { id: ID_B, name: '录像.mp4', size: 4096, kind: 'video' },
                { id: ID_C, name: '行程.pdf', size: 1024, kind: 'file' },
            ],
        });
        const blocks = note.doc!.content!;
        expect(blocks.map((block) => block.type)).toEqual(['paragraph', 'image', 'video', 'file']);
        expect(blocks[1]!.attrs).toMatchObject({ attachmentId: ID_A, alt: '海边' });
        expect(blocks[2]!.attrs).toMatchObject({ attachmentId: ID_B, title: '录像' });
        expect(blocks[3]!.attrs).toMatchObject({ attachmentId: ID_C, name: '行程.pdf', size: 1024 });
        expect(note.attachmentIds).toEqual([ID_A, ID_B, ID_C]);
        expect(note.markdown).toContain(`![海边](sn-attachment:${ID_A})`);
        expect(note.markdown).toContain(`(sn-attachment:${ID_B}#video)`);
        expect(note.markdown).toContain(`[行程.pdf](sn-attachment:${ID_C})`);
        // 摘要里有文件名，没有图片和视频
        expect(note.excerpt).toBe('旅行 行程.pdf');
        expect(note.size.exceeded).toBe(false);
    });

    test('Markdown 笔记：源码里的文字被转义，解析回来和原文一样', () => {
        const text =
            '# 不是标题\n*不是强调* `不是代码` [不是链接](x) 1. 不是列表\n> 不是引用\n\n- 也不是列表 <b>html</b>';
        const note = composeNote({
            format: 'markdown',
            text,
            attachments: [{ id: ID_A, name: '图 [1].png', size: 10, kind: 'image' }],
        });
        expect(note.doc).toBeUndefined();
        expect(note.schemaVersion).toBe(0);
        expect(note.attachmentIds).toEqual([ID_A]);
        const parsed = markdownToDoc(note.markdown);
        expect(parsed.fallback).toBe(false);
        expect(textOf({ type: 'doc', content: parsed.doc.content!.slice(0, 2) })).toBe(
            '# 不是标题⏎*不是强调* `不是代码` [不是链接](x) 1. 不是列表⏎> 不是引用|- 也不是列表 <b>html</b>',
        );
        expect(parsed.doc.content![2]).toMatchObject({ type: 'image', attrs: { attachmentId: ID_A, alt: '图 [1]' } });
    });

    test('只有附件、什么都没有', () => {
        expect(textOf(composeNote({ format: 'rich', text: '  \n ' }).doc!)).toBe('');
        expect(composeNote({ format: 'rich', text: '' }).doc!.content).toEqual([{ type: 'paragraph' }]);
        const files = composeNote({
            format: 'rich',
            text: '',
            attachments: [{ id: ID_A, name: 'a', size: 1, kind: 'file' }],
        });
        expect(files.doc!.content!.map((block) => block.type)).toEqual(['file']);
    });

    test('控制字符换成空格；附件 id 不合格时抛错', () => {
        const note = composeNote({ format: 'rich', text: 'a\u0000b\tc' });
        expect(textOf(note.doc!)).toBe('a b\tc');
        expect(() =>
            composeNote({ format: 'rich', text: '', attachments: [{ id: '../x', name: 'a', size: 1, kind: 'file' }] }),
        ).toThrow();
    });

    test('太长时报超过上限', () => {
        const note = composeNote({ format: 'markdown', text: 'x'.repeat(800 * 1024) });
        expect(note.size.exceeded).toBe(true);
    });
});

interface ComposeVector {
    name: string;
    text: string;
    attachments?: UploadedAttachment[];
    /** 识别链接和 linkifyjs 不一样的：期望值是 Dart 版的输出，这里不生成，只核对解析回来是对的 */
    dartOnly?: boolean;
    markdown: string;
    excerpt: string;
    attachmentIds: string[];
    links: [string, string][];
}

const VECTORS = new URL('../../shared/vectors/compose-markdown.json', import.meta.url);

/** 文档里的链接：[文字, 地址]，相邻的同一个链接合起来 */
function linksOf(doc: DocNode): [string, string][] {
    const links: [string, string][] = [];
    let previous: DocNode | undefined;
    const walk = (node: DocNode) => {
        const href = node.marks?.find((mark) => mark.type === 'link')?.attrs?.href as string | undefined;
        if (node.type === 'text' && href) {
            const last = links.at(-1);
            if (
                last &&
                previous?.type === 'text' &&
                last[1] === href &&
                previous.marks?.some((m) => m.type === 'link')
            ) {
                last[0] += node.text ?? '';
            } else {
                links.push([node.text ?? '', href]);
            }
        }
        previous = node;
        node.content?.forEach(walk);
    };
    walk(doc);
    return links;
}

/**
 * 改了 composeNote（或者转义规则、附件的写法、摘要）之后重新生成：
 * SN_UPDATE_VECTORS=1 yarn workspace @securenote/editor vitest run test/compose.test.ts
 * 再跑 App 的测试（test/markdown_compose_test.dart），按差别改 Dart 版
 */
describe('和 App 的 Dart 版共用的测试向量', () => {
    const file = JSON.parse(readFileSync(VECTORS, 'utf8')) as { cases: ComposeVector[] };
    if (process.env.SN_UPDATE_VECTORS) {
        for (const item of file.cases) {
            if (item.dartOnly) continue;
            const note = composeNote({ format: 'markdown', text: item.text, attachments: item.attachments });
            const rich = composeNote({ format: 'rich', text: item.text, attachments: item.attachments });
            Object.assign(item, {
                markdown: note.markdown,
                excerpt: note.excerpt,
                attachmentIds: note.attachmentIds,
                links: linksOf(rich.doc!),
            });
        }
        writeFileSync(VECTORS, `${JSON.stringify(file, null, 4)}\n`);
    }

    test.each(file.cases.filter((item) => !item.dartOnly).map((item) => [item.name, item] as const))(
        '%s：composeNote 的结果和测试向量一样',
        (_name, item) => {
            const note = composeNote({ format: 'markdown', text: item.text, attachments: item.attachments });
            expect(note.markdown).toBe(item.markdown);
            expect(note.excerpt).toBe(item.excerpt);
            expect(note.attachmentIds).toEqual(item.attachmentIds);
            const rich = composeNote({ format: 'rich', text: item.text, attachments: item.attachments });
            expect(linksOf(rich.doc!)).toEqual(item.links);
        },
    );

    // Markdown 笔记以源码为准：Web 和 App 打开、再保存时由源码重新解析。块的种类、链接、摘要、附件都要和拼的时候一样
    test.each(file.cases.map((item) => [item.name, item] as const))('%s：解析回来和拼的时候一样', (_name, item) => {
        const parsed = markdownToDoc(item.markdown);
        expect(parsed.fallback).toBe(false);
        const rich = composeNote({ format: 'rich', text: item.text, attachments: item.attachments });
        expect(parsed.doc.content!.map((block) => block.type)).toEqual(rich.doc!.content!.map((block) => block.type));
        expect(linksOf(parsed.doc)).toEqual(item.links);
        expect(markdownToExcerpt(item.markdown)).toBe(item.excerpt);
        expect(attachmentIdsFromMarkdown(item.markdown)).toEqual(item.attachmentIds);
    });
});
