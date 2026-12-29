// @vitest-environment jsdom
// 对比测试（docs/13-editor-spec.md 1.1 节）：同一份文档分别用富文本编辑器和只读渲染器显示，比较两边的 DOM。
// 只读渲染器是手写的，不依赖 Tiptap；它与编辑器的显示是否一致，靠这里保证。
import { beforeAll, describe, expect, test, vi } from 'vitest';

import type { DocNode } from '../src';
import { checkDocument } from '../src/convert';
import { createRichEditor } from '../src/rich';
import { createViewer } from '../src/viewer';
import { canonicalDom, stubLayout } from './dom';
import { samples } from './fixtures/samples';

// 公式和图表要下载 KaTeX、Mermaid 并依赖真实的布局，放到浏览器测试里验证。
// 这里让它们停在「库还没加载完」的状态：两边都显示源码，结构仍然可以比较。
vi.mock('../src/viewer/lazy', () => ({
    renderMath: async () => ({ ok: true, error: null }),
    renderDiagram: async () => ({ ok: true, error: null }),
    setRenderTheme: () => {},
}));

beforeAll(stubLayout);

/** 两边都用补全了默认属性的文档：编辑器保存出来的、预览解析出来的文档都是这个形态 */
function normalized(doc: DocNode): DocNode {
    const checked = checkDocument(doc);
    if (!checked.editable) throw new Error(checked.message);
    return checked.doc;
}

async function renderBoth(source: DocNode) {
    const doc = normalized(source);
    const editorRoot = document.createElement('div');
    const viewerRoot = document.createElement('div');
    document.body.append(editorRoot, viewerRoot);
    const editor = createRichEditor(editorRoot);
    const viewer = createViewer(viewerRoot);
    for (const target of [editor, viewer]) {
        target.setExternalMedia('click');
        target.setCapabilities({ attachments: false });
    }
    editor.setDocument({ format: 'rich', doc });
    viewer.setDocument(doc);
    // 只读渲染器的代码高亮是按需加载的
    await vi.dynamicImportSettled();
    return {
        editor: canonicalDom(editorRoot.querySelector('.ProseMirror')!),
        viewer: canonicalDom(viewerRoot.querySelector('.sn-content')!),
        editorRoot,
        viewerRoot,
    };
}

describe('编辑器与只读渲染器的 DOM 一致', () => {
    test.each(samples.map((sample) => [sample.id, sample.doc] as const))('%s', async (_id, doc) => {
        const { editor, viewer } = await renderBoth(doc);
        expect(viewer).toBe(editor);
        expect(viewer).not.toBe('');
    });

    test('全部样例拼成一篇长文档', async () => {
        const all: DocNode = { type: 'doc', content: samples.flatMap((sample) => sample.doc.content ?? []) };
        const { editor, viewer } = await renderBoth(all);
        expect(viewer).toBe(editor);
    });

    test('外部媒体在三种加载策略下都一致', async () => {
        const doc: DocNode = {
            type: 'doc',
            content: [
                { type: 'image', attrs: { src: 'https://img.example.com/a.png', alt: '图', width: 200 } },
                { type: 'video', attrs: { src: 'https://cdn.example.com/a.mp4', title: '视频' } },
                { type: 'audio', attrs: { src: 'https://cdn.example.com/a.mp3', title: '音频' } },
                { type: 'image', attrs: { src: 'http://img.example.com/a.png', alt: '不安全' } },
                { type: 'image', attrs: { src: 'data:image/png;base64,AAAA' } },
            ],
        };
        for (const policy of ['always', 'click', 'never'] as const) {
            const editorRoot = document.createElement('div');
            const viewerRoot = document.createElement('div');
            document.body.append(editorRoot, viewerRoot);
            const editor = createRichEditor(editorRoot);
            const viewer = createViewer(viewerRoot);
            editor.setExternalMedia(policy);
            viewer.setExternalMedia(policy);
            editor.setDocument({ format: 'rich', doc });
            viewer.setDocument(doc);
            expect(canonicalDom(viewerRoot.querySelector('.sn-content')!), policy).toBe(
                canonicalDom(editorRoot.querySelector('.ProseMirror')!),
            );
            editor.destroy();
            viewer.destroy();
        }
    });
});

describe('代码高亮', () => {
    const doc: DocNode = {
        type: 'doc',
        content: [
            { type: 'codeBlock', attrs: { language: 'ts' }, content: [{ type: 'text', text: 'const a: number = 1;' }] },
            { type: 'codeBlock', attrs: { language: 'brainfuck' }, content: [{ type: 'text', text: 'const a = 1;' }] },
            { type: 'codeBlock', attrs: { language: null }, content: [{ type: 'text', text: 'const a = 1;' }] },
        ],
    };
    const classesOf = (root: Element, index: number) =>
        [...root.querySelectorAll('pre')[index]!.querySelectorAll('span[class*="hljs-"]')].map(
            (span) => `${span.className}:${span.textContent}`,
        );

    test('列表里的语言两边都高亮，而且高亮出来的片段相同', async () => {
        const { editorRoot, viewerRoot } = await renderBoth(doc);
        expect(classesOf(viewerRoot, 0)).toContain('hljs-keyword:const');
        expect(classesOf(viewerRoot, 0)).toEqual(classesOf(editorRoot, 0));
    });

    test('不在列表里的语言、没有语言标记的代码块按纯文本显示，不做自动识别', async () => {
        const { editorRoot, viewerRoot } = await renderBoth(doc);
        for (const index of [1, 2]) {
            expect(classesOf(editorRoot, index)).toEqual([]);
            expect(classesOf(viewerRoot, index)).toEqual([]);
        }
    });
});
