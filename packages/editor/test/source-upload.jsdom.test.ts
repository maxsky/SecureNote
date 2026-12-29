// @vitest-environment jsdom
// Markdown 源码编辑器的附件上传（docs/13-editor-spec.md 10.2、10.5 节）：upload 命令、粘贴和拖入文件、
// 上传期间的占位、成功后插入的写法、失败和换文档时的处理；以及预览里附件的显示。
// 真实的粘贴事件和预览里的图片在浏览器测试里验证（e2e/markdown.spec.ts）。
import { EditorSelection } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { afterEach, beforeAll, describe, expect, test, vi } from 'vitest';

import type { EditorHost, NoticeCode, SelectionState } from '../src';
import { type MarkdownEditor, createMarkdownEditor } from '../src/source';
import { stubLayout } from './dom';
import { dropEvent, fakeUploader, fileOf, pasteEvent, settle } from './upload';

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

const png = (name = '照片.png') => fileOf(name, 'image/png');

function mount(markdown: string, overrides: Partial<EditorHost> = {}) {
    const root = document.createElement('div');
    document.body.append(root);
    const host = {
        onDirty: vi.fn(),
        onNotice: vi.fn<(code: NoticeCode) => void>(),
        onSelectionChange: vi.fn<(state: SelectionState) => void>(),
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
    const cursor = (pos: number) => view().dispatch({ selection: EditorSelection.cursor(pos) });
    /** 像用户打字那样在光标处输入 */
    const type = (input: string) => {
        const { from, to } = view().state.selection.main;
        view().dispatch({
            changes: { from, to, insert: input },
            selection: EditorSelection.cursor(from + input.length),
            userEvent: 'input.type',
        });
    };
    const value = async () => (await editor.getDocument()).markdown;
    const placeholders = () => [...root.querySelectorAll<HTMLElement>('.cm-content .sn-upload')];
    const lastState = async () => {
        await Promise.resolve();
        return host.onSelectionChange.mock.calls.at(-1)![0];
    };
    return { root, host, editor, view, cursor, type, value, placeholders, lastState };
}

/** 挂载一个启用了附件、宿主能上传的编辑器 */
function mountUploading(markdown: string) {
    const uploader = fakeUploader();
    const mounted = mount(markdown, { uploadAttachment: uploader.uploadAttachment });
    mounted.editor.setCapabilities({ attachments: true });
    return { ...mounted, ...uploader };
}

describe('能不能上传', () => {
    test('can.upload：可编辑、实例启用了附件、宿主提供了 uploadAttachment，三个条件都满足才为真', async () => {
        // 启用了附件，但宿主没有上传接口
        const without = mount('文字');
        without.editor.setCapabilities({ attachments: true });
        expect((await without.lastState()).can.upload).toBe(false);

        // 宿主有上传接口，但实例没有启用附件
        const { uploadAttachment } = fakeUploader();
        const { editor, lastState } = mount('文字', { uploadAttachment });
        expect((await lastState()).can.upload).toBe(false);
        // 启用之后变成可以上传，并且通知了宿主（工具栏要跟着更新）
        editor.setCapabilities({ attachments: true });
        expect((await lastState()).can.upload).toBe(true);
        // 只读
        editor.setDocument({ format: 'markdown', markdown: '文字' }, { editable: false });
        expect((await lastState()).can.upload).toBe(false);
    });

    test('upload 命令：条件不满足时请宿主提示原因，不上传', () => {
        const { uploadAttachment } = fakeUploader();
        const { editor, host } = mount('', { uploadAttachment });
        expect(editor.exec('upload', { files: [png()] })).toBe(false);
        expect(host.onNotice.mock.calls).toEqual([['attachments-disabled']]);
        expect(uploadAttachment).not.toHaveBeenCalled();

        const without = mount('');
        without.editor.setCapabilities({ attachments: true });
        expect(without.editor.exec('upload', { files: [png()] })).toBe(false);
        expect(without.host.onNotice.mock.calls).toEqual([['upload-unavailable']]);
    });

    test('upload 命令：能上传时每个文件各调用一次宿主的 uploadAttachment；没有文件、只读时不执行也不提示', () => {
        const { editor, host, uploadAttachment, placeholders } = mountUploading('');
        const files = [png('a.png'), png('b.png')];
        expect(editor.exec('upload', { files })).toBe(true);
        expect(uploadAttachment.mock.calls.map(([file]) => file)).toEqual(files);
        expect(placeholders()).toHaveLength(2);

        expect(editor.exec('upload', { files: [] })).toBe(false);
        expect(editor.exec('upload')).toBe(false);
        editor.setDocument({ format: 'markdown', markdown: '' }, { editable: false });
        expect(editor.exec('upload', { files })).toBe(false);
        expect(uploadAttachment).toHaveBeenCalledTimes(2);
        expect(host.onNotice).not.toHaveBeenCalled();
    });

    test('image、video、audio 命令没带地址时：能上传就什么都不做，不提示', () => {
        const { editor, host, uploadAttachment } = mountUploading('');
        for (const command of ['image', 'video', 'audio'] as const) expect(editor.exec(command)).toBe(false);
        expect(host.onNotice).not.toHaveBeenCalled();
        expect(uploadAttachment).not.toHaveBeenCalled();
    });
});

describe('上传期间的占位', () => {
    test('显示文件名和进度；占位不进入源码，不算改动', async () => {
        const { editor, host, calls, placeholders, value, cursor } = mountUploading('前后');
        cursor(1);
        expect(editor.exec('upload', { files: [png()] })).toBe(true);
        const [placeholder] = placeholders();
        expect(placeholder!.querySelector('.sn-upload-name')!.textContent).toBe('照片.png');
        expect(placeholder!.querySelector('.sn-upload-progress')!.textContent).toBe('正在上传 0%');
        calls[0]!.progress(0.5);
        expect(placeholder!.querySelector('.sn-upload-progress')!.textContent).toBe('正在上传 50%');
        expect(placeholders()[0]).toBe(placeholder);
        // 占位显示在那两个字之间，但源码一个字都没变
        expect(placeholder!.closest('.cm-line')!.textContent).toBe('前照片.png正在上传 50%后');
        expect(await value()).toBe('前后');
        expect(host.onDirty).not.toHaveBeenCalled();
        expect(editor.exec('undo')).toBe(false);
    });

    test('占位的位置随输入移动：在它前面打字，写法仍然插在原来那两个字之间', async () => {
        const { editor, calls, placeholders, value, cursor, type } = mountUploading('前后');
        cursor(1);
        editor.exec('upload', { files: [png()] });
        cursor(0);
        type('新的');
        expect(placeholders()).toHaveLength(1);
        await calls[0]!.succeed();
        expect(await value()).toBe('新的前![照片](sn-attachment:att-1)后');
        expect(placeholders()).toHaveLength(0);
    });

    test('光标停在占位那里接着打字：打的字在占位后面，也就在插入的写法后面', async () => {
        const { editor, calls, value, cursor, type } = mountUploading('前后');
        cursor(1);
        editor.exec('upload', { files: [png()] });
        type('字');
        await calls[0]!.succeed();
        expect(await value()).toBe('前![照片](sn-attachment:att-1)字后');
    });

    test('删掉占位前面的字不会把占位带走；占位所在的那段源码整段删掉时，上传的结果丢弃', async () => {
        const kept = mountUploading('前后');
        kept.cursor(1);
        kept.editor.exec('upload', { files: [png()] });
        kept.view().dispatch({ changes: { from: 0, to: 1 } });
        expect(kept.placeholders()).toHaveLength(1);
        await kept.calls[0]!.succeed();
        expect(await kept.value()).toBe('![照片](sn-attachment:att-1)后');

        const gone = mountUploading('前后');
        gone.cursor(1);
        gone.editor.exec('upload', { files: [png()] });
        gone.view().dispatch({ changes: { from: 0, to: 2 } });
        expect(gone.placeholders()).toHaveLength(0);
        await gone.calls[0]!.succeed();
        expect(await gone.value()).toBe('');
    });
});

describe('上传成功', () => {
    test('按宿主返回的类型插入写法：图片、视频、音频、文件；说明里的方括号要转义', async () => {
        const { editor, host, calls, value, type } = mountUploading('');
        const files = [
            fileOf('合影 [1].png', 'image/png'),
            fileOf('演示.mp4', 'video/mp4'),
            fileOf('录音.m4a', 'audio/mp4'),
            fileOf('报告 [终稿].pdf', 'application/pdf'),
        ];
        for (const [index, file] of files.entries()) {
            editor.exec('upload', { files: [file] });
            await calls[index]!.succeed();
            // 光标在刚插入的写法后面：另起一行再传下一个
            type('\n');
        }
        expect(await value()).toBe(
            [
                '![合影 \\[1\\]](sn-attachment:att-1)',
                '![演示](sn-attachment:att-2#video)',
                '![录音](sn-attachment:att-3#audio)',
                '[报告 \\[终稿\\].pdf](sn-attachment:att-4)',
                '',
            ].join('\n'),
        );
        expect(host.onDirty).toHaveBeenCalled();
        // 保存时提交的附件引用就是这四个
        expect((await editor.getDocument()).attachmentIds).toEqual(['att-1', 'att-2', 'att-3', 'att-4']);
    });

    test('文件名、类型以宿主返回的为准；宿主返回的 id 不像附件 id 时按失败处理', async () => {
        const { editor, calls, value, placeholders } = mountUploading('');
        editor.exec('upload', { files: [png('本地名.png'), png('坏的.png')] });
        await calls[0]!.succeed({ id: 'srv_1', name: '服务端改过的名字.zip', kind: 'file' });
        await calls[1]!.succeed({ id: 'a b' });
        expect(await value()).toBe('[服务端改过的名字.zip](sn-attachment:srv_1)');
        expect(placeholders()).toHaveLength(0);
    });

    test('光标没动过：插入之后光标在写法后面；光标已经移到别处：光标不动', async () => {
        const stay = mountUploading('前后');
        stay.cursor(1);
        stay.editor.exec('upload', { files: [png()] });
        await stay.calls[0]!.succeed();
        stay.type('！');
        expect(await stay.value()).toBe('前![照片](sn-attachment:att-1)！后');

        const moved = mountUploading('前后');
        moved.cursor(1);
        moved.editor.exec('upload', { files: [png()] });
        moved.cursor(2);
        await moved.calls[0]!.succeed();
        moved.type('！');
        expect(await moved.value()).toBe('前![照片](sn-attachment:att-1)后！');
    });

    test('选中了内容时不替换它，插在选区后面', async () => {
        const { editor, calls, value, view } = mountUploading('选中这几个字');
        view().dispatch({ selection: EditorSelection.range(0, 2) });
        editor.exec('upload', { files: [png()] });
        await calls[0]!.succeed();
        expect(await value()).toBe('选中![照片](sn-attachment:att-1)这几个字');
    });

    test('\\r\\n 的文档里插入之后，原有的内容和换行不变', async () => {
        const { editor, calls, value, cursor } = mountUploading('第一行\r\n第二行');
        // 文档里的位置把一个换行算作一个字符：这是第二行的行首
        cursor(4);
        editor.exec('upload', { files: [png()] });
        await calls[0]!.succeed();
        expect(await value()).toBe('第一行\r\n![照片](sn-attachment:att-1)第二行');
    });

    test('插入可以撤销', async () => {
        const { editor, calls, value } = mountUploading('前后');
        editor.exec('upload', { files: [png()] });
        await calls[0]!.succeed();
        expect(await value()).toBe('![照片](sn-attachment:att-1)前后');
        expect(editor.exec('undo')).toBe(true);
        expect(await value()).toBe('前后');
    });
});

describe('上传失败、换文档、销毁', () => {
    test('失败时只去掉占位：源码不变，不通知宿主（原因由宿主在 uploadAttachment 里自己告诉用户）', async () => {
        const { editor, host, calls, placeholders, value } = mountUploading('前后');
        editor.exec('upload', { files: [png()] });
        expect(placeholders()).toHaveLength(1);
        await calls[0]!.fail();
        expect(placeholders()).toHaveLength(0);
        expect(await value()).toBe('前后');
        expect(host.onNotice).not.toHaveBeenCalled();
        expect(host.onDirty).not.toHaveBeenCalled();
    });

    test('宿主的 uploadAttachment 同步抛错也按失败处理', async () => {
        const uploadAttachment = vi.fn(() => {
            throw new Error('配额已满');
        });
        const { editor, host, placeholders } = mount('', { uploadAttachment });
        editor.setCapabilities({ attachments: true });
        expect(editor.exec('upload', { files: [png()] })).toBe(true);
        await settle();
        expect(placeholders()).toHaveLength(0);
        expect(host.onNotice).not.toHaveBeenCalled();
    });

    test('上传期间换了文档：结果丢弃，不插入新文档', async () => {
        const { editor, host, calls, placeholders, value, view } = mountUploading('第一篇');
        editor.exec('upload', { files: [png('a.png'), png('b.png')] });
        // 换文档时上一篇的视图被销毁。销毁之后的视图不能再用，上传的结果回来时不应该再去动它
        const abandoned = vi.spyOn(view(), 'dispatch');
        editor.setDocument({ format: 'markdown', markdown: '第二篇' });
        expect(placeholders()).toHaveLength(0);
        await calls[0]!.succeed();
        await calls[1]!.fail();
        expect(abandoned).not.toHaveBeenCalled();
        expect(await value()).toBe('第二篇');
        expect(host.onDirty).not.toHaveBeenCalled();
    });

    test('上传期间编辑器销毁：结果丢弃，不报错', async () => {
        const { editor, calls, view } = mountUploading('');
        editor.exec('upload', { files: [png('a.png'), png('b.png')] });
        const abandoned = vi.spyOn(view(), 'dispatch');
        editor.destroy();
        calls[0]!.progress(0.5);
        await calls[0]!.succeed();
        await calls[1]!.fail();
        expect(abandoned).not.toHaveBeenCalled();
        await expect(editor.getDocument()).rejects.toThrow();
    });
});

describe('多个文件', () => {
    test('各自独立上传、各有占位；不管谁先传完，最后的顺序是选中文件时的顺序', async () => {
        const { editor, calls, placeholders, value, cursor } = mountUploading('前后');
        cursor(1);
        editor.exec('upload', { files: [png('a.png'), png('b.png'), png('c.png')] });
        const names = () => placeholders().map((el) => el.querySelector('.sn-upload-name')!.textContent);
        expect(names()).toEqual(['a.png', 'b.png', 'c.png']);
        await calls[1]!.succeed();
        expect(await value()).toBe('前![b](sn-attachment:att-2)后');
        expect(names()).toEqual(['a.png', 'c.png']);
        await calls[2]!.succeed();
        await calls[0]!.succeed();
        expect(await value()).toBe('前![a](sn-attachment:att-1)![b](sn-attachment:att-2)![c](sn-attachment:att-3)后');
    });

    test('其中一个失败不影响其它的', async () => {
        const { editor, host, calls, placeholders, value } = mountUploading('');
        editor.exec('upload', { files: [png('a.png'), png('b.png'), png('c.png')] });
        await calls[0]!.succeed();
        await calls[1]!.fail();
        expect(placeholders()).toHaveLength(1);
        await calls[2]!.succeed();
        expect(await value()).toBe('![a](sn-attachment:att-1)![c](sn-attachment:att-3)');
        expect(host.onNotice).not.toHaveBeenCalled();
    });
});

describe('粘贴和拖入文件', () => {
    test('粘贴文件：走同一条上传路径，插在光标处', async () => {
        const { root, calls, uploadAttachment, value, cursor } = mountUploading('前后');
        cursor(1);
        const file = png();
        const event = pasteEvent([file]);
        root.querySelector('.cm-content')!.dispatchEvent(event);
        expect(event.defaultPrevented).toBe(true);
        expect(uploadAttachment.mock.calls.map(([uploaded]) => uploaded)).toEqual([file]);
        await calls[0]!.succeed();
        expect(await value()).toBe('前![照片](sn-attachment:att-1)后');
    });

    test('剪贴板里同时有文字和文件：按文字处理，不上传', () => {
        const { root, uploadAttachment } = mountUploading('');
        root.querySelector('.cm-content')!.dispatchEvent(pasteEvent([png()], { 'text/plain': '一段文字' }));
        expect(uploadAttachment).not.toHaveBeenCalled();
    });

    test('拖入文件：插在放下的位置，不是光标的位置；光标也移到那里', async () => {
        const { root, calls, uploadAttachment, value, view, cursor, type } = mountUploading('第一行\n第二行');
        cursor(7);
        // jsdom 不做布局，放下的位置由这里指定：第一行的「第一」和「行」之间
        vi.spyOn(view(), 'posAtCoords').mockReturnValue(2);
        const file = png();
        const event = dropEvent([file]);
        root.querySelector('.cm-content')!.dispatchEvent(event);
        expect(event.defaultPrevented).toBe(true);
        expect(uploadAttachment.mock.calls.map(([uploaded]) => uploaded)).toEqual([file]);
        expect(view().state.selection.main.head).toBe(2);
        await calls[0]!.succeed();
        expect(await value()).toBe('第一![照片](sn-attachment:att-1)行\n第二行');
        // 放下之后接着打字，就是接在拖进来的内容后面
        type('字');
        expect(await value()).toBe('第一![照片](sn-attachment:att-1)字行\n第二行');
    });

    test('拖入文件但不能上传：请宿主提示，光标不动，源码不变', async () => {
        const { root, host, editor, view, value, cursor } = mount('第一行\n第二行');
        cursor(7);
        vi.spyOn(view(), 'posAtCoords').mockReturnValue(2);
        root.querySelector('.cm-content')!.dispatchEvent(dropEvent([png()]));
        expect(host.onNotice).toHaveBeenLastCalledWith('attachments-disabled');
        editor.setCapabilities({ attachments: true });
        root.querySelector('.cm-content')!.dispatchEvent(dropEvent([png()]));
        expect(host.onNotice).toHaveBeenLastCalledWith('upload-unavailable');
        expect(view().state.selection.main.head).toBe(7);
        expect(await value()).toBe('第一行\n第二行');
    });

    test('只读时粘贴或拖入文件：不上传也不提示', () => {
        const { root, editor, host, uploadAttachment } = mountUploading('文字');
        editor.setDocument({ format: 'markdown', markdown: '文字' }, { editable: false });
        root.querySelector('.cm-content')!.dispatchEvent(pasteEvent([png()]));
        const drop = dropEvent([png()]);
        root.querySelector('.cm-content')!.dispatchEvent(drop);
        expect(uploadAttachment).not.toHaveBeenCalled();
        expect(host.onNotice).not.toHaveBeenCalled();
        // 文件没有被浏览器当成要打开的东西
        expect(drop.defaultPrevented).toBe(true);
    });
});

describe('预览里的附件', () => {
    const source = [
        '![图](sn-attachment:img-1)',
        '![视频](sn-attachment:vid-1#video)',
        '![音频](sn-attachment:aud-1#audio)',
        '[报告.pdf](sn-attachment:file-1)',
    ].join('\n\n');

    test('实例没有启用附件：源码里已有的附件引用显示「附件不可用」，不向宿主要地址，文件卡片点了没有反应', async () => {
        const resolveAttachment = vi.fn();
        const openAttachment = vi.fn();
        const { root, editor } = mount(source, { resolveAttachment, openAttachment });
        editor.setView('preview');
        await editor.whenPreviewReady();
        const preview = root.querySelector('.sn-md-preview')!;
        expect(
            [...preview.querySelectorAll('.sn-media')].map((el) => [el.getAttribute('data-type'), el.textContent]),
        ).toEqual([
            ['image', '附件不可用'],
            ['video', '附件不可用'],
            ['audio', '附件不可用'],
        ]);
        expect(preview.querySelector('.sn-file')!.textContent).toBe('报告.pdf附件不可用');
        preview.querySelector<HTMLElement>('.sn-file')!.click();
        expect(resolveAttachment).not.toHaveBeenCalled();
        expect(openAttachment).not.toHaveBeenCalled();
        // 附件引用照常提交，不因为显示不了而丢掉
        expect((await editor.getDocument()).attachmentIds).toEqual(['img-1', 'vid-1', 'aud-1', 'file-1']);
    });

    test('启用之后显示附件；点击文件卡片交给宿主打开', async () => {
        const resolveAttachment = vi.fn(async (id: string) => ({
            url: `blob:https://note.example.com/${id}`,
            release() {},
        }));
        const openAttachment = vi.fn();
        const { root, editor } = mount(source, { resolveAttachment, openAttachment });
        editor.setView('preview');
        await editor.whenPreviewReady();
        editor.setCapabilities({ attachments: true });
        const preview = root.querySelector('.sn-md-preview')!;
        await vi.waitFor(() => expect(preview.querySelector('audio')).not.toBeNull());
        expect(preview.querySelector('img')!.getAttribute('src')).toBe('blob:https://note.example.com/img-1');
        expect(preview.querySelector('video')!.getAttribute('src')).toBe('blob:https://note.example.com/vid-1');
        preview.querySelector<HTMLElement>('.sn-file')!.click();
        expect(openAttachment.mock.calls).toEqual([['file-1']]);
    });

    test('上传成功之后预览里显示刚传的附件', async () => {
        const uploader = fakeUploader();
        const resolveAttachment = vi.fn(async (id: string) => ({
            url: `blob:https://note.example.com/${id}`,
            release() {},
        }));
        const { root, editor } = mount('# 标题\n\n', {
            uploadAttachment: uploader.uploadAttachment,
            resolveAttachment,
        });
        editor.setCapabilities({ attachments: true });
        editor.setView('split');
        const view = EditorView.findFromDOM(root.querySelector<HTMLElement>('.cm-editor')!)!;
        view.dispatch({ selection: EditorSelection.cursor(view.state.doc.length) });
        editor.exec('upload', { files: [png()] });
        await editor.whenPreviewReady();
        // 上传期间预览里没有它：占位只在源码那一侧
        expect(root.querySelector('.sn-md-preview .sn-media')).toBeNull();
        await uploader.calls[0]!.succeed();
        await editor.whenPreviewReady();
        await vi.waitFor(() => expect(root.querySelector('.sn-md-preview img')).not.toBeNull());
        expect(root.querySelector('.sn-md-preview img')!.getAttribute('alt')).toBe('照片');
        expect(resolveAttachment).toHaveBeenCalledWith('att-1');
    });
});
