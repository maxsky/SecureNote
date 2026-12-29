// @vitest-environment jsdom
// Vue 的薄封装：挂载、通过模板引用调用方法、属性变化同步到核心、卸载时销毁。
// 三个组件都是 defineComponent 加渲染函数写的普通 .ts 文件，这里直接引用源码，不需要任何 Vue 的构建插件。
import { afterEach, beforeAll, describe, expect, test, vi } from 'vitest';
import { type Component, createApp, h, nextTick, reactive, ref } from 'vue';

import type { DocNode, EditorHost } from '../src';
import { type MarkdownEditorExposed, SnMarkdownEditor } from '../src/vue/markdown';
import { type RichEditorExposed, SnRichEditor } from '../src/vue/rich';
import { SnViewer, type ViewerExposed } from '../src/vue/viewer';
import { stubLayout } from './dom';

vi.mock('../src/viewer/lazy', () => ({
    renderMath: async () => ({ ok: true, error: null }),
    renderDiagram: async () => ({ ok: true, error: null }),
    setRenderTheme: () => {},
}));

beforeAll(stubLayout);

let cleanup: (() => void)[] = [];
afterEach(() => {
    cleanup.forEach((run) => run());
    cleanup = [];
});

/** 像宿主那样使用组件：属性是响应式的，方法通过模板引用调用 */
function mount<Exposed>(component: Component, initial: Record<string, unknown>) {
    const props = reactive(initial);
    const exposed = ref<Exposed | null>(null);
    const container = document.createElement('div');
    document.body.append(container);
    const app = createApp({ render: () => h(component, { ...props, ref: exposed }) });
    app.mount(container);
    const unmount = () => {
        app.unmount();
        container.remove();
    };
    cleanup.push(unmount);
    return { props, container, unmount, get: () => exposed.value as Exposed };
}

const text = (value: string): DocNode => ({ type: 'text', text: value });
const image: DocNode = { type: 'image', attrs: { src: 'https://img.example.com/a.png' } };
const sample: DocNode = { type: 'doc', content: [{ type: 'paragraph', content: [text('正文')] }, image] };

describe('SnViewer', () => {
    test('显示 doc 属性里的文档；属性变化时同步', async () => {
        const { props, container, get } = mount<ViewerExposed>(SnViewer, { doc: sample });
        const root = container.querySelector<HTMLElement>('.sn-root')!;
        expect(root.querySelector('p')!.textContent).toBe('正文');
        expect(root.dataset.theme).toBe('light');
        expect(root.querySelectorAll('button.sn-media-load')).toHaveLength(1);

        props.theme = 'dark';
        props.externalMedia = 'always';
        await nextTick();
        expect(root.dataset.theme).toBe('dark');
        expect(root.querySelectorAll('img')).toHaveLength(1);

        props.externalMedia = 'click';
        await nextTick();
        expect(root.querySelectorAll('img')).toHaveLength(0);
        get().loadExternalMedia();
        expect(root.querySelectorAll('img')).toHaveLength(1);

        props.doc = { type: 'doc', content: [{ type: 'paragraph', content: [text('换了一篇')] }] };
        await nextTick();
        expect(root.querySelector('p')!.textContent).toBe('换了一篇');
    });

    test('宿主对象整体换掉之后，用的是新的那个', async () => {
        const first = { openLink: vi.fn() };
        const second = { openLink: vi.fn() };
        const linked: DocNode = {
            type: 'doc',
            content: [
                {
                    type: 'paragraph',
                    content: [
                        {
                            type: 'text',
                            text: '官网',
                            marks: [{ type: 'link', attrs: { href: 'https://example.com' } }],
                        },
                    ],
                },
            ],
        };
        const { props, container } = mount<ViewerExposed>(SnViewer, { doc: linked, host: first as EditorHost });
        container.querySelector('a')!.click();
        expect(first.openLink).toHaveBeenCalledTimes(1);
        props.host = second;
        await nextTick();
        container.querySelector('a')!.click();
        expect(first.openLink).toHaveBeenCalledTimes(1);
        expect(second.openLink).toHaveBeenCalledWith('https://example.com');
    });

    test('卸载后不留下内容', () => {
        const { container, unmount } = mount<ViewerExposed>(SnViewer, { doc: sample });
        expect(container.querySelector('.sn-content')).not.toBeNull();
        unmount();
        expect(container.querySelector('.sn-content')).toBeNull();
    });
});

describe('SnRichEditor', () => {
    test('通过模板引用载入、执行命令、取出内容；回调经过 host 属性', async () => {
        const host = { onDirty: vi.fn(), onNotice: vi.fn() };
        const { props, container, get } = mount<RichEditorExposed>(SnRichEditor, { host: host as EditorHost });
        get().setDocument({ format: 'rich', doc: sample });
        expect(container.querySelector('.ProseMirror')).not.toBeNull();
        expect(get().exec('horizontalRule')).toBe(true);
        expect(host.onDirty).toHaveBeenCalled();
        const result = await get().getDocument();
        expect(result.format).toBe('rich');
        expect(result.markdown).toContain('正文');
        expect(result.markdown).toContain('![](https://img.example.com/a.png)');

        // attachments 属性对应 setCapabilities
        expect(get().exec('image')).toBe(false);
        expect(host.onNotice).toHaveBeenLastCalledWith('attachments-disabled');
        props.attachments = true;
        await nextTick();
        expect(get().exec('image')).toBe(false);
        expect(host.onNotice).toHaveBeenLastCalledWith('upload-unavailable');
    });

    test('upload 命令用的是当前 host 属性上的 uploadAttachment：宿主对象换掉之后跟着变', async () => {
        const without = { onNotice: vi.fn() };
        const { props, container, get } = mount<RichEditorExposed>(SnRichEditor, {
            host: without as EditorHost,
            attachments: true,
        });
        get().setDocument({ format: 'rich', doc: sample });
        const file = new File(['x'], 'a.png', { type: 'image/png' });
        expect(get().exec('upload', { files: [file] })).toBe(false);
        expect(without.onNotice).toHaveBeenLastCalledWith('upload-unavailable');

        const uploadAttachment = vi.fn(() => new Promise<never>(() => {}));
        props.host = { uploadAttachment };
        await nextTick();
        expect(get().exec('upload', { files: [file] })).toBe(true);
        expect(uploadAttachment).toHaveBeenCalledWith(file, expect.any(Function));
        expect(container.querySelector('.sn-upload-name')!.textContent).toBe('a.png');
    });

    test('卸载时销毁编辑器', () => {
        const { container, get, unmount } = mount<RichEditorExposed>(SnRichEditor, {});
        get().setDocument({ format: 'rich', doc: sample });
        unmount();
        expect(container.querySelector('.ProseMirror')).toBeNull();
    });
});

describe('SnMarkdownEditor', () => {
    test('通过模板引用载入和取出；view 属性切换视图', async () => {
        const { props, container, get } = mount<MarkdownEditorExposed>(SnMarkdownEditor, { view: 'source' });
        const source = '# 标题\r\n\r\n正文\r\n';
        get().setDocument({ format: 'markdown', markdown: source });
        const frame = container.querySelector('.sn-md')!;
        expect(frame.getAttribute('data-view')).toBe('source');
        expect((await get().getDocument()).markdown).toBe(source);

        props.view = 'preview';
        await nextTick();
        expect(frame.getAttribute('data-view')).toBe('preview');
        await get().whenPreviewReady();
        expect(container.querySelector('.sn-md-preview h1')!.textContent).toBe('标题');
        // 预览不改动源码
        expect((await get().getDocument()).markdown).toBe(source);
    });

    test('以分栏或预览视图挂载后立刻载入文档，预览会画出来', async () => {
        for (const view of ['split', 'preview']) {
            const { container, get } = mount<MarkdownEditorExposed>(SnMarkdownEditor, { view });
            // 宿主的典型用法：组件一挂载好就载入文档，中间没有任何等待
            get().setDocument({ format: 'markdown', markdown: ['# 标题', '', '正文'].join('\n') });
            // 这里故意不调用 whenPreviewReady()：它自己会再触发一次渲染，会把问题盖住
            await vi.waitFor(() => expect(container.querySelector('.sn-md-preview h1')?.textContent).toBe('标题'));
        }
    });

    test('初始的 view 属性在挂载时就生效', () => {
        const { container } = mount<MarkdownEditorExposed>(SnMarkdownEditor, { view: 'split' });
        expect(container.querySelector('.sn-md')!.getAttribute('data-view')).toBe('split');
    });
});
