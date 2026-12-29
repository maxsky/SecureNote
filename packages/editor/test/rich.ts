// 富文本编辑器的测试共用的东西：挂载、构造文档、选中文字。
import { TextSelection } from '@tiptap/pm/state';
import { vi } from 'vitest';

import type { DocNode, EditorHost, NoteEditor, NoticeCode, SelectionState } from '../src';
import { createRichEditor } from '../src/rich';
import { tiptapOf } from './dom';

export const text = (value: string, ...marks: string[]): DocNode => ({
    type: 'text',
    text: value,
    ...(marks.length ? { marks: marks.map((type) => ({ type })) } : {}),
});
export const paragraph = (...content: DocNode[]): DocNode => ({ type: 'paragraph', content });
export const doc = (...content: DocNode[]): DocNode => ({ type: 'doc', content });

let mounted: (() => void)[] = [];

/** 每个用例结束后调用：销毁编辑器，清掉页面上的元素 */
export function cleanupEditors() {
    mounted.forEach((run) => run());
    mounted = [];
}

export function mountRich(initial: DocNode = doc(paragraph()), hostOverrides: Partial<EditorHost> = {}) {
    const root = document.createElement('div');
    document.body.append(root);
    const host = {
        onDirty: vi.fn(),
        onSelectionChange: vi.fn<(state: SelectionState) => void>(),
        onContentError: vi.fn(),
        onNotice: vi.fn<(code: NoticeCode) => void>(),
        onExternalMediaChange: vi.fn(),
        openLink: vi.fn(),
    };
    // 返回的 host 只有这些可以断言的回调；额外的能力（例如解析附件）通过 hostOverrides 传给编辑器
    const editor: NoteEditor = createRichEditor(root, { ...host, ...hostOverrides });
    editor.setDocument({ format: 'rich', doc: initial });
    mounted.push(() => {
        editor.destroy();
        root.remove();
    });
    return { root, host, editor, tiptap: () => tiptapOf(root) };
}

/** 选中文档里的一段文字（按文字内容找第一处） */
export function selectText(tiptap: ReturnType<typeof tiptapOf>, target: string) {
    let from = -1;
    tiptap.state.doc.descendants((node, pos) => {
        const index = node.isText ? (node.text ?? '').indexOf(target) : -1;
        if (index >= 0 && from < 0) from = pos + index;
    });
    if (from < 0) throw new Error(`文档里没有「${target}」`);
    tiptap.view.dispatch(
        tiptap.state.tr.setSelection(TextSelection.create(tiptap.state.doc, from, from + target.length)),
    );
}

export const markdownOf = async (editor: NoteEditor) => (await editor.getDocument()).markdown;

/** 取出富文本笔记的文档 JSON */
export async function docOf(editor: NoteEditor): Promise<DocNode> {
    const result = await editor.getDocument();
    if (result.format !== 'rich') throw new Error('不是富文本笔记');
    return result.doc;
}

export type MountedHost = ReturnType<typeof mountRich>['host'];
