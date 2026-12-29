// @securenote/editor/convert：转换器与 schema 校验（docs/13-editor-spec.md 第 3、5、10.4 节）。
//
// 文档 → Markdown、文档 → 摘要、Markdown → 文档、提取附件引用、判断文档能否被本版本编辑。
// 这个入口会引入 Tiptap 的 schema 和 marked（不含编辑器界面），不碰 DOM，Worker 和 Node 里都能用。
//
// 派生的 Markdown 只能用这里的 docToMarkdown 生成。不要用编辑器实例自带的「取 Markdown」方法：
// 它用的是内部的转换器，这里的自写规则（转义、强调边界、附件地址）对它不生效。
import type { JSONContent } from '@tiptap/core';
import type { Schema } from '@tiptap/pm/model';

import { ATTACHMENT_PREFIX, attachmentIdsFromDoc } from '../core/attachments';
import { EDITOR_SCHEMA_VERSION, EXCERPT_MAX_LENGTH } from '../core/constants';
import { docToExcerpt } from '../core/excerpt';
import { TEXT } from '../core/strings';
import type { DocNode } from '../core/types';
import { getShared, normalizeNode, parseMarkdown, type ParsedDoc } from './manager';

export { attachmentIdsFromDoc } from '../core/attachments';
export { docToExcerpt } from '../core/excerpt';
export { analyzeBlocks, createBlockParser, createOutlineReader, type OutlineEntry, type ParsedBlock } from './blocks';
export { type ComposedNote, type ComposeInput, composeNote } from './compose';
export type { ParsedDoc } from './manager';

/** schema v1 的 ProseMirror schema */
export function getEditorSchema(): Schema {
    return getShared().schema;
}

/** 文档 → Markdown（规范第 5、5.0 节的映射）。文档必须符合 schema */
export function docToMarkdown(doc: DocNode): string {
    return getShared().manager.serialize(doc as JSONContent);
}

/**
 * Markdown → 文档（导入、类型转换、粘贴用）。永不抛错，结果一定符合 schema。
 * 原始 HTML 一律当文字，只放行 <u> <mark> <sup> <sub> <br>；链接和图片的地址在解析阶段就过滤。
 */
export function markdownToDoc(markdown: string): ParsedDoc {
    const { manager, schema } = getShared();
    return parseMarkdown(manager, schema, markdown.replace(/\r\n?/g, '\n'));
}

/** Markdown 源码 → 摘要。只解析开头的一段，不够长再多取一些 */
export function markdownToExcerpt(markdown: string, max = EXCERPT_MAX_LENGTH): string {
    for (let size = 8 * 1024; ; size *= 4) {
        if (size >= markdown.length) return docToExcerpt(markdownToDoc(markdown).doc, max);
        // 在空行处截断，不把一个块从中间切开
        const cut = markdown.indexOf('\n\n', size);
        if (cut < 0) return docToExcerpt(markdownToDoc(markdown).doc, max);
        const excerpt = docToExcerpt(markdownToDoc(markdown.slice(0, cut)).doc, max);
        if (Array.from(excerpt).length >= max) return excerpt;
    }
}

/**
 * Markdown 源码引用的附件 id：去重，按出现顺序（规范 10.5）。
 * 以解析结果为准：预览里会显示成附件的才算引用，代码块里出现的 sn-attachment: 字样不算。
 */
export function attachmentIdsFromMarkdown(markdown: string): string[] {
    if (!markdown.includes(ATTACHMENT_PREFIX)) return [];
    return attachmentIdsFromDoc(markdownToDoc(markdown).doc);
}

export type DocumentCheck =
    /** 可以编辑。doc 是补全了默认属性的文档 */
    { editable: true; doc: DocNode } | { editable: false; reason: 'newer' | 'invalid'; message: string };

/**
 * 这篇文档能否被本版本的编辑器编辑（规范第 3 节）。
 * 版本过高或内容不符合 schema 时只能只读打开：旧编辑器会把不认识的节点直接丢掉，
 * 用户再一保存，这些内容就永久丢失了。
 */
export function checkDocument(doc: unknown, schemaVersion: number = EDITOR_SCHEMA_VERSION): DocumentCheck {
    if (schemaVersion > EDITOR_SCHEMA_VERSION) {
        return { editable: false, reason: 'newer', message: TEXT.readOnly.newer };
    }
    try {
        const normalized = normalizeNode(getShared().schema, doc as JSONContent);
        if (normalized.type !== 'doc') throw new Error('The top-level node is not doc');
        return { editable: true, doc: normalized };
    } catch (error) {
        return { editable: false, reason: 'invalid', message: String((error as Error)?.message ?? error) };
    }
}
