// @vitest-environment jsdom
// 富文本编辑器的粘贴、附件与外部媒体（docs/13-editor-spec.md 4.4.1、6、7 节）。
import { afterEach, beforeAll, describe, expect, test, vi } from 'vitest';

import { looksLikeMarkdown } from '../src/rich';
import { handleDrop, handlePaste } from '../src/rich/paste';
import { stubLayout } from './dom';
import { nodesIn, typesIn } from './helpers';
import { cleanupEditors, doc, docOf, markdownOf, mountRich, paragraph, text } from './rich';

vi.mock('../src/viewer/lazy', () => ({
    renderMath: async () => ({ ok: true, error: null }),
    renderDiagram: async () => ({ ok: true, error: null }),
    setRenderTheme: () => {},
}));

beforeAll(stubLayout);
afterEach(cleanupEditors);

/** 只有 getData 和 files 的剪贴板事件：jsdom 没有 DataTransfer */
const clipboard = (data: Record<string, string>, files: unknown[] = []) =>
    ({ clipboardData: { getData: (type: string) => data[type] ?? '', files } }) as unknown as ClipboardEvent;

describe('粘贴 HTML', () => {
    const pasteHtml = async (html: string) => {
        const { editor, tiptap } = mountRich();
        tiptap().view.pasteHTML(html);
        return docOf(editor);
    };

    test('只保留 schema 里有的节点和标记；脚本、样式、事件属性一律不保留', async () => {
        const result = await pasteHtml(
            '<h2 style="color:red" onclick="alert(1)">标题</h2>' +
                '<p>文字 <b>粗体</b> <span style="font-size:40px">大字</span> <font color="red">红字</font></p>' +
                '<script>alert(1)</script><style>p{display:none}</style>' +
                '<iframe src="https://example.com"></iframe><form><input value="x"></form>' +
                '<p><a href="javascript:alert(1)">坏链接</a> <a href="https://example.com" onclick="alert(1)">好链接</a></p>',
        );
        expect([...typesIn(result)].sort()).toEqual(
            ['doc', 'heading', 'paragraph', 'text', 'mark:bold', 'mark:link'].sort(),
        );
        const json = JSON.stringify(result);
        for (const forbidden of ['alert', 'onclick', 'style', 'color', 'script', 'iframe', 'javascript']) {
            expect(json, forbidden).not.toContain(forbidden);
        }
        const links = nodesIn(result).flatMap((node) => (node.marks ?? []).filter((mark) => mark.type === 'link'));
        expect(links.map((mark) => mark.attrs?.href)).toEqual(['https://example.com']);
    });

    test('链接只留下地址：粘贴进来的 target、rel、class、title 不进文档', async () => {
        const { root, editor, tiptap } = mountRich();
        tiptap().view.pasteHTML(
            '<p><a href="https://example.com" target="_self" rel="opener" class="sn-popover" title="提示">链接</a></p>',
        );
        const link = nodesIn(await docOf(editor)).flatMap((node) => node.marks ?? [])[0];
        expect(link).toEqual({ type: 'link', attrs: { href: 'https://example.com' } });
        // 显示时统一加上 rel 和 target
        const anchor = root.querySelector('.ProseMirror a')!;
        expect(anchor.getAttribute('rel')).toBe('noopener noreferrer nofollow');
        expect(anchor.getAttribute('target')).toBe('_blank');
        expect(anchor.hasAttribute('class')).toBe(false);
        expect(anchor.hasAttribute('title')).toBe(false);
    });

    test('外部图片保留为外部图片，地址不变；data:、相对地址的图片丢弃', async () => {
        const result = await pasteHtml(
            '<p>前</p><img src="https://img.example.com/a.png" alt="图" onerror="alert(1)" width="300">' +
                '<img src="http://img.example.com/b.png">' +
                '<img src="data:image/png;base64,AAAA"><img src="/local.png"><img src=x onerror=alert(1)>' +
                '<p>后</p>',
        );
        const images = nodesIn(result).filter((node) => node.type === 'image');
        expect(images.map((node) => node.attrs)).toEqual([
            { attachmentId: null, src: 'https://img.example.com/a.png', alt: '图', width: 300 },
            { attachmentId: null, src: 'http://img.example.com/b.png', alt: null, width: null },
        ]);
    });

    test('伪造不了带危险属性的节点', async () => {
        const result = await pasteHtml(
            '<p>x<span data-type="inline-math" data-latex="\\href{javascript:alert(1)}{x}" onclick="alert(1)"></span></p>' +
                '<div data-type="file" data-attachment-id="../../etc/passwd">文件</div>' +
                '<video src="javascript:alert(1)"></video>',
        );
        // 公式节点可以建立（KaTeX 的 trust: false 负责让 \href 无效），但只有 latex 一个属性
        const math = nodesIn(result).find((node) => node.type === 'inlineMath');
        expect(math?.attrs).toEqual({ latex: '\\href{javascript:alert(1)}{x}' });
        expect([...typesIn(result)]).not.toContain('file');
        expect([...typesIn(result)]).not.toContain('video');
    });

    test('合并单元格被拆开：v1 不支持合并', async () => {
        const result = await pasteHtml(
            '<table><tr><th colspan="2">合并</th></tr><tr><td rowspan="2">a</td><td>b</td></tr></table>',
        );
        const cells = nodesIn(result).filter((node) => node.type === 'tableCell' || node.type === 'tableHeader');
        expect(cells.length).toBeGreaterThan(0);
        for (const cell of cells) expect(cell.attrs).toMatchObject({ colspan: 1, rowspan: 1 });
    });
});

describe('粘贴纯文本', () => {
    test('像 Markdown 的纯文本按 Markdown 解析', async () => {
        const { editor, tiptap, host } = mountRich();
        const context = { notify: host.onNotice, attachmentsEnabled: () => false };
        const source = '# 标题\n\n- 甲\n- 乙\n\n**粗体** 和 $x^2$\n\n<script>alert(1)</script>';
        expect(handlePaste(tiptap(), context, clipboard({ 'text/plain': source }))).toBe(true);
        const result = await docOf(editor);
        expect(result.content!.map((node) => node.type)).toEqual(['heading', 'bulletList', 'paragraph', 'paragraph']);
        expect([...typesIn(result)]).toContain('inlineMath');
        // 原始 HTML 仍然只是文字
        expect(result.content![3]!.content![0]!.text).toBe('<script>alert(1)</script>');
    });

    test('只有一段行内语法时插入到当前段落里，不拆段', async () => {
        const { editor, tiptap, host } = mountRich(doc(paragraph(text('前后'))));
        tiptap().commands.setTextSelection(2);
        const context = { notify: host.onNotice, attachmentsEnabled: () => false };
        expect(handlePaste(tiptap(), context, clipboard({ 'text/plain': '**粗体**' }))).toBe(true);
        expect(await markdownOf(editor)).toBe('前**粗体**后');
    });

    test('普通文字、带 HTML 的剪贴板、代码块里的粘贴不按 Markdown 处理', () => {
        const code = mountRich(doc({ type: 'codeBlock', attrs: { language: null }, content: [text('x')] }));
        const context = { notify: code.host.onNotice, attachmentsEnabled: () => false };
        expect(handlePaste(code.tiptap(), context, clipboard({ 'text/plain': '# 在代码块里' }))).toBe(false);
        const other = mountRich();
        expect(handlePaste(other.tiptap(), context, clipboard({ 'text/plain': '只是一句话。' }))).toBe(false);
        expect(
            handlePaste(other.tiptap(), context, clipboard({ 'text/plain': '# 标题', 'text/html': '<h1>标题</h1>' })),
        ).toBe(false);
    });

    test('怎样算「像 Markdown」', () => {
        const yes = [
            '# 标题',
            '- 项',
            '1. 项',
            '> 引用',
            '```\ncode\n```',
            '| a | b |\n|---|---|',
            '**粗**',
            '[链接](https://example.com)',
            '- [ ] 任务',
            '---',
            '$$\nx\n$$',
        ];
        const no = [
            '一句普通的话。',
            '花了 $5 和 $6',
            'a * b * c',
            '#标签',
            '1.5 倍',
            'C:\\path\\file',
            '2026-11-26',
            'a - b',
        ];
        for (const sample of yes) expect(looksLikeMarkdown(sample), sample).toBe(true);
        for (const sample of no) expect(looksLikeMarkdown(sample), sample).toBe(false);
    });
});

describe('粘贴或拖入文件', () => {
    // 能上传时的行为在 rich-upload.jsdom.test.ts 里
    test('未启用附件时请宿主提示；启用了但宿主没有提供上传能力时换一个提示', async () => {
        const { editor, tiptap, host } = mountRich();
        const context = { notify: host.onNotice, attachmentsEnabled: () => false };
        const file = new File(['x'], 'a.png', { type: 'image/png' });
        expect(handlePaste(tiptap(), context, clipboard({}, [file]))).toBe(true);
        expect(host.onNotice).toHaveBeenLastCalledWith('attachments-disabled');
        expect(handleDrop(tiptap(), context, { dataTransfer: { files: [file] } } as unknown as DragEvent)).toBe(true);
        expect(host.onNotice).toHaveBeenCalledTimes(2);
        expect(await markdownOf(editor)).toBe('');
        expect(handlePaste(tiptap(), { ...context, attachmentsEnabled: () => true }, clipboard({}, [file]))).toBe(true);
        expect(host.onNotice).toHaveBeenLastCalledWith('upload-unavailable');
    });

    test('剪贴板里同时有 HTML 和图片（从办公软件复制）时按 HTML 处理', () => {
        const { tiptap, host } = mountRich();
        const context = { notify: host.onNotice, attachmentsEnabled: () => false };
        const file = new File(['x'], 'a.png', { type: 'image/png' });
        expect(handlePaste(tiptap(), context, clipboard({ 'text/html': '<p>表格</p>' }, [file]))).toBe(false);
        expect(host.onNotice).not.toHaveBeenCalled();
    });
});

describe('附件与外部媒体', () => {
    test('未启用附件：已有的附件节点显示「附件不可用」，插入时请宿主提示', async () => {
        const { root, editor, host } = mountRich(
            doc(
                { type: 'image', attrs: { attachmentId: 'img-1', alt: '图' } },
                { type: 'file', attrs: { attachmentId: 'file-1', name: '报告.pdf', size: 2048 } },
            ),
        );
        editor.setCapabilities({ attachments: false });
        expect(root.querySelector('.sn-media')!.textContent).toBe('附件不可用');
        expect(root.querySelector('.sn-file')!.textContent).toBe('报告.pdf2.0 KB附件不可用');
        expect(editor.exec('image')).toBe(false);
        expect(host.onNotice).toHaveBeenLastCalledWith('attachments-disabled');
        // 附件引用照常提交，不因为显示不了而丢掉
        expect((await editor.getDocument()).attachmentIds).toEqual(['img-1', 'file-1']);
    });

    test('启用附件并且宿主能解析地址时显示附件，换文档时释放地址', async () => {
        const release = vi.fn();
        const resolveAttachment = vi.fn(async (id: string) => ({
            url: `blob:https://note.example.com/${id}`,
            release,
        }));
        const openAttachment = vi.fn();
        const { root, editor } = mountRich(doc(paragraph()), { resolveAttachment, openAttachment });
        editor.setCapabilities({ attachments: true });
        editor.setDocument({
            format: 'rich',
            doc: doc(
                { type: 'image', attrs: { attachmentId: 'img-1', alt: '图' } },
                { type: 'file', attrs: { attachmentId: 'file-1', name: '报告.pdf' } },
            ),
        });
        await vi.waitFor(() => expect(root.querySelector('.sn-media img')).not.toBeNull());
        expect(resolveAttachment).toHaveBeenCalledWith('img-1');
        expect(root.querySelector('.sn-media img')!.getAttribute('src')).toBe('blob:https://note.example.com/img-1');
        root.querySelector<HTMLElement>('.sn-file')!.click();
        expect(openAttachment).toHaveBeenCalledWith('file-1');
        editor.setDocument({ format: 'rich', doc: doc(paragraph()) });
        expect(release).toHaveBeenCalledTimes(1);
    });

    test('插入外部媒体只接受 https://', async () => {
        const { editor, host } = mountRich();
        expect(editor.exec('image', { src: 'http://img.example.com/a.png' })).toBe(false);
        expect(host.onNotice).toHaveBeenLastCalledWith('external-media-rejected');
        expect(editor.exec('image', { src: 'https://img.example.com/a.png', alt: '图' })).toBe(true);
        expect(editor.exec('video', { src: 'https://cdn.example.com/a.mp4', title: '视频' })).toBe(true);
        const markdown = await markdownOf(editor);
        expect(markdown).toContain('![图](https://img.example.com/a.png)');
        expect(markdown).toContain('![视频](https://cdn.example.com/a.mp4)');
    });

    test('外部媒体的个数通知宿主；「全部加载」之后没有待加载的；换一篇恢复为占位框', () => {
        const { root, editor, host } = mountRich();
        const image = { type: 'image', attrs: { src: 'https://img.example.com/a.png' } };
        editor.setDocument({
            format: 'rich',
            doc: doc(
                image,
                { type: 'video', attrs: { src: 'https://cdn.example.com/a.mp4' } },
                { type: 'image', attrs: { src: 'http://img.example.com/b.png' } },
            ),
        });
        expect(host.onExternalMediaChange).toHaveBeenLastCalledWith({ total: 2, pending: 2 });
        expect(root.querySelectorAll('img, video')).toHaveLength(0);
        root.querySelector<HTMLButtonElement>('.sn-media-load')!.click();
        expect(host.onExternalMediaChange).toHaveBeenLastCalledWith({ total: 2, pending: 1 });
        expect(root.querySelectorAll('img')).toHaveLength(1);
        editor.loadExternalMedia();
        expect(host.onExternalMediaChange).toHaveBeenLastCalledWith({ total: 2, pending: 0 });
        expect(root.querySelectorAll('img, video')).toHaveLength(2);
        editor.setDocument({ format: 'rich', doc: doc(image) });
        expect(root.querySelectorAll('img')).toHaveLength(0);
        expect(host.onExternalMediaChange).toHaveBeenLastCalledWith({ total: 1, pending: 1 });
    });
});

describe('粘贴带颜色的文字', () => {
    test('自己复制出来的颜色（data-color）保留；不认识的颜色名、别处的 style 颜色不要', async () => {
        const { editor, tiptap } = mountRich();
        tiptap().view.pasteHTML(
            '<p><span class="sn-color" data-color="green">绿字</span> <span data-color="pink">粉字</span> <span style="color:#f00">红字</span></p>',
        );
        const result = JSON.stringify(await docOf(editor));
        expect(result).toContain('"color":"green"');
        expect(result).not.toContain('pink');
        expect(result).not.toContain('#f00');
        expect(result.match(/textColor/g)).toHaveLength(1);
    });
});
