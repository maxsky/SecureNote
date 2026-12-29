// @vitest-environment node
// 不依赖编辑器库的小工具：媒体类型判断、附件引用、摘要、大小上限。
import { describe, expect, test } from 'vitest';

import {
    type DocNode,
    EXCERPT_MAX_LENGTH,
    SIZE_LIMITS,
    attachmentIdsFromDoc,
    attachmentUrl,
    createSizeWatcher,
    docToExcerpt,
    hostnameOf,
    isAllowedLinkHref,
    isInsecureHttpUrl,
    isLoadableExternalUrl,
    measureMarkdown,
    measureRich,
    mediaKindFromUrl,
    parseAttachmentUrl,
    utf8Length,
} from '../src';
import { attachmentIdsFromMarkdown, markdownToExcerpt } from '../src/convert';
import { mediaKindCases } from './fixtures/media-kind-cases';
import { ATT, samples } from './fixtures/samples';

const text = (value: string): DocNode => ({ type: 'text', text: value });
const paragraph = (...content: DocNode[]): DocNode => ({ type: 'paragraph', content });
const doc = (...content: DocNode[]): DocNode => ({ type: 'doc', content });

describe('按扩展名判断媒体类型', () => {
    test.each(mediaKindCases)('%s', (_title, url, kind, ext, loadable) => {
        const result = mediaKindFromUrl(url);
        expect({ kind: result.kind, ext: result.ext }).toEqual({ kind, ext });
        expect(isLoadableExternalUrl(url)).toBe(loadable);
    });

    test('只有 https:// 可以作为外部媒体加载，http:// 单独识别出来显示成链接', () => {
        expect(isLoadableExternalUrl('https://a.example.com/x.png')).toBe(true);
        expect(isLoadableExternalUrl('http://a.example.com/x.png')).toBe(false);
        expect(isInsecureHttpUrl('http://a.example.com/x.png')).toBe(true);
        expect(isInsecureHttpUrl('https://a.example.com/x.png')).toBe(false);
        expect(isLoadableExternalUrl('https://')).toBe(false);
    });

    test('链接只允许 http、https、mailto', () => {
        for (const href of [
            'https://example.com',
            'http://example.com',
            'mailto:a@example.com',
            'HTTPS://EXAMPLE.COM',
        ]) {
            expect(isAllowedLinkHref(href), href).toBe(true);
        }
        for (const href of [
            'javascript:alert(1)',
            'data:text/html,x',
            'ftp://example.com',
            './a.md',
            '#top',
            '',
            null,
        ]) {
            expect(isAllowedLinkHref(href), String(href)).toBe(false);
        }
    });

    test('占位框上显示的来源域名', () => {
        expect(hostnameOf('https://img.example.com/a/b.png?x=1')).toBe('img.example.com');
        expect(hostnameOf('https://user:pw@CDN.example.com:8443/a')).toBe('cdn.example.com');
        expect(hostnameOf('https://[2001:db8::1]/a')).toBe('[2001:db8::1]');
        expect(hostnameOf('不是地址')).toBe('');
    });
});

describe('附件引用', () => {
    const id = '0195f3a2-7b1c-7e2d-9c4f-1a2b3c4d5e6f';

    test('地址的解析与生成', () => {
        expect(parseAttachmentUrl(`sn-attachment:${id}`)).toEqual({ id, kind: 'image' });
        expect(parseAttachmentUrl(`sn-attachment:${id}#video`)).toEqual({ id, kind: 'video' });
        expect(parseAttachmentUrl(`sn-attachment:${id}#audio`)).toEqual({ id, kind: 'audio' });
        // # 后面是别的内容：忽略，按图片处理
        expect(parseAttachmentUrl(`sn-attachment:${id}#whatever`)).toEqual({ id, kind: 'image' });
        expect(parseAttachmentUrl('sn-attachment:../../etc/passwd')).toBeNull();
        expect(parseAttachmentUrl('sn-attachment:')).toBeNull();
        expect(parseAttachmentUrl(`https://example.com/${id}`)).toBeNull();
        expect(attachmentUrl(id)).toBe(`sn-attachment:${id}`);
        expect(attachmentUrl(id, 'video')).toBe(`sn-attachment:${id}#video`);
        expect(attachmentUrl(id, 'file')).toBe(`sn-attachment:${id}`);
    });

    test('从文档里提取：去重，按出现顺序，外部地址不算', () => {
        const mixed = samples.find((sample) => sample.id === 'mixed')!.doc;
        expect(attachmentIdsFromDoc(mixed)).toEqual([ATT.img, ATT.file]);
        expect(
            attachmentIdsFromDoc(
                doc(
                    { type: 'video', attrs: { attachmentId: 'b' } },
                    { type: 'image', attrs: { attachmentId: 'a' } },
                    { type: 'image', attrs: { src: 'https://img.example.com/a.png' } },
                    { type: 'blockquote', content: [{ type: 'audio', attrs: { attachmentId: 'b' } }] },
                    { type: 'file', attrs: { attachmentId: '../x' } },
                ),
            ),
        ).toEqual(['b', 'a']);
    });

    test('从 Markdown 源码里提取：忽略 # 之后的部分，代码里的字样不算', () => {
        const md = [
            `![图](sn-attachment:${id})`,
            '![视频](sn-attachment:vid-1#video) 和 ![音频](sn-attachment:aud-1#audio)',
            '[报告.pdf](sn-attachment:file-1)',
            `重复引用 ![图](sn-attachment:${id})`,
            '![外部](https://img.example.com/a.png)',
            '`![x](sn-attachment:in-code)`',
            '```\n![x](sn-attachment:in-fence)\n```',
            '[引用式][r]',
            '[r]: sn-attachment:ref-1',
        ].join('\n\n');
        expect(attachmentIdsFromMarkdown(md)).toEqual([id, 'vid-1', 'aud-1', 'file-1', 'ref-1']);
        expect(attachmentIdsFromMarkdown('没有附件')).toEqual([]);
    });
});

describe('摘要', () => {
    test('纯文本，块之间用空格隔开，连续空白压成一个', () => {
        const mixed = samples.find((sample) => sample.id === 'mixed')!.doc;
        expect(docToExcerpt(mixed)).toBe('会议纪要 参与：张三、李四 结论 x^2 见 文档 备注 附件.zip');
    });

    test('最长 200 个字符，按码点裁剪', () => {
        const long = doc(paragraph(text('字'.repeat(500))));
        expect(docToExcerpt(long)).toBe('字'.repeat(EXCERPT_MAX_LENGTH));
        const emoji = doc(paragraph(text('😀'.repeat(300))));
        expect(Array.from(docToExcerpt(emoji))).toHaveLength(EXCERPT_MAX_LENGTH);
        expect(docToExcerpt(emoji)).toBe('😀'.repeat(EXCERPT_MAX_LENGTH));
    });

    test('图片、分隔线、图表不出现在摘要里；代码和公式取源码', () => {
        expect(
            docToExcerpt(
                doc(
                    { type: 'image', attrs: { src: 'https://img.example.com/a.png', alt: '说明' } },
                    { type: 'horizontalRule' },
                    { type: 'codeBlock', attrs: { language: 'mermaid' }, content: [text('graph TD\n A-->B')] },
                    { type: 'codeBlock', attrs: { language: 'js' }, content: [text('let a = 1')] },
                    { type: 'blockMath', attrs: { latex: 'x^2' } },
                    paragraph(text('第一行'), { type: 'hardBreak' }, text('第二行')),
                ),
            ),
        ).toBe('let a = 1 x^2 第一行 第二行');
    });

    test('空文档的摘要是空字符串', () => {
        expect(docToExcerpt(doc({ type: 'paragraph' }))).toBe('');
    });

    test('从 Markdown 源码取摘要：语法符号不出现', () => {
        expect(markdownToExcerpt('# 标题\n\n**粗体** 和 [链接](https://example.com)\n\n- 列表项')).toBe(
            '标题 粗体 和 链接 列表项',
        );
        const long = `${'段落文字。\n\n'.repeat(5000)}`;
        expect(Array.from(markdownToExcerpt(long))).toHaveLength(EXCERPT_MAX_LENGTH);
    });
});

describe('大小上限', () => {
    test('按 UTF-8 字节计', () => {
        expect(utf8Length('')).toBe(0);
        expect(utf8Length('abc')).toBe(3);
        expect(utf8Length('é')).toBe(2);
        expect(utf8Length('中文')).toBe(6);
        expect(utf8Length('😀')).toBe(4);
        for (const sample of ['a中😀é\n', '\ud800', 'x\udc00y', '𠮷野家']) {
            expect(utf8Length(sample), JSON.stringify(sample)).toBe(new TextEncoder().encode(sample).length);
        }
    });

    test('三个上限：富文本 JSON 512 KiB、派生 Markdown 256 KiB、Markdown 源码 768 KiB', () => {
        expect(SIZE_LIMITS).toEqual({ richJson: 524288, richMarkdown: 262144, markdownSource: 786432 });
    });

    test('Markdown 源码：80% 提示，超过上限标记为超限', () => {
        const limit = SIZE_LIMITS.markdownSource;
        expect(measureMarkdown('a'.repeat(Math.ceil(limit * 0.8) - 1))).toMatchObject({
            warning: false,
            exceeded: false,
        });
        expect(measureMarkdown('a'.repeat(Math.ceil(limit * 0.8)))).toMatchObject({ warning: true, exceeded: false });
        expect(measureMarkdown('a'.repeat(limit))).toMatchObject({ warning: true, exceeded: false });
        expect(measureMarkdown('a'.repeat(limit + 1))).toMatchObject({
            warning: true,
            exceeded: true,
            markdown: { bytes: limit + 1, limit },
        });
        // 汉字每个 3 字节
        expect(measureMarkdown('字'.repeat(limit / 3 + 1)).exceeded).toBe(true);
    });

    test('富文本：JSON 和派生的 Markdown 任何一项超限都算超限', () => {
        const small = '{}';
        expect(measureRich(small, 'x')).toMatchObject({ warning: false, exceeded: false });
        expect(measureRich('a'.repeat(SIZE_LIMITS.richJson + 1), 'x')).toMatchObject({ exceeded: true });
        expect(measureRich(small, 'a'.repeat(SIZE_LIMITS.richMarkdown + 1))).toMatchObject({ exceeded: true });
        expect(measureRich(small, 'a'.repeat(Math.ceil(SIZE_LIMITS.richMarkdown * 0.8)))).toMatchObject({
            warning: true,
            exceeded: false,
            doc: { bytes: 2, limit: SIZE_LIMITS.richJson },
            markdown: { limit: SIZE_LIMITS.richMarkdown },
        });
    });

    test('只在跨过 80% 或 100% 的那一刻提示一次', () => {
        const notices: string[] = [];
        const watcher = createSizeWatcher((code) => notices.push(code));
        const limit = SIZE_LIMITS.markdownSource;
        watcher.update(measureMarkdown('a'.repeat(10)));
        watcher.update(measureMarkdown('a'.repeat(Math.ceil(limit * 0.9))));
        watcher.update(measureMarkdown('a'.repeat(Math.ceil(limit * 0.9) + 1)));
        expect(notices).toEqual(['size-warning']);
        watcher.update(measureMarkdown('a'.repeat(limit + 1)));
        watcher.update(measureMarkdown('a'.repeat(limit + 2)));
        expect(notices).toEqual(['size-warning', 'size-exceeded']);
        // 回落之后再次跨过会再提示
        watcher.update(measureMarkdown('a'.repeat(10)));
        watcher.update(measureMarkdown('a'.repeat(limit + 1)));
        expect(notices).toEqual(['size-warning', 'size-exceeded', 'size-exceeded']);
    });
});
