// @vitest-environment jsdom
// 目录的接口在三种编辑器里的规矩（docs/13-editor-spec.md 第 6 节的「目录」）：什么时候报、报几次、
// 跳转不算改动也不动光标和焦点、目录不进保存的内容。jsdom 不做布局，滚动和「正在看哪一节」在浏览器测试里
//（e2e/outline.spec.ts）。jsdom 里没有 Worker，Markdown 的解析走主线程上的同一份代码。
import { EditorView } from '@codemirror/view';
import { afterEach, beforeAll, describe, expect, test, vi } from 'vitest';
import { createApp, h, ref } from 'vue';

import type { DocNode, EditorHost, OutlineItem } from '../src';
import { EDITOR_SCHEMA_VERSION } from '../src';
import { createMarkdownEditor } from '../src/source';
import { createViewer } from '../src/viewer';
import { type MarkdownEditorExposed, SnMarkdownEditor } from '../src/vue/markdown';
import { type RichEditorExposed, SnRichEditor } from '../src/vue/rich';
import { SnViewer, type ViewerExposed } from '../src/vue/viewer';
import { stubLayout, typeText } from './dom';
import { cleanupEditors, doc, docOf, mountRich, paragraph, selectText, text } from './rich';

vi.mock('../src/viewer/lazy', () => ({
    renderMath: async () => ({ ok: true, error: null }),
    renderDiagram: async () => ({ ok: true, error: null }),
    setRenderTheme: () => {},
}));

beforeAll(stubLayout);

let cleanup: (() => void)[] = [];
afterEach(() => {
    cleanupEditors();
    cleanup.forEach((run) => run());
    cleanup = [];
    vi.useRealTimers();
});

const heading = (level: number, ...content: DocNode[]): DocNode => ({ type: 'heading', attrs: { level }, content });
const outlineHost = () => ({
    onOutlineChange: vi.fn<(items: OutlineItem[]) => void>(),
    onActiveHeadingChange: vi.fn<(id: string | null) => void>(),
    onDirty: vi.fn(),
});
const item = (index: number, level: number, value: string) => ({ id: `h${index}`, level, text: value });

const SAMPLE = doc(
    heading(1, text('第一章')),
    paragraph(text('正文')),
    heading(2, text('第一节'), { type: 'inlineMath', attrs: { latex: 'x^2' } }),
    { type: 'blockquote', content: [heading(2, text('引用里的'))] },
    heading(3),
);
const SAMPLE_OUTLINE = [item(0, 1, '第一章'), item(1, 2, '第一节x^2'), item(2, 3, '')];

describe('富文本编辑器', () => {
    test('载入后报一次（同步），getOutline 和报的是同一份；跳转不算改动、不动光标和焦点、不改内容和地址', async () => {
        const host = outlineHost();
        const { editor, tiptap } = mountRich(SAMPLE, host);
        expect(host.onOutlineChange.mock.calls).toEqual([[SAMPLE_OUTLINE]]);
        expect(editor.getOutline()).toBe(host.onOutlineChange.mock.calls[0]![0]);
        expect(Object.isFrozen(editor.getOutline())).toBe(true);

        const before = tiptap().state.selection.toJSON();
        const focused = document.activeElement;
        const hash = location.hash;
        editor.scrollToHeading('h1');
        editor.scrollToHeading('h9');
        editor.scrollToHeading('不存在');
        await new Promise((resolve) => setTimeout(resolve, 200));
        expect(host.onDirty).not.toHaveBeenCalled();
        expect(tiptap().state.selection.toJSON()).toEqual(before);
        expect(document.activeElement).toBe(focused);
        expect(location.hash).toBe(hash);
        // 目录不写进内容：标题上没有多出来的属性
        expect(await docOf(editor)).toEqual(await docOf(mountRich(SAMPLE).editor));
        expect(host.onOutlineChange).toHaveBeenCalledTimes(1);
    });

    test('改了标题：停止输入约 300 毫秒后报；改正文、改了又改回来都不报', () => {
        vi.useFakeTimers();
        const host = outlineHost();
        const { editor, tiptap } = mountRich(SAMPLE, host);
        host.onOutlineChange.mockClear();

        selectText(tiptap(), '正文');
        typeText(tiptap(), '改正文');
        vi.advanceTimersByTime(1000);
        expect(host.onOutlineChange).not.toHaveBeenCalled();

        selectText(tiptap(), '第一章');
        typeText(tiptap(), '第二章');
        vi.advanceTimersByTime(250);
        expect(host.onOutlineChange).not.toHaveBeenCalled();
        vi.advanceTimersByTime(100);
        expect(host.onOutlineChange.mock.calls).toEqual([[[item(0, 1, '第二章'), ...SAMPLE_OUTLINE.slice(1)]]]);
        expect(editor.getOutline()[0]!.text).toBe('第二章');

        selectText(tiptap(), '第二章');
        typeText(tiptap(), '第三');
        selectText(tiptap(), '第三');
        typeText(tiptap(), '第二章');
        vi.advanceTimersByTime(400);
        expect(host.onOutlineChange).toHaveBeenCalledTimes(1);
    });

    test('加标题、删标题、改级别都会报；没有标题时是空数组', () => {
        vi.useFakeTimers();
        const host = outlineHost();
        const { editor, tiptap } = mountRich(doc(paragraph(text('甲')), paragraph(text('乙'))), host);
        expect(host.onOutlineChange.mock.calls).toEqual([[[]]]);

        selectText(tiptap(), '乙');
        editor.exec('heading', { level: 2 });
        vi.advanceTimersByTime(300);
        expect(editor.getOutline()).toEqual([item(0, 2, '乙')]);

        editor.exec('heading', { level: 4 });
        vi.advanceTimersByTime(300);
        expect(editor.getOutline()).toEqual([item(0, 4, '乙')]);

        editor.exec('paragraph');
        vi.advanceTimersByTime(300);
        expect(host.onOutlineChange.mock.calls.map(([items]) => items)).toEqual([
            [],
            [item(0, 2, '乙')],
            [item(0, 4, '乙')],
            [],
        ]);
    });

    test('换文档：载入后都报一次，即使目录和上一篇一样', () => {
        const host = outlineHost();
        const { editor } = mountRich(SAMPLE, host);
        editor.setDocument({ format: 'rich', doc: SAMPLE });
        expect(host.onOutlineChange).toHaveBeenCalledTimes(2);
        expect(editor.getOutline()).toEqual(SAMPLE_OUTLINE);
    });

    test('版本过高、只读显示时也有目录', () => {
        const host = outlineHost();
        const { editor, root } = mountRich(doc(paragraph()), host);
        editor.setDocument({ format: 'rich', doc: SAMPLE, schemaVersion: EDITOR_SCHEMA_VERSION + 1 });
        expect(root.querySelector('.sn-readonly')?.hasAttribute('hidden')).toBe(false);
        expect(editor.getOutline()).toEqual(SAMPLE_OUTLINE);
        expect(host.onOutlineChange).toHaveBeenLastCalledWith(SAMPLE_OUTLINE);
    });
});

function mountMarkdown(markdown: string, overrides: Partial<EditorHost> = {}) {
    const root = document.createElement('div');
    document.body.append(root);
    const host = outlineHost();
    const editor = createMarkdownEditor(root, { ...host, ...overrides });
    editor.setDocument({ format: 'markdown', markdown });
    cleanup.push(() => {
        editor.destroy();
        root.remove();
    });
    const view = () => EditorView.findFromDOM(root.querySelector<HTMLElement>('.cm-editor')!)!;
    return { root, host, editor, view };
}

const MARKDOWN = ['# 第一章', '', '正文', '', '- # 列表里', '', '> # 引用里', '', '第一节', '---', '', '###'].join(
    '\n',
);
const MARKDOWN_OUTLINE = [item(0, 1, '第一章'), item(1, 2, '第一节'), item(2, 3, '')];

describe('Markdown 编辑器', () => {
    test('源码视图：载入后报一次；三种视图下目录一样，切换视图不再报', async () => {
        const { host, editor } = mountMarkdown(MARKDOWN);
        await vi.waitFor(() => expect(host.onOutlineChange).toHaveBeenCalled());
        expect(host.onOutlineChange.mock.calls).toEqual([[MARKDOWN_OUTLINE]]);
        expect(editor.getOutline()).toBe(host.onOutlineChange.mock.calls[0]![0]);

        for (const mode of ['split', 'preview', 'source'] as const) {
            editor.setView(mode);
            await editor.whenPreviewReady();
            expect(editor.getOutline()).toEqual(MARKDOWN_OUTLINE);
        }
        expect(host.onOutlineChange).toHaveBeenCalledTimes(1);
    });

    test('预览视图里载入：目录随预览一起来；预览里的标题和目录对得上', async () => {
        const root = document.createElement('div');
        document.body.append(root);
        const host = outlineHost();
        const editor = createMarkdownEditor(root, host);
        cleanup.push(() => {
            editor.destroy();
            root.remove();
        });
        editor.setView('preview');
        editor.setDocument({ format: 'markdown', markdown: MARKDOWN });
        await editor.whenPreviewReady();
        expect(host.onOutlineChange.mock.calls).toEqual([[MARKDOWN_OUTLINE]]);
        const shown = [...root.querySelectorAll('.sn-md-preview > .sn-block > :is(h1, h2, h3, h4)')];
        expect(shown.map((el) => [el.tagName, el.textContent])).toEqual([
            ['H1', '第一章'],
            ['H2', '第一节'],
            ['H3', ''],
        ]);
    });

    test('改了源码：停止输入后更新目录；只改正文不报；不算改动的只有跳转', async () => {
        const { host, editor, view } = mountMarkdown(MARKDOWN);
        await vi.waitFor(() => expect(host.onOutlineChange).toHaveBeenCalledTimes(1));

        view().dispatch({ changes: { from: MARKDOWN.indexOf('正文'), insert: '更多' } });
        await new Promise((resolve) => setTimeout(resolve, 450));
        expect(host.onOutlineChange).toHaveBeenCalledTimes(1);

        view().dispatch({ changes: { from: 0, insert: '## 序\n\n' } });
        await vi.waitFor(() => expect(host.onOutlineChange).toHaveBeenCalledTimes(2));
        expect(editor.getOutline()).toEqual([
            item(0, 2, '序'),
            item(1, 1, '第一章'),
            item(2, 2, '第一节'),
            item(3, 3, ''),
        ]);

        const dirty = host.onDirty.mock.calls.length;
        const selection = view().state.selection.toJSON();
        editor.scrollToHeading('h2');
        editor.scrollToHeading('h7');
        await new Promise((resolve) => setTimeout(resolve, 200));
        expect(host.onDirty).toHaveBeenCalledTimes(dirty);
        expect(view().state.selection.toJSON()).toEqual(selection);
        expect((await editor.getDocument()).markdown).toBe(`## 序\n\n${MARKDOWN.replace('正文', '更多正文')}`);
    });

    test('换文档：上一篇的目录立刻作废，新的一篇解析完后报一次（一样也报）', async () => {
        const { host, editor } = mountMarkdown(MARKDOWN);
        await vi.waitFor(() => expect(host.onOutlineChange).toHaveBeenCalledTimes(1));
        editor.setDocument({ format: 'markdown', markdown: MARKDOWN });
        expect(editor.getOutline()).toEqual([]);
        await vi.waitFor(() => expect(host.onOutlineChange).toHaveBeenCalledTimes(2));
        expect(editor.getOutline()).toEqual(MARKDOWN_OUTLINE);

        editor.setDocument({ format: 'markdown', markdown: '没有标题' });
        await vi.waitFor(() => expect(host.onOutlineChange).toHaveBeenCalledTimes(3));
        expect(host.onOutlineChange).toHaveBeenLastCalledWith([]);
    });
});

describe('只读渲染器', () => {
    test('setDocument 之后就有目录，每次载入报一次；画出来的标题和目录一一对应', () => {
        const root = document.createElement('div');
        document.body.append(root);
        const host = outlineHost();
        const viewer = createViewer(root, host);
        cleanup.push(() => {
            viewer.destroy();
            root.remove();
        });
        expect(viewer.getOutline()).toEqual([]);
        viewer.setDocument(SAMPLE);
        expect(host.onOutlineChange.mock.calls).toEqual([[SAMPLE_OUTLINE]]);
        expect(viewer.getOutline()).toBe(host.onOutlineChange.mock.calls[0]![0]);
        expect([...root.querySelectorAll('.sn-content > :is(h1, h2, h3, h4)')].map((el) => el.textContent)).toEqual([
            '第一章',
            '第一节x^2',
            '',
        ]);
        viewer.setDocument(SAMPLE);
        expect(host.onOutlineChange).toHaveBeenCalledTimes(2);
        viewer.scrollToHeading('h0');
        viewer.scrollToHeading('h3');
        expect(host.onDirty).not.toHaveBeenCalled();
    });

    test('结构不对的文档不抛错', () => {
        const root = document.createElement('div');
        const viewer = createViewer(root, outlineHost());
        cleanup.push(() => viewer.destroy());
        for (const broken of [null, 42, { type: 'doc', content: '不是数组' }, { type: 'doc', content: [null, 1] }]) {
            viewer.setDocument(broken as unknown as DocNode);
            expect(viewer.getOutline()).toEqual([]);
        }
        viewer.setDocument({ type: 'doc', content: [null, heading(9, text('九级'))] } as unknown as DocNode);
        expect(viewer.getOutline()).toEqual([item(0, 4, '九级')]);
        expect(root.querySelector('.sn-content > h4')?.textContent).toBe('九级');
    });
});

describe('Vue 封装', () => {
    function mountVue<Exposed>(component: unknown, props: Record<string, unknown>) {
        const exposed = ref<Exposed | null>(null);
        const container = document.createElement('div');
        document.body.append(container);
        const app = createApp({ render: () => h(component as never, { ...props, ref: exposed }) });
        app.mount(container);
        cleanup.push(() => {
            app.unmount();
            container.remove();
        });
        return () => exposed.value as Exposed;
    }

    test('三个组件的模板引用上都有 getOutline、scrollToHeading；回调经 host 传到宿主', async () => {
        const viewerHost = outlineHost();
        const viewer = mountVue<ViewerExposed>(SnViewer, { doc: SAMPLE, host: viewerHost });
        expect(viewer().getOutline()).toEqual(SAMPLE_OUTLINE);
        expect(viewerHost.onOutlineChange).toHaveBeenCalledWith(SAMPLE_OUTLINE);
        viewer().scrollToHeading('h0');

        const richHost = outlineHost();
        const rich = mountVue<RichEditorExposed>(SnRichEditor, { host: richHost });
        rich().setDocument({ format: 'rich', doc: SAMPLE });
        expect(rich().getOutline()).toEqual(SAMPLE_OUTLINE);
        expect(richHost.onOutlineChange).toHaveBeenCalledWith(SAMPLE_OUTLINE);
        rich().scrollToHeading('h1');

        const markdownHost = outlineHost();
        const markdown = mountVue<MarkdownEditorExposed>(SnMarkdownEditor, { host: markdownHost, view: 'split' });
        markdown().setDocument({ format: 'markdown', markdown: MARKDOWN });
        await markdown().whenPreviewReady();
        expect(markdown().getOutline()).toEqual(MARKDOWN_OUTLINE);
        expect(markdownHost.onOutlineChange).toHaveBeenCalledWith(MARKDOWN_OUTLINE);
        markdown().scrollToHeading('h2');
        expect(richHost.onDirty).not.toHaveBeenCalled();
        expect(markdownHost.onDirty).not.toHaveBeenCalled();
    });
});
