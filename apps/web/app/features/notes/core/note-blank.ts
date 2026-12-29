// 一篇笔记算不算「空的」：新建之后标题和正文都空着离开，就不留下这篇笔记（2026-12-12 定的，docs/14-web-client.md 第 5.2 节）。
// 只看字面上有没有东西，不猜用户的意图：只有空格、换行的算空；一个空的标题行、一条分隔线、一张图片都算写了东西。
import type { NoteDocument } from './note-session';

/** 标题是空的（只有空白也算） */
export const isBlankTitle = (title: string): boolean => title.trim() === '';

/**
 * 正文是空的。两种笔记都看导出的 Markdown：富文本只有一个空段落时它是空串，
 * 分隔线、表格、公式、图片、待办都会写出字来；另外有附件引用的不算空
 */
export const isBlankDocument = (document: Pick<NoteDocument, 'markdown' | 'attachmentIds'>): boolean =>
    document.markdown.trim() === '' && (document.attachmentIds?.length ?? 0) === 0;
