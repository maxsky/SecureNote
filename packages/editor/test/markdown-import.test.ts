// @vitest-environment node
// 手写的 Markdown（不是序列化器的输出）解析成文档：导入、类型转换、粘贴、预览都走这条路。
import { describe, expect, test } from 'vitest';

import type { DocNode } from '../src';
import { markdownToDoc } from '../src/convert';
import { importCases } from './fixtures/markdown-cases';
import { nodesIn, textIn, typesIn } from './helpers';

const parse = (id: string): DocNode => {
    const found = importCases.find((c) => c.id === id);
    if (!found) throw new Error(`没有这个样例：${id}`);
    return markdownToDoc(found.md).doc;
};
const blocks = (doc: DocNode) => (doc.content ?? []).map((node) => node.type);

describe('所有导入样例都得到符合 schema 的文档', () => {
    test.each(importCases.map((c) => [c.id, c.md] as const))('%s', (_id, md) => {
        const result = markdownToDoc(md);
        expect(result.fallback, String(result.error)).toBe(false);
    });
});

describe('图片语法是行内的，图片节点是块', () => {
    test('夹在文字中间的图片拆成独立的块', () => {
        expect(blocks(parse('imageInline'))).toEqual(['paragraph', 'image', 'paragraph']);
    });

    test('同一段里的两张图各成一块', () => {
        expect(blocks(parse('imageTwo'))).toEqual(['image', 'image']);
    });

    test('带链接的图片保留图片、丢掉链接', () => {
        const doc = parse('linkedImage');
        expect(blocks(doc)).toEqual(['image']);
        expect(doc.content![0]!.marks).toBeUndefined();
    });
});

describe('媒体的类型', () => {
    test('外部地址按扩展名识别视频和音频', () => {
        expect(parse('videoByExt').content![0]).toMatchObject({
            type: 'video',
            attrs: { src: 'https://cdn.example.com/v/a.MP4?token=abc#t=10', title: '演示' },
        });
        expect(parse('audioByExt').content![0]).toMatchObject({ type: 'audio', attrs: { title: '录音' } });
    });

    test('附件的类型写在地址末尾：#video、#audio，其余是图片', () => {
        expect(parse('attachmentImage').content![0]).toMatchObject({
            type: 'image',
            attrs: { attachmentId: 'att_img_01HZX3', alt: '架构图', src: null },
        });
        expect(parse('attachmentVideo').content![0]).toMatchObject({
            type: 'video',
            attrs: { attachmentId: 'att_vid_01HZX4', title: '演示' },
        });
        expect(parse('attachmentAudio').content![0]).toMatchObject({
            type: 'audio',
            attrs: { attachmentId: 'att_aud_01HZX5', title: '录音' },
        });
    });

    test('链接语法指向附件时是文件节点', () => {
        expect(parse('attachmentFile').content![0]).toMatchObject({
            type: 'file',
            attrs: { attachmentId: 'att_file_01HZX6', name: '报告.pdf' },
        });
        expect(blocks(parse('attachmentFileInline'))).toEqual(['paragraph', 'file', 'paragraph']);
    });

    test('http:// 的图片显示为指向原地址的链接', () => {
        const doc = parse('imageHttp');
        expect([...typesIn(doc)]).not.toContain('image');
        expect(doc.content![0]!.content![0]).toMatchObject({
            text: '图',
            marks: [{ type: 'link', attrs: { href: 'http://img.example.com/a.png' } }],
        });
    });

    test('相对地址、格式不对的附件地址按原文显示', () => {
        expect(textIn(parse('imageRelative'))).toBe('![图](./img/a.png)');
        expect(textIn(parse('attachmentBadId'))).toBe('![x](sn-attachment:../../etc/passwd)');
    });
});

describe('其它语法', () => {
    test('五级、六级标题不在 schema 里，按段落显示', () => {
        expect(blocks(parse('h5h6'))).toEqual(['paragraph', 'paragraph']);
    });

    test('有序列表保留起始编号', () => {
        expect(parse('orderedParen').content![0]).toMatchObject({ type: 'orderedList', attrs: { start: 5 } });
    });

    test('任务项与普通项混排时拆成几个列表', () => {
        expect(blocks(parse('mixedTask'))).toEqual(['taskList', 'bulletList', 'taskList']);
    });

    test('代码块的信息串只取第一个词作为语言', () => {
        expect(parse('tildeFence').content![0]).toMatchObject({ type: 'codeBlock', attrs: { language: 'python' } });
    });

    test('只允许 http、https、mailto 的链接，相对链接和其它协议按原文显示', () => {
        const doc = parse('relativeLink');
        expect([...typesIn(doc)]).not.toContain('mark:link');
        expect(textIn(doc)).toContain('[另一篇](./other.md)');
    });

    test('放行的行内标签里的 Markdown 照常解析', () => {
        const marks = nodesIn(parse('allowedNested'))
            .filter((node) => node.type === 'text' && node.marks)
            .map((node) => [node.text, node.marks!.map((mark) => mark.type).sort()]);
        expect(marks).toContainEqual(['粗', ['bold', 'underline']]);
        expect(marks).toContainEqual(['斜', ['highlight', 'italic']]);
        expect(marks).toContainEqual(['链', ['link', 'superscript']]);
    });

    test('大写的放行标签生效；没闭合的、带属性的按文字显示', () => {
        const doc = parse('allowedUpper');
        expect(nodesIn(doc).find((node) => node.text === '大写')?.marks).toEqual([{ type: 'underline' }]);
        expect(textIn(doc)).toContain('<mark>没闭合');
        expect(textIn(doc)).toContain('<sup class="x">');
    });

    test('==高亮== 不是本包的写法，按原文显示', () => {
        expect([...typesIn(parse('eqHighlight'))]).not.toContain('mark:highlight');
    });

    test('code 与其它标记互斥：整理后才符合 schema', () => {
        const result = markdownToDoc('**`x`** <mark>`y`</mark>');
        expect(result.fallback).toBe(false);
        const marks = nodesIn(result.doc)
            .filter((node) => node.marks?.some((mark) => mark.type === 'code'))
            .map((node) => node.marks!.map((mark) => mark.type));
        expect(marks).toEqual([['code'], ['code']]);
    });

    test('空文档和只有空白的文档是一个空段落', () => {
        expect(parse('emptyDoc')).toEqual({ type: 'doc', content: [{ type: 'paragraph' }] });
        expect(parse('onlySpaces')).toEqual({ type: 'doc', content: [{ type: 'paragraph' }] });
    });

    test('Windows 的行尾不影响结果', () => {
        expect(markdownToDoc('# 标题\r\n\r\n- a\r\n- b\r\n').doc).toEqual(markdownToDoc('# 标题\n\n- a\n- b\n').doc);
    });
});
