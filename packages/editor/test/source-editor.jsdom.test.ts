// @vitest-environment jsdom
// Markdown 源码编辑器：源码原样保存、命令（插入或包裹语法）、选区状态、摘要与附件引用。
// 输入、滚动同步、Worker、预览里公式和图表的显示在浏览器测试里验证（e2e/markdown.spec.ts）。
// jsdom 里没有 Worker，解析走的是主线程上的同一份代码。
import { EditorSelection } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { afterEach, beforeAll, describe, expect, test, vi } from 'vitest';

import type { CommandArgs, CommandName, EditorHost, SelectionState } from '../src';
import { type MarkdownEditor, createMarkdownEditor, detectLineSeparator } from '../src/source';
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

function mount(markdown: string, overrides: Partial<EditorHost> = {}) {
    const root = document.createElement('div');
    document.body.append(root);
    const host = {
        onDirty: vi.fn(),
        onNotice: vi.fn(),
        onSelectionChange: vi.fn<(state: SelectionState) => void>(),
        onExternalMediaChange: vi.fn(),
    };
    const editor: MarkdownEditor = createMarkdownEditor(root, { ...host, ...overrides });
    editor.setDocument({ format: 'markdown', markdown });
    cleanup.push(() => {
        editor.destroy();
        root.remove();
    });
    const view = () => {
        const found = EditorView.findFromDOM(root.querySelector<HTMLElement>('.cm-editor')!);
        if (!found) throw new Error('没有找到 CodeMirror 的视图');
        return found;
    };
    /** 选中源码里第一处 target；传空字符串时把光标放到 at 处 */
    const select = (target: string, at = 0) => {
        const from = target ? view().state.sliceDoc().indexOf(target) : at;
        if (from < 0) throw new Error(`源码里没有「${target}」`);
        view().dispatch({ selection: EditorSelection.range(from, from + target.length) });
    };
    const value = async () => (await editor.getDocument()).markdown;
    const run = (command: CommandName, args?: CommandArgs) => editor.exec(command, args);
    return { root, host, editor, view, select, value, run };
}

describe('源码原样保存', () => {
    test('怎样判断这篇源码用的是哪种换行', () => {
        expect(detectLineSeparator('a\nb\n')).toBeUndefined();
        expect(detectLineSeparator('一行')).toBeUndefined();
        expect(detectLineSeparator('')).toBeUndefined();
        expect(detectLineSeparator('a\r\nb\r\n')).toBe('\r\n');
        // 混用：以 \n 为换行，零散的 \r 留在行里
        expect(detectLineSeparator('a\r\nb\nc')).toBe('\n');
        expect(detectLineSeparator('a\rb')).toBe('\n');
        expect(detectLineSeparator('a\r\nb\rc\r\n')).toBe('\n');
    });

    test.each([
        ['只有 \\n', '#  标题  \n\n* 星号\n-   减号\t制表符\n\n行尾空格  \n下一行\n\n\n'],
        ['全部是 \\r\\n', '# 标题\r\n\r\n- 列表\r\n\r\n段落  \r\n'],
        ['混用', '第一行\r\n第二行\n第三行\r第四行'],
        ['没有换行', '一行'],
        ['空', ''],
        ['只有空白', '  \n\t\n'],
        ['表情与生僻字', '😀 𠮷野家'],
    ])('取出的源码与载入的逐字一致：%s', async (_title, source) => {
        const { editor, host } = mount(source);
        const result = await editor.getDocument();
        expect(result.format).toBe('markdown');
        expect(result.markdown).toBe(source);
        expect(host.onDirty).not.toHaveBeenCalled();
    });

    test('\\r\\n 的文档里，命令插入的换行也是 \\r\\n，原有的内容不变', async () => {
        const { value, select, run, view } = mount('第一行\r\n第二行');
        // 文档里的位置把一个换行算作一个字符
        expect(view().state.doc.length).toBe(7);
        select('', view().state.doc.length);
        expect(run('horizontalRule')).toBe(true);
        expect(await value()).toBe('第一行\r\n第二行\r\n\r\n---\r\n');
        expect(run('blockMath', { latex: 'x' })).toBe(true);
        expect(await value()).not.toMatch(/[^\r]\n/);
    });

    test('载入富文本笔记会报错，没有文档时取不出内容', async () => {
        const root = document.createElement('div');
        const editor = createMarkdownEditor(root);
        await expect(editor.getDocument()).rejects.toThrow();
        expect(() => editor.setDocument({ format: 'rich', doc: { type: 'doc' } })).toThrow();
        editor.destroy();
    });
});

describe('命令：包裹选中的文字', () => {
    test.each<[CommandName, string]>([
        ['bold', '前 **文字** 后'],
        ['italic', '前 *文字* 后'],
        ['strike', '前 ~~文字~~ 后'],
        ['code', '前 `文字` 后'],
        ['underline', '前 <u>文字</u> 后'],
        ['highlight', '前 <mark>文字</mark> 后'],
        ['superscript', '前 <sup>文字</sup> 后'],
        ['subscript', '前 <sub>文字</sub> 后'],
        ['inlineMath', '前 $文字$ 后'],
    ])('%s：加上，再执行一次去掉', async (command, expected) => {
        const { select, run, value, host } = mount('前 文字 后');
        select('文字');
        expect(run(command)).toBe(true);
        expect(await value()).toBe(expected);
        expect(host.onDirty).toHaveBeenCalled();
        // 选区还在那两个字上，再执行一次就是去掉
        expect(run(command)).toBe(true);
        expect(await value()).toBe('前 文字 后');
    });

    test('粗体和斜体共用星号：互不误判', async () => {
        const { select, run, value } = mount('**粗体** 和 *斜体*');
        select('粗体');
        // 粗体外面有两个星号，但那不是斜体：执行斜体是再加一层，而不是去掉一个星号
        expect(run('italic')).toBe(true);
        expect(await value()).toBe('***粗体*** 和 *斜体*');
        expect(run('bold')).toBe(true);
        expect(await value()).toBe('*粗体* 和 *斜体*');
        expect(run('italic')).toBe(true);
        expect(await value()).toBe('粗体 和 *斜体*');
    });

    test('选区把定界符也选进去时同样能去掉', async () => {
        const { select, run, value } = mount('前 **文字** 后');
        select('**文字**');
        expect(run('bold')).toBe(true);
        expect(await value()).toBe('前 文字 后');
    });

    test('没有选中文字时插入一对定界符，光标在中间', async () => {
        const { select, run, value, view } = mount('前后');
        select('', 1);
        expect(run('bold')).toBe(true);
        expect(await value()).toBe('前****后');
        expect(view().state.selection.main.head).toBe(3);
    });
});

describe('命令：改行首', () => {
    test.each<[CommandName, CommandArgs | undefined, string]>([
        ['heading', { level: 2 }, '## 第一行\n## 第二行'],
        ['heading', { level: 9 }, '#### 第一行\n#### 第二行'],
        ['blockquote', undefined, '> 第一行\n> 第二行'],
        ['bulletList', undefined, '- 第一行\n- 第二行'],
        ['orderedList', undefined, '1. 第一行\n2. 第二行'],
        ['taskList', undefined, '- [ ] 第一行\n- [ ] 第二行'],
    ])('%s %j：选中的每一行都加上，再执行一次去掉', async (command, args, expected) => {
        const { select, run, value } = mount('第一行\n第二行');
        select('第一行\n第二行');
        expect(run(command, args)).toBe(true);
        expect(await value()).toBe(expected);
        select(expected);
        expect(run(command, args)).toBe(true);
        expect(await value()).toBe('第一行\n第二行');
    });

    test('在几种列表和标题之间切换时替换行首，而不是叠加', async () => {
        const { select, run, value } = mount('- 一\n- 二');
        select('- 一\n- 二');
        run('orderedList');
        expect(await value()).toBe('1. 一\n2. 二');
        select('1. 一\n2. 二');
        run('taskList');
        expect(await value()).toBe('- [ ] 一\n- [ ] 二');
        select('- [ ] 一\n- [ ] 二');
        run('bulletList');
        expect(await value()).toBe('- 一\n- 二');
        select('- 一');
        run('heading', { level: 1 });
        run('heading', { level: 3 });
        expect(await value()).toBe('### - 一\n- 二');
    });

    test('paragraph 去掉标题、引用、列表的行首；缩进保留', async () => {
        const source = '## 标题\n> 引用\n  - 嵌套的列表\n3. 编号';
        const { select, run, value } = mount(source);
        select(source);
        expect(run('paragraph')).toBe(true);
        expect(await value()).toBe('标题\n引用\n  嵌套的列表\n编号');
    });
});

describe('命令：插入', () => {
    test('块的前后按需要补空行', async () => {
        const { select, run, value } = mount('上一段\n\n下一段');
        select('', 3);
        expect(run('horizontalRule')).toBe(true);
        expect(await value()).toBe('上一段\n\n---\n\n\n下一段');
    });

    test('表格、公式块、图表、代码块', async () => {
        const { select, run, value, view } = mount('');
        expect(run('table', { rows: 3, cols: 2 })).toBe(true);
        expect(await value()).toBe('| 表头 | 表头 |\n| --- | --- |\n|    |    |\n|    |    |');
        select('', view().state.doc.length);
        expect(run('blockMath', { latex: '\\frac{a}{b}' })).toBe(true);
        expect((await value()).endsWith('\n\n$$\n\\frac{a}{b}\n$$')).toBe(true);
        // 插入之后选中的是公式本身，方便直接改
        expect(view().state.sliceDoc(view().state.selection.main.from, view().state.selection.main.to)).toBe(
            '\\frac{a}{b}',
        );
        select('', view().state.doc.length);
        expect(run('diagram')).toBe(true);
        expect(await value()).toContain('```mermaid\nflowchart TD\n    A[开始] --> B[结束]\n```');
        select('', view().state.doc.length);
        expect(run('codeBlock', { language: 'ts' })).toBe(true);
        expect((await value()).endsWith('\n\n```ts\n\n```')).toBe(true);
    });

    test('link：带地址时直接成链接，只接受 http、https、mailto；不带地址时留一个待填的位置', async () => {
        const { select, run, value, view } = mount('见 官网[1] 的说明');
        select('官网[1]');
        expect(run('link', { href: 'javascript:alert(1)' })).toBe(false);
        expect(run('link', { href: 'https://example.com/a (1)' })).toBe(true);
        // 文字里的方括号要转义，地址里有空格和括号时用尖括号包起来
        expect(await value()).toBe('见 [官网\\[1\\]](<https://example.com/a (1)>) 的说明');

        const empty = mount('文字');
        empty.select('文字');
        expect(empty.run('link')).toBe(true);
        expect(await empty.value()).toBe('[文字](https://)');
        const { from, to } = empty.view().state.selection.main;
        expect(empty.view().state.sliceDoc(from, to)).toBe('https://');
        void view;
    });

    test('unlink 把光标所在的链接变回文字', async () => {
        const { select, run, value } = mount('见 [官网\\[1\\]](https://example.com) 的说明');
        select('', 5);
        expect(run('unlink')).toBe(true);
        expect(await value()).toBe('见 官网[1] 的说明');
        expect(run('unlink')).toBe(false);
    });

    test('媒体：外部地址只接受 https://；不带地址时按「要上传」处理', async () => {
        const { run, value, host, editor } = mount('');
        expect(run('image')).toBe(false);
        expect(host.onNotice).toHaveBeenLastCalledWith('attachments-disabled');
        editor.setCapabilities({ attachments: true });
        expect(run('image')).toBe(false);
        expect(host.onNotice).toHaveBeenLastCalledWith('upload-unavailable');
        expect(run('image', { src: 'http://img.example.com/a.png' })).toBe(false);
        expect(host.onNotice).toHaveBeenLastCalledWith('external-media-rejected');
        expect(run('image', { src: 'https://img.example.com/a.png', alt: '图 [1]' })).toBe(true);
        expect(run('video', { src: 'https://cdn.example.com/a.mp4', title: '视频' })).toBe(true);
        expect(await value()).toBe(
            '![图 \\[1\\]](https://img.example.com/a.png)![视频](https://cdn.example.com/a.mp4)',
        );
    });

    test('粘贴或拖入文件：未启用附件时请宿主提示，源码不变', async () => {
        const { root, host, value, editor } = mount('正文');
        const content = root.querySelector('.cm-content')!;
        const file = new File(['x'], 'a.png', { type: 'image/png' });
        const paste = Object.assign(new Event('paste', { bubbles: true, cancelable: true }), {
            clipboardData: { files: [file], getData: () => '' },
        });
        content.dispatchEvent(paste);
        expect(host.onNotice).toHaveBeenLastCalledWith('attachments-disabled');
        editor.setCapabilities({ attachments: true });
        const drop = Object.assign(new Event('drop', { bubbles: true, cancelable: true }), {
            dataTransfer: { files: [file] },
        });
        content.dispatchEvent(drop);
        expect(host.onNotice).toHaveBeenLastCalledWith('upload-unavailable');
        expect(drop.defaultPrevented).toBe(true);
        expect(await value()).toBe('正文');
    });

    test('撤销与重做；富文本里的表格行列操作在源码里不可用', async () => {
        const { select, run, value } = mount('文字');
        select('文字');
        run('bold');
        expect(run('undo')).toBe(true);
        expect(await value()).toBe('文字');
        expect(run('redo')).toBe(true);
        expect(await value()).toBe('**文字**');
        for (const command of ['addRowAfter', 'deleteColumn', 'deleteTable', 'toggleHeaderRow'] as const) {
            expect(run(command), command).toBe(false);
        }
    });

    test('只读时命令不执行', async () => {
        const { editor, value, select } = mount('文字');
        editor.setDocument({ format: 'markdown', markdown: '文字' }, { editable: false });
        select('文字');
        expect(editor.exec('bold')).toBe(false);
        expect(editor.exec('horizontalRule')).toBe(false);
        expect(await value()).toBe('文字');
    });
});

describe('选区状态', () => {
    const state = async (host: ReturnType<typeof mount>['host']) => {
        await Promise.resolve();
        return host.onSelectionChange.mock.calls.at(-1)![0];
    };

    test('从语法树里读出光标处生效的语法', async () => {
        const source = '## 标题\n\n正文 **粗体** 和 [链接](https://example.com)\n\n- [ ] 任务\n\n```js\nlet a\n```\n';
        const { select, host } = mount(source);
        select('', source.indexOf('粗体') + 1);
        let current = await state(host);
        expect(current.marks).toMatchObject({ bold: true, italic: false, link: false });
        expect(current.blocks.paragraph).toBe(true);
        expect(current.empty).toBe(true);

        select('', 4);
        current = await state(host);
        expect(current.blocks.heading).toBe(true);
        expect(current.headingLevel).toBe(2);

        select('', source.indexOf('链接') + 1);
        current = await state(host);
        expect(current.marks.link).toBe(true);
        expect(current.linkHref).toBe('https://example.com');
        expect(current.can.unlink).toBe(true);

        select('', source.indexOf('任务') + 1);
        current = await state(host);
        expect(current.blocks).toMatchObject({ taskList: true, bulletList: false });

        select('let a');
        current = await state(host);
        expect(current.blocks.codeBlock).toBe(true);
        expect(current.empty).toBe(false);
    });

    test('每个命令能否执行', async () => {
        const { select, run, host } = mount('文字');
        let current = await state(host);
        expect(current.can).toMatchObject({ bold: true, table: true, find: true, undo: false, addRowAfter: false });
        select('文字');
        run('bold');
        current = await state(host);
        expect(current.can).toMatchObject({ undo: true, redo: false });
    });
});

describe('摘要、附件引用、大小', () => {
    test('取出内容时一并给出', async () => {
        const source = '# 标题\n\n正文 **粗体**\n\n![图](sn-attachment:img-1)\n\n[文件](sn-attachment:file-1)\n';
        const { editor } = mount(source);
        const result = await editor.getDocument();
        expect(result).toMatchObject({
            format: 'markdown',
            markdown: source,
            excerpt: '标题 正文 粗体 文件',
            attachmentIds: ['img-1', 'file-1'],
            size: { exceeded: false, warning: false, markdown: { bytes: new TextEncoder().encode(source).length } },
        });
        expect(result.size.doc).toBeUndefined();
    });

    test('超过 768 KiB 时标明超限并通知宿主', async () => {
        const { editor, host } = mount('字'.repeat(300_000));
        const result = await editor.getDocument();
        expect(result.size).toMatchObject({ exceeded: true, warning: true, markdown: { bytes: 900_000 } });
        expect(host.onNotice).toHaveBeenCalledWith('size-exceeded');
    });
});

describe('预览', () => {
    test('三种视图；预览是「源码 → 文档 → 只读渲染器」，原始 HTML 只是文字', async () => {
        const { root, editor } = mount(
            '# 标题\n\n<img src="https://tracker.example.com/p.gif">\n\n![图](https://img.example.com/a.png)\n',
        );
        const frame = root.querySelector('.sn-md')!;
        const preview = root.querySelector('.sn-md-preview')!;
        expect(frame.getAttribute('data-view')).toBe('source');
        // 源码视图下不做预览
        await editor.whenPreviewReady();
        expect(preview.children).toHaveLength(0);

        editor.setView('split');
        await editor.whenPreviewReady();
        expect(frame.getAttribute('data-view')).toBe('split');
        expect(preview.querySelector('h1')!.textContent).toBe('标题');
        expect(preview.querySelectorAll('img')).toHaveLength(0);
        expect(preview.textContent).toContain('<img src="https://tracker.example.com/p.gif">');
        // 外部图片遵循加载策略：默认是占位框
        expect(preview.querySelectorAll('button.sn-media-load')).toHaveLength(1);
        // 每个顶层块带着它在源码里的起始行
        expect([...preview.children].map((el) => el.getAttribute('data-line'))).toEqual(['0', '2', '4']);

        editor.setView('preview');
        expect(frame.getAttribute('data-view')).toBe('preview');
    });

    test('换一篇文档之后预览是新文档的内容，不会混进上一篇的块', async () => {
        const { root, editor } = mount('# 第一篇\n\n共同的一段\n');
        editor.setView('preview');
        await editor.whenPreviewReady();
        editor.setDocument({ format: 'markdown', markdown: '共同的一段\n\n# 第二篇\n' });
        await editor.whenPreviewReady();
        const preview = root.querySelector('.sn-md-preview')!;
        expect([...preview.children].map((el) => el.textContent)).toEqual(['共同的一段', '第二篇']);
    });
});
