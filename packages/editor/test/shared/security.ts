// 「原始 HTML 不渲染、危险地址被过滤」的测试本体（docs/13-editor-spec.md 10.4 节）。
//
// 必须在有 DOM 的环境里跑：@tiptap/markdown 在有 DOM 时默认把原始 HTML 交给 schema 解析
//（<img src="https://…"> 会变成图片节点并真的发出请求），在没有 DOM 的 Node 里则按文字保留。
// 只在 Node 里测会误以为默认就是安全的。这里的断言在两种环境里各跑一遍，结果必须相同。
import { describe, expect, test } from 'vitest';

import { isAllowedLinkHref, isLoadableExternalUrl } from '../../src';
import { getEditorSchema, markdownToDoc } from '../../src/convert';
import { securityCases } from '../fixtures/markdown-cases';
import { nodesIn, textIn, typesIn } from '../helpers';

const parse = (id: string) => {
    const found = securityCases.find((c) => c.id === id);
    if (!found) throw new Error(`没有这个样例：${id}`);
    return markdownToDoc(found.md).doc;
};

export function defineSecurityTests() {
    describe('全部安全样例的共同性质', () => {
        test.each(securityCases.map((c) => [c.id, c.md] as const))('%s', (_id, md) => {
            const result = markdownToDoc(md);
            // 不走兜底：解析没有抛错，结果符合 schema
            expect(result.fallback, String(result.error)).toBe(false);

            const schema = getEditorSchema();
            for (const node of nodesIn(result.doc)) {
                expect(Object.keys(schema.nodes)).toContain(node.type);
                for (const mark of node.marks ?? []) {
                    expect(Object.keys(schema.marks)).toContain(mark.type);
                    // 链接地址只可能是 http、https、mailto
                    if (mark.type === 'link') expect(isAllowedLinkHref(mark.attrs?.href)).toBe(true);
                }
                // 媒体节点要么是附件，要么是 https:// 的外部地址
                if (node.type === 'image' || node.type === 'video' || node.type === 'audio') {
                    expect(node.attrs?.attachmentId || isLoadableExternalUrl(node.attrs?.src)).toBeTruthy();
                }
                // 任何属性值里都不该出现脚本地址
                for (const value of Object.values(node.attrs ?? {})) {
                    expect(String(value)).not.toMatch(/^\s*(javascript|vbscript|data):/i);
                }
            }
        });
    });

    describe('原始 HTML 一律当文字', () => {
        test('行内和块级的 <script> 原样显示成文字，不被吞掉', () => {
            expect(textIn(parse('scriptInline'))).toContain('<script>alert(1)</script>');
            expect(textIn(parse('scriptBlock'))).toContain('<script>\nalert(1)\n</script>');
        });

        test('<img> 不会变成图片节点（否则会绕过外部媒体「点击后加载」）', () => {
            for (const id of ['imgOnerror', 'imgOnerrorInline', 'imgHttps', 'tableHtml', 'headingHtml', 'unclosed']) {
                const doc = parse(id);
                expect([...typesIn(doc)].filter((type) => ['image', 'video', 'audio'].includes(type))).toEqual([]);
            }
            expect(textIn(parse('imgHttps'))).toContain('<img src="https://tracker.example.com/p.gif"');
            expect(textIn(parse('imgOnerror'))).toContain('<img src=x onerror=alert(1)>');
        });

        test('<iframe>、<video>、<audio>、<object>、<form>、<style>、<svg> 都是文字', () => {
            for (const id of [
                'iframe',
                'iframeInline',
                'videoTag',
                'objectEmbed',
                'formInput',
                'styleTag',
                'svgOnload',
            ]) {
                const types = [...typesIn(parse(id))].filter((type) => !type.startsWith('mark:'));
                expect(types.sort(), id).toEqual(['doc', 'paragraph', 'text']);
            }
            expect(textIn(parse('iframe'))).toContain('<iframe src="https://example.com"></iframe>');
        });

        test('<a href="javascript:…"> 不建立链接', () => {
            for (const id of ['aJavascript', 'aJavascriptInline']) {
                expect([...typesIn(parse(id))]).not.toContain('mark:link');
                expect(textIn(parse(id))).toContain('<a href="javascript:alert(1)">');
            }
        });

        test('不能用 HTML 伪造公式节点', () => {
            const types = typesIn(parse('mathAttr'));
            expect(types.has('inlineMath')).toBe(false);
            expect(types.has('blockMath')).toBe(false);
        });

        test('注释、CDATA、处理指令、DOCTYPE 按文字保留', () => {
            expect(textIn(parse('comment'))).toContain('<!-- 行内注释 -->');
            expect(textIn(parse('cdata'))).toContain('<!DOCTYPE html>');
        });

        test('代码里的标签原样显示', () => {
            const doc = parse('codeScript');
            expect(textIn(doc)).toContain('<script>alert(1)</script>');
            expect(textIn(doc)).toContain('<img src=x onerror=alert(1)>');
            expect(typesIn(doc).has('codeBlock')).toBe(true);
        });
    });

    describe('只精确放行五个行内标签', () => {
        test('<u> <mark> <sup> <sub> <br> 生效', () => {
            const types = typesIn(parse('allowedTags'));
            for (const expected of [
                'mark:underline',
                'mark:highlight',
                'mark:superscript',
                'mark:subscript',
                'hardBreak',
            ]) {
                expect(types.has(expected), expected).toBe(true);
            }
            expect(textIn(parse('allowedTags'))).not.toContain('<');
        });

        test('带属性的写法不放行，按文字显示', () => {
            const doc = parse('allowedTagsEvil');
            const types = typesIn(doc);
            for (const mark of ['mark:underline', 'mark:highlight', 'mark:superscript', 'hardBreak']) {
                expect(types.has(mark), mark).toBe(false);
            }
            expect(textIn(doc)).toContain('<u onmouseover="alert(1)">');
            expect(textIn(doc)).toContain('<br onclick=alert(1)>');
        });
    });

    describe('链接和图片的地址在解析阶段过滤', () => {
        test('javascript:、data:、vbscript: 的链接按原文显示，不建立链接', () => {
            for (const id of [
                'linkJavascript',
                'linkJavascriptObf',
                'linkData',
                'linkDataB64',
                'autolinkJavascript',
                'refJavascript',
            ]) {
                expect([...typesIn(parse(id))], id).not.toContain('mark:link');
            }
            expect(textIn(parse('linkJavascript'))).toBe('[x](javascript:alert(1))');
        });

        test('javascript:、data: 的图片按原文显示', () => {
            for (const id of ['imageJavascript', 'imageData']) {
                expect([...typesIn(parse(id))], id).not.toContain('image');
            }
            expect(textIn(parse('imageJavascript'))).toBe('![x](javascript:alert(1))');
        });

        test('title 和 alt 里塞的引号、标签只是属性值里的文字', () => {
            const doc = parse('linkTitleBreakout');
            const image = nodesIn(doc).find((node) => node.type === 'image');
            expect(image?.attrs?.src).toBe('https://img.example.com/a.png');
            expect(image?.attrs?.alt).toBe('"><img src=x onerror=alert(1)>');
            // schema 的图片和链接没有 title 属性，标题直接丢弃
            expect(Object.keys(image?.attrs ?? {}).sort()).toEqual(['alt', 'attachmentId', 'src', 'width']);
        });

        test('只保留 https、http、mailto 和 sn-attachment 四种地址', () => {
            const md = [
                '[a](https://example.com) [b](http://example.com) [c](mailto:a@example.com)',
                '[d](ftp://example.com) [e](tel:10086) [f](./x.md) [g](#top) [h](//example.com)',
                '![i](https://img.example.com/a.png)',
                '![j](http://img.example.com/a.png)',
                '![k](sn-attachment:0195f3a2-7b1c-7e2d-9c4f-1a2b3c4d5e6f)',
                '![l](ftp://img.example.com/a.png)',
                '![m](//img.example.com/a.png)',
                '![n](blob:https://example.com/x)',
            ].join('\n\n');
            const doc = markdownToDoc(md).doc;
            const hrefs = nodesIn(doc).flatMap((node) =>
                (node.marks ?? []).filter((mark) => mark.type === 'link').map((mark) => mark.attrs?.href),
            );
            expect(hrefs).toEqual([
                'https://example.com',
                'http://example.com',
                'mailto:a@example.com',
                // http:// 的图片：显示为指向原地址的链接，不是图片节点
                'http://img.example.com/a.png',
            ]);
            const images = nodesIn(doc).filter((node) => node.type === 'image');
            expect(images.map((node) => node.attrs?.src ?? `att:${node.attrs?.attachmentId}`)).toEqual([
                'https://img.example.com/a.png',
                'att:0195f3a2-7b1c-7e2d-9c4f-1a2b3c4d5e6f',
            ]);
        });
    });

    describe('不认识的语法按文字显示', () => {
        test('脚注定义不被当成链接引用定义吃掉', () => {
            const text = textIn(parse('footnote'));
            expect(text).toContain('正文[^1]。');
            expect(text).toContain('[^1]: 脚注内容');
            expect([...typesIn(parse('footnote'))]).not.toContain('mark:link');
        });

        test('定义列表、[TOC]、提示块、wiki 链接', () => {
            expect(textIn(parse('defList'))).toContain(': 定义一');
            expect(textIn(parse('toc'))).toContain('[TOC]');
            expect(textIn(parse('callout'))).toContain('[[wiki link]]');
        });
    });

    describe('病态输入不抛错、不卡死', () => {
        test.each([
            ['一万层引用', `${'>'.repeat(10000)} x`],
            ['一万个左方括号', '['.repeat(10000)],
            ['一万个星号', `${'*'.repeat(10000)}a`],
            ['两千层列表', `${'- '.repeat(2000)}x`],
            ['一万个左尖括号', '<'.repeat(10000)],
            ['一万个美元符号', '$'.repeat(10000)],
            ['一万个 <u>', '<u>'.repeat(10000)],
        ])('%s', (_title, md) => {
            const started = performance.now();
            const result = markdownToDoc(md);
            expect(result.doc.type).toBe('doc');
            expect(performance.now() - started).toBeLessThan(5000);
        });

        // 以 < 开头的行内规则以前每一步都从头扫描剩下的整段，一长串 < 的解析是平方级的（一万个要将近一秒）。
        // 现在是线性的：五万个也只要几十毫秒，平方级的写法要将近二十秒
        test('五万个左尖括号：线性时间', () => {
            const started = performance.now();
            expect(markdownToDoc('<'.repeat(50_000)).doc.type).toBe('doc');
            expect(performance.now() - started).toBeLessThan(1000);
        });
    });
}
