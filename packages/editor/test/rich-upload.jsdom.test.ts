// @vitest-environment jsdom
// 富文本编辑器的附件上传（docs/13-editor-spec.md 第 6、7 节）：upload 命令、粘贴和拖入文件、
// 上传期间的占位、成功后插入的节点、失败和换文档时的处理。
// 真实的拖放坐标、点击文件卡片时的选中在浏览器测试里验证（e2e/rich.spec.ts）。
import { afterEach, beforeAll, describe, expect, test, vi } from 'vitest';

import type { DocNode, NoteEditor, SelectionState } from '../src';
import { stubLayout, typeText } from './dom';
import { type MountedHost, cleanupEditors, doc, docOf, markdownOf, mountRich, paragraph, text } from './rich';
import { dropEvent, fakeUploader, fileOf, pasteEvent, settle } from './upload';

vi.mock('../src/viewer/lazy', () => ({
    renderMath: async () => ({ ok: true, error: null }),
    renderDiagram: async () => ({ ok: true, error: null }),
    setRenderTheme: () => {},
}));

beforeAll(stubLayout);
afterEach(cleanupEditors);

const png = (name = '照片.png') => fileOf(name, 'image/png');

/** 挂载一个启用了附件、宿主能上传的编辑器 */
function mountUploading(initial: DocNode = doc(paragraph())) {
    const uploader = fakeUploader();
    const mounted = mountRich(initial, { uploadAttachment: uploader.uploadAttachment });
    mounted.editor.setCapabilities({ attachments: true });
    const placeholders = () => [...mounted.root.querySelectorAll<HTMLElement>('.ProseMirror .sn-upload')];
    return { ...mounted, ...uploader, placeholders };
}

/** 文档的顶层：段落写成 p(文字)，附件节点写成 类型(附件 id) */
async function outline(editor: NoteEditor): Promise<string[]> {
    const describeNode = (node: DocNode): string => {
        if (node.attrs?.attachmentId) return `${node.type}(${node.attrs.attachmentId})`;
        const inner = (node.content ?? []).map((child) => (child.type === 'text' ? child.text : describeNode(child)));
        return `${node.type === 'paragraph' ? 'p' : node.type}(${inner.join(node.type === 'paragraph' ? '' : ', ')})`;
    };
    return ((await docOf(editor)).content ?? []).map(describeNode);
}

const lastState = async (host: MountedHost): Promise<SelectionState> => {
    await Promise.resolve();
    return host.onSelectionChange.mock.calls.at(-1)![0];
};

describe('能不能上传', () => {
    test('can.upload：可编辑、实例启用了附件、宿主提供了 uploadAttachment，三个条件都满足才为真', async () => {
        // 启用了附件，但宿主没有上传接口
        const without = mountRich();
        without.editor.setCapabilities({ attachments: true });
        expect((await lastState(without.host)).can.upload).toBe(false);

        // 宿主有上传接口，但实例没有启用附件
        const { uploadAttachment } = fakeUploader();
        const { editor, host } = mountRich(doc(paragraph()), { uploadAttachment });
        expect((await lastState(host)).can.upload).toBe(false);
        // 启用之后变成可以上传，并且通知了宿主（工具栏要跟着更新）
        editor.setCapabilities({ attachments: true });
        expect((await lastState(host)).can.upload).toBe(true);
        // 只读
        editor.setDocument({ format: 'rich', doc: doc(paragraph()) }, { editable: false });
        expect((await lastState(host)).can.upload).toBe(false);
    });

    test('upload 命令：条件不满足时请宿主提示原因，不上传', () => {
        const { uploadAttachment } = fakeUploader();
        const { editor, host } = mountRich(doc(paragraph()), { uploadAttachment });
        expect(editor.exec('upload', { files: [png()] })).toBe(false);
        expect(host.onNotice.mock.calls).toEqual([['attachments-disabled']]);
        expect(uploadAttachment).not.toHaveBeenCalled();

        const without = mountRich();
        without.editor.setCapabilities({ attachments: true });
        expect(without.editor.exec('upload', { files: [png()] })).toBe(false);
        expect(without.host.onNotice.mock.calls).toEqual([['upload-unavailable']]);
    });

    test('upload 命令：能上传时每个文件各调用一次宿主的 uploadAttachment；没有文件、只读时不执行也不提示', () => {
        const { editor, host, uploadAttachment, placeholders } = mountUploading();
        const files = [png('a.png'), png('b.png')];
        expect(editor.exec('upload', { files })).toBe(true);
        expect(uploadAttachment.mock.calls.map(([file]) => file)).toEqual(files);
        expect(placeholders()).toHaveLength(2);

        expect(editor.exec('upload', { files: [] })).toBe(false);
        expect(editor.exec('upload')).toBe(false);
        editor.setDocument({ format: 'rich', doc: doc(paragraph()) }, { editable: false });
        expect(editor.exec('upload', { files })).toBe(false);
        expect(uploadAttachment).toHaveBeenCalledTimes(2);
        expect(host.onNotice).not.toHaveBeenCalled();
    });

    test('image、video、audio 命令仍然只插入外部地址；没带地址时的提示与 upload 命令一致', () => {
        const { editor, host } = mountRich();
        for (const command of ['image', 'video', 'audio'] as const) {
            expect(editor.exec(command)).toBe(false);
            expect(host.onNotice).toHaveBeenLastCalledWith('attachments-disabled');
        }
        editor.setCapabilities({ attachments: true });
        expect(editor.exec('video')).toBe(false);
        expect(host.onNotice).toHaveBeenLastCalledWith('upload-unavailable');

        // 能上传时没有可提示的：这三个命令不负责上传，什么都不做
        const ready = mountUploading();
        expect(ready.editor.exec('image')).toBe(false);
        expect(ready.host.onNotice).not.toHaveBeenCalled();
        expect(ready.uploadAttachment).not.toHaveBeenCalled();
    });
});

describe('上传期间的占位', () => {
    test('显示文件名和进度；占位不进入文档，不算改动', async () => {
        const { editor, host, calls, placeholders } = mountUploading(doc(paragraph(text('前后'))));
        expect(editor.exec('upload', { files: [png()] })).toBe(true);
        const [placeholder] = placeholders();
        expect(placeholder!.querySelector('.sn-upload-name')!.textContent).toBe('照片.png');
        expect(placeholder!.querySelector('.sn-upload-progress')!.textContent).toBe('正在上传 0%');
        calls[0]!.progress(0.42);
        expect(placeholder!.querySelector('.sn-upload-progress')!.textContent).toBe('正在上传 42%');
        // 超出范围的进度收到 0–1 之间，不是数的不理会
        calls[0]!.progress(7);
        expect(placeholder!.querySelector('.sn-upload-progress')!.textContent).toBe('正在上传 100%');
        calls[0]!.progress(Number.NaN);
        expect(placeholder!.querySelector('.sn-upload-progress')!.textContent).toBe('正在上传 100%');
        // 进度更新的是同一个元素，没有重画
        expect(placeholders()[0]).toBe(placeholder);

        const result = await editor.getDocument();
        expect(result).toMatchObject({ doc: doc(paragraph(text('前后'))), markdown: '前后', attachmentIds: [] });
        expect(host.onDirty).not.toHaveBeenCalled();
        // 占位也不进撤销记录
        expect(editor.exec('undo')).toBe(false);
    });

    test('占位的位置随输入移动：在它前面打字，内容仍然插在原来那两个字之间', async () => {
        const { editor, tiptap, calls, placeholders } = mountUploading(doc(paragraph(text('前后'))));
        tiptap().commands.setTextSelection(2);
        editor.exec('upload', { files: [png()] });
        const paragraphText = () => tiptap().view.dom.querySelector('p')!.textContent;
        expect(paragraphText()).toBe('前照片.png正在上传 0%后');
        tiptap().commands.setTextSelection(1);
        typeText(tiptap(), '新的');
        expect(paragraphText()).toBe('新的前照片.png正在上传 0%后');
        expect(placeholders()).toHaveLength(1);
        await calls[0]!.succeed();
        expect(await outline(editor)).toEqual(['p(新的前)', 'image(att-1)', 'p(后)']);
        expect(placeholders()).toHaveLength(0);
    });

    test('光标停在占位那里接着打字：打的字在占位后面，也就在插入的内容后面', async () => {
        const { editor, tiptap, calls } = mountUploading(doc(paragraph(text('前后'))));
        tiptap().commands.setTextSelection(2);
        editor.exec('upload', { files: [png()] });
        typeText(tiptap(), '字');
        expect(tiptap().view.dom.querySelector('p')!.textContent).toBe('前照片.png正在上传 0%字后');
        await calls[0]!.succeed();
        expect(await outline(editor)).toEqual(['p(前)', 'image(att-1)', 'p(字后)']);
    });

    test('删掉占位前面的字不会把占位带走；占位所在的内容整段删掉时，上传的结果丢弃', async () => {
        const kept = mountUploading(doc(paragraph(text('前后'))));
        kept.tiptap().commands.setTextSelection(2);
        kept.editor.exec('upload', { files: [png()] });
        kept.tiptap().commands.deleteRange({ from: 1, to: 2 });
        expect(kept.placeholders()).toHaveLength(1);
        await kept.calls[0]!.succeed();
        expect(await outline(kept.editor)).toEqual(['image(att-1)', 'p(后)']);

        const gone = mountUploading(doc(paragraph(text('前后'))));
        gone.tiptap().commands.setTextSelection(2);
        gone.editor.exec('upload', { files: [png()] });
        gone.tiptap().commands.deleteRange({ from: 1, to: 3 });
        expect(gone.placeholders()).toHaveLength(0);
        await gone.calls[0]!.succeed();
        expect(await outline(gone.editor)).toEqual(['p()']);
    });
});

describe('上传成功', () => {
    test('按宿主返回的类型插入节点：图片、视频、音频、文件', async () => {
        const { editor, host, calls } = mountUploading();
        editor.exec('upload', {
            files: [
                fileOf('合影 [1].png', 'image/png'),
                fileOf('演示.mp4', 'video/mp4'),
                fileOf('录音.m4a', 'audio/mp4'),
                fileOf('报告.pdf', 'application/pdf', '12345'),
            ],
        });
        for (const call of calls) await call.succeed();
        const content = (await docOf(editor)).content!;
        expect(content.slice(0, 4)).toEqual([
            // 图片的说明、视频和音频的标题：文件名去掉扩展名
            { type: 'image', attrs: { attachmentId: 'att-1', src: null, alt: '合影 [1]', width: null } },
            { type: 'video', attrs: { attachmentId: 'att-2', src: null, title: '演示' } },
            { type: 'audio', attrs: { attachmentId: 'att-3', src: null, title: '录音' } },
            { type: 'file', attrs: { attachmentId: 'att-4', name: '报告.pdf', size: 5 } },
        ]);
        const result = await editor.getDocument();
        expect(result.markdown).toBe(
            [
                '![合影 \\[1\\]](sn-attachment:att-1)',
                '![演示](sn-attachment:att-2#video)',
                '![录音](sn-attachment:att-3#audio)',
                '[报告.pdf](sn-attachment:att-4)',
            ].join('\n\n'),
        );
        expect(result.attachmentIds).toEqual(['att-1', 'att-2', 'att-3', 'att-4']);
        expect(host.onDirty).toHaveBeenCalledTimes(4);
    });

    test('文件名、大小、类型以宿主返回的为准；宿主没给全时用文件自己的', async () => {
        const { editor, calls } = mountUploading();
        editor.exec('upload', { files: [png('本地名.png'), fileOf('数据.bin', '', '123')] });
        await calls[0]!.succeed({ id: 'srv_1', name: '服务端改过的名字.png', kind: 'file', size: 2048 });
        await calls[1]!.succeed({ name: '', size: Number.NaN, kind: 'other' as never });
        expect((await docOf(editor)).content!.slice(0, 2)).toEqual([
            { type: 'file', attrs: { attachmentId: 'srv_1', name: '服务端改过的名字.png', size: 2048 } },
            { type: 'file', attrs: { attachmentId: 'att-2', name: '数据.bin', size: 3 } },
        ]);
    });

    test('宿主返回的 id 不像附件 id：按失败处理，不插入', async () => {
        const { editor, host, calls, placeholders } = mountUploading();
        editor.exec('upload', { files: [png()] });
        await calls[0]!.succeed({ id: '../../etc/passwd' });
        expect(placeholders()).toHaveLength(0);
        expect(await outline(editor)).toEqual(['p()']);
        expect(host.onDirty).not.toHaveBeenCalled();
    });

    test('光标没动过：插入之后光标在内容后面，可以接着打字；后面没有段落时补一个', async () => {
        const empty = mountUploading();
        empty.editor.exec('upload', { files: [png()] });
        await empty.calls[0]!.succeed();
        typeText(empty.tiptap(), '接着写');
        expect(await outline(empty.editor)).toEqual(['image(att-1)', 'p(接着写)']);

        const end = mountUploading(doc(paragraph(text('一段话'))));
        end.tiptap().commands.focus('end');
        end.editor.exec('upload', { files: [png()] });
        await end.calls[0]!.succeed();
        expect(await outline(end.editor)).toEqual(['p(一段话)', 'image(att-1)', 'p()']);
        typeText(end.tiptap(), '接着写');
        expect(await outline(end.editor)).toEqual(['p(一段话)', 'image(att-1)', 'p(接着写)']);
    });

    test('光标已经移到别处：内容插在占位那里，光标不动，也不多补段落', async () => {
        const { editor, tiptap, calls } = mountUploading(doc(paragraph(text('第一段')), paragraph(text('第二段'))));
        tiptap().commands.setTextSelection(4);
        editor.exec('upload', { files: [png()] });
        // 光标移到第二段的末尾
        tiptap().commands.focus('end');
        await calls[0]!.succeed();
        typeText(tiptap(), '！');
        expect(await outline(editor)).toEqual(['p(第一段)', 'image(att-1)', 'p(第二段！)']);
    });

    test('选中了内容时不替换它，插在选区后面', async () => {
        const { editor, tiptap, calls } = mountUploading(doc(paragraph(text('选中这几个字'))));
        tiptap().commands.setTextSelection({ from: 1, to: 3 });
        editor.exec('upload', { files: [png()] });
        await calls[0]!.succeed();
        expect(await outline(editor)).toEqual(['p(选中)', 'image(att-1)', 'p(这几个字)']);
    });

    test('列表项必须以段落开头：在列表项的段首上传时，内容放在这一段后面', async () => {
        const list: DocNode = { type: 'bulletList', content: [{ type: 'listItem', content: [paragraph(text('项'))] }] };
        const { editor, tiptap, calls } = mountUploading(doc(list));
        tiptap().commands.setTextSelection(3);
        editor.exec('upload', { files: [png()] });
        await calls[0]!.succeed();
        expect(await outline(editor)).toEqual(['bulletList(listItem(p(项), image(att-1), p()))']);
    });

    test('插入可以撤销', async () => {
        const { editor, calls } = mountUploading(doc(paragraph(text('前后'))));
        editor.exec('upload', { files: [png()] });
        await calls[0]!.succeed();
        // 刚打开时光标在文档开头
        expect(await outline(editor)).toEqual(['image(att-1)', 'p(前后)']);
        expect(editor.exec('undo')).toBe(true);
        expect(await outline(editor)).toEqual(['p(前后)']);
    });
});

describe('上传失败、换文档、销毁', () => {
    test('失败时只去掉占位：文档不变，不通知宿主（原因由宿主在 uploadAttachment 里自己告诉用户）', async () => {
        const { editor, host, calls, placeholders } = mountUploading(doc(paragraph(text('前后'))));
        editor.exec('upload', { files: [png()] });
        expect(placeholders()).toHaveLength(1);
        await calls[0]!.fail();
        expect(placeholders()).toHaveLength(0);
        expect(await outline(editor)).toEqual(['p(前后)']);
        expect(host.onNotice).not.toHaveBeenCalled();
        expect(host.onDirty).not.toHaveBeenCalled();
    });

    test('宿主的 uploadAttachment 同步抛错也按失败处理', async () => {
        const uploadAttachment = vi.fn(() => {
            throw new Error('配额已满');
        });
        const { root, editor, host } = mountRich(doc(paragraph()), { uploadAttachment });
        editor.setCapabilities({ attachments: true });
        expect(editor.exec('upload', { files: [png()] })).toBe(true);
        await settle();
        expect(root.querySelector('.sn-upload')).toBeNull();
        expect(host.onNotice).not.toHaveBeenCalled();
    });

    test('上传期间换了文档：结果丢弃，不插入新文档', async () => {
        const { editor, host, calls, placeholders } = mountUploading(doc(paragraph(text('第一篇'))));
        editor.exec('upload', { files: [png('a.png'), png('b.png')] });
        editor.setDocument({ format: 'rich', doc: doc(paragraph(text('第二篇'))) });
        expect(placeholders()).toHaveLength(0);
        await calls[0]!.succeed();
        await calls[1]!.fail();
        expect(await outline(editor)).toEqual(['p(第二篇)']);
        expect(host.onDirty).not.toHaveBeenCalled();
    });

    test('上传期间编辑器销毁：结果丢弃，不报错', async () => {
        const { editor, calls } = mountUploading();
        editor.exec('upload', { files: [png('a.png'), png('b.png')] });
        editor.destroy();
        calls[0]!.progress(0.5);
        await calls[0]!.succeed();
        await calls[1]!.fail();
        await expect(editor.getDocument()).rejects.toThrow();
    });
});

describe('多个文件', () => {
    test('各自独立上传、各有占位；不管谁先传完，最后的顺序是选中文件时的顺序', async () => {
        const { editor, calls, placeholders } = mountUploading();
        editor.exec('upload', { files: [png('a.png'), png('b.png'), png('c.png')] });
        expect(placeholders().map((el) => el.querySelector('.sn-upload-name')!.textContent)).toEqual([
            'a.png',
            'b.png',
            'c.png',
        ]);
        await calls[1]!.succeed();
        expect(await outline(editor)).toEqual(['image(att-2)', 'p()']);
        expect(placeholders().map((el) => el.querySelector('.sn-upload-name')!.textContent)).toEqual([
            'a.png',
            'c.png',
        ]);
        await calls[2]!.succeed();
        await calls[0]!.succeed();
        expect(await outline(editor)).toEqual(['image(att-1)', 'image(att-2)', 'image(att-3)', 'p()']);
    });

    test('在一段文字中间上传多个：同样按文件的顺序排在分开的两段之间', async () => {
        const { editor, tiptap, calls } = mountUploading(doc(paragraph(text('前后'))));
        tiptap().commands.setTextSelection(2);
        editor.exec('upload', { files: [png('a.png'), png('b.png'), png('c.png')] });
        await calls[2]!.succeed();
        await calls[0]!.succeed();
        await calls[1]!.succeed();
        expect(await outline(editor)).toEqual(['p(前)', 'image(att-1)', 'image(att-2)', 'image(att-3)', 'p(后)']);
    });

    test('其中一个失败不影响其它的', async () => {
        const { editor, host, calls, placeholders } = mountUploading();
        editor.exec('upload', { files: [png('a.png'), png('b.png'), png('c.png')] });
        await calls[0]!.succeed();
        await calls[1]!.fail();
        expect(placeholders()).toHaveLength(1);
        await calls[2]!.succeed();
        expect(await outline(editor)).toEqual(['image(att-1)', 'image(att-3)', 'p()']);
        expect(host.onNotice).not.toHaveBeenCalled();
    });
});

describe('粘贴和拖入文件', () => {
    test('粘贴文件：走同一条上传路径，插在光标处', async () => {
        const { editor, tiptap, calls, uploadAttachment } = mountUploading(doc(paragraph(text('前后'))));
        tiptap().commands.setTextSelection(2);
        const file = png();
        const event = pasteEvent([file]);
        tiptap().view.dom.dispatchEvent(event);
        expect(event.defaultPrevented).toBe(true);
        expect(uploadAttachment.mock.calls.map(([uploaded]) => uploaded)).toEqual([file]);
        await calls[0]!.succeed();
        expect(await outline(editor)).toEqual(['p(前)', 'image(att-1)', 'p(后)']);
    });

    test('粘贴文件但不能上传：请宿主提示，文档不变', async () => {
        const { editor, tiptap, host } = mountRich(doc(paragraph(text('正文'))));
        tiptap().view.dom.dispatchEvent(pasteEvent([png()]));
        expect(host.onNotice).toHaveBeenLastCalledWith('attachments-disabled');
        editor.setCapabilities({ attachments: true });
        tiptap().view.dom.dispatchEvent(pasteEvent([png()]));
        expect(host.onNotice).toHaveBeenLastCalledWith('upload-unavailable');
        expect(await markdownOf(editor)).toBe('正文');
    });

    test('剪贴板里同时有 HTML 和文件（从办公软件复制）：按 HTML 处理，不上传', async () => {
        const { editor, tiptap, uploadAttachment } = mountUploading();
        tiptap().view.dom.dispatchEvent(pasteEvent([png()], { 'text/html': '<p>表格里的文字</p>' }));
        expect(uploadAttachment).not.toHaveBeenCalled();
        expect(await markdownOf(editor)).toBe('表格里的文字');
    });

    test('拖入文件：插在放下的位置，不是光标的位置；光标也移到那里', async () => {
        const { editor, tiptap, calls, uploadAttachment } = mountUploading(
            doc(paragraph(text('第一段')), paragraph(text('第二段'))),
        );
        tiptap().commands.focus('end');
        // jsdom 不做布局，放下的位置由这里指定：第一段的「第一」和「段」之间
        vi.spyOn(tiptap().view, 'posAtCoords').mockReturnValue({ pos: 3, inside: 0, affinity: 0 });
        const file = png();
        const event = dropEvent([file]);
        tiptap().view.dom.dispatchEvent(event);
        expect(event.defaultPrevented).toBe(true);
        expect(uploadAttachment.mock.calls.map(([uploaded]) => uploaded)).toEqual([file]);
        expect(tiptap().state.selection.from).toBe(3);
        await calls[0]!.succeed();
        expect(await outline(editor)).toEqual(['p(第一)', 'image(att-1)', 'p(段)', 'p(第二段)']);
        // 放下之后接着打字，就是接在拖进来的内容后面
        typeText(tiptap(), '字');
        expect(await outline(editor)).toEqual(['p(第一)', 'image(att-1)', 'p(字段)', 'p(第二段)']);
    });

    test('拖入文件但不能上传：请宿主提示，光标不动', () => {
        const { editor, tiptap, host } = mountRich(doc(paragraph(text('第一段')), paragraph(text('第二段'))));
        tiptap().commands.setTextSelection(1);
        vi.spyOn(tiptap().view, 'posAtCoords').mockReturnValue({ pos: 7, inside: 0, affinity: 0 });
        tiptap().view.dom.dispatchEvent(dropEvent([png()]));
        expect(host.onNotice).toHaveBeenLastCalledWith('attachments-disabled');
        editor.setCapabilities({ attachments: true });
        const event = dropEvent([png()]);
        tiptap().view.dom.dispatchEvent(event);
        expect(host.onNotice).toHaveBeenLastCalledWith('upload-unavailable');
        // 文件没有被浏览器当成要打开的东西
        expect(event.defaultPrevented).toBe(true);
        expect(tiptap().state.selection.from).toBe(1);
    });
});

describe('文件卡片', () => {
    const fileDoc = doc({ type: 'file', attrs: { attachmentId: 'file-1', name: '报告.pdf', size: 2048 } });

    test('点击文件卡片交给宿主打开：可编辑和只读时都可以', () => {
        const openAttachment = vi.fn();
        const { root, editor } = mountRich(fileDoc, { openAttachment });
        editor.setCapabilities({ attachments: true });
        root.querySelector<HTMLElement>('.sn-file')!.click();
        expect(openAttachment.mock.calls).toEqual([['file-1']]);
        editor.setDocument({ format: 'rich', doc: fileDoc }, { editable: false });
        root.querySelector<HTMLElement>('.sn-file')!.click();
        expect(openAttachment.mock.calls).toEqual([['file-1'], ['file-1']]);
    });

    test('实例没有启用附件时点了没有反应', () => {
        const openAttachment = vi.fn();
        const { root } = mountRich(fileDoc, { openAttachment });
        expect(root.querySelector('.sn-file')!.textContent).toBe('报告.pdf2.0 KB附件不可用');
        root.querySelector<HTMLElement>('.sn-file')!.click();
        expect(openAttachment).not.toHaveBeenCalled();
    });

    test('上传得到的文件卡片可以直接点开', async () => {
        const openAttachment = vi.fn();
        const uploader = fakeUploader();
        const { root, editor } = mountRich(doc(paragraph()), {
            uploadAttachment: uploader.uploadAttachment,
            openAttachment,
        });
        editor.setCapabilities({ attachments: true });
        editor.exec('upload', { files: [fileOf('报告.pdf', 'application/pdf')] });
        await uploader.calls[0]!.succeed();
        const card = root.querySelector<HTMLElement>('.sn-file')!;
        expect(card.textContent).toBe('报告.pdf1 B');
        card.click();
        expect(openAttachment).toHaveBeenCalledWith('att-1');
    });
});
