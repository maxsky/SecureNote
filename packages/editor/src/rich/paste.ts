// 粘贴与拖入（docs/13-editor-spec.md 第 7 节）。
//
// 粘贴 HTML 不需要在这里处理：ProseMirror 用 schema 的规则解析剪贴板里的 HTML，
// schema 里没有的节点和标记、脚本、样式、事件属性本来就进不来。这里只管另外两件事：
// 文件（上传成附件，见 upload.ts）和「像 Markdown 的纯文本」。
import type { Editor } from '@tiptap/core';

import { markdownToDoc } from '../convert';
import type { UploadContext } from '../core/upload';
import { dropFiles, uploadFiles } from './upload';

/** 行首的块语法：标题、列表、任务、引用、围栏、公式块、表格的分隔行、分隔线 */
const BLOCK_SYNTAX =
    /^ {0,3}(#{1,6} \S|[-*+] (\[[ xX]\] )?\S|\d{1,9}[.)] \S|> ?\S|```|~~~|\$\$\s*$|\|?[ :-]*-[ :|-]*\|[ :|-]*$|(-{3,}|\*{3,}|_{3,})\s*$)/m;
/** 行内语法：粗体、删除线、行内代码、链接和图片 */
const INLINE_SYNTAX = /\*\*[^*\n]+\*\*|__[^_\n]+__|~~[^~\n]+~~|`[^`\n]+`|!?\[[^\]\n]*\]\([^)\s]+[^)\n]*\)/;

/** 这段纯文本像不像 Markdown。宁可少认：认错了会把用户的原文改样子 */
export function looksLikeMarkdown(text: string): boolean {
    return BLOCK_SYNTAX.test(text) || INLINE_SYNTAX.test(text);
}

/** 粘贴或拖入的文件要上传成附件，所以需要的就是「能不能上传」那一套 */
export type PasteContext = UploadContext;

export function handlePaste(editor: Editor, context: PasteContext, event: ClipboardEvent): boolean {
    const data = event.clipboardData;
    if (!data) return false;
    const html = data.getData('text/html');
    // 从办公软件复制时剪贴板里同时有 HTML 和一张截图，那种情况按 HTML 处理
    if (data.files.length > 0 && !html) {
        // 不能上传时 uploadFiles 已经请宿主提示过了。无论如何这次粘贴都算处理完了，不再往下走
        uploadFiles(editor, context, [...data.files]);
        return true;
    }

    const text = data.getData('text/plain');
    // 代码块里粘贴的就是代码，不解析
    if (html || !text || editor.isActive('codeBlock') || !looksLikeMarkdown(text)) return false;
    const { doc, fallback } = markdownToDoc(text);
    if (fallback || !doc.content?.length) return false;
    // 只有一个段落时插入它的行内内容，不把光标所在的段落拆开
    const only = doc.content.length === 1 ? doc.content[0] : undefined;
    const content = only?.type === 'paragraph' ? (only.content ?? []) : doc.content;
    return editor.commands.insertContent(content);
}

/** moved 为 true 表示这是在编辑器里拖动已有的内容，不是从外面拖进来的 */
export function handleDrop(editor: Editor, context: PasteContext, event: DragEvent, moved = false): boolean {
    const files = moved ? [] : [...(event.dataTransfer?.files ?? [])];
    if (!files.length) return false;
    dropFiles(editor, context, files, event);
    return true;
}
