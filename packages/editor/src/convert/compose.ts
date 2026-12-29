// 由纯文字和附件拼出一篇笔记的正文（App 接收别的应用分享来的内容，M12 阶段 6，docs/15-mobile-client.md 第 5.10 节）。
//
// 文字按空行分段，段内的换行是硬换行；网址、邮箱变成链接（和在编辑器里粘贴时一样，用 Tiptap 的链接扩展也在用的 linkifyjs
// 识别，只认 http、https、mailto）。附件按顺序排在文字后面，节点和编辑器里插入的一样（rich/upload.ts 的 nodeFor）。
// Markdown 笔记的源码由同一份文档派生（docToMarkdown 的转义规则），文字原样显示，不会被当成 Markdown 语法。
//
// 系统 WebView 用不了的手机上，App 用 Dart 写的简化版拼 Markdown 笔记（apps/mobile/lib/domain/receive/markdown_compose.dart），
// 除了识别链接，输出要和这里一个字都不差：两边的测试读同一份测试向量 packages/shared/vectors/compose-markdown.json。
// 改了这里（或者转义规则、附件的写法、摘要）要一起改那边，再重新生成测试向量（test/compose.test.ts 里写了怎么生成）。
import type { JSONContent } from '@tiptap/core';
import { find } from 'linkifyjs';

import { attachmentIdsFromDoc } from '../core/attachments';
import { EDITOR_SCHEMA_VERSION } from '../core/constants';
import { docToExcerpt } from '../core/excerpt';
import { isAllowedLinkHref } from '../core/media-kind';
import { measureMarkdown, measureRich } from '../core/size';
import type { DocNode, SizeReport, UploadedAttachment } from '../core/types';
import { fileStem } from '../core/upload';
import { getShared, normalizeNode } from './manager';

export interface ComposeInput {
    format: 'rich' | 'markdown';
    /** 纯文字，原样显示 */
    text: string;
    /** 已经准备好的附件（id、文件名、大小、种类），按顺序放在文字后面 */
    attachments?: readonly UploadedAttachment[];
}

export interface ComposedNote {
    format: 'rich' | 'markdown';
    /** 富文本笔记的文档（补全了默认属性）；Markdown 笔记没有 */
    doc?: DocNode;
    /** 富文本笔记派生的 Markdown，或 Markdown 笔记的源码 */
    markdown: string;
    excerpt: string;
    attachmentIds: string[];
    /** 富文本笔记是本编辑器的 schema 版本，Markdown 笔记是 0 */
    schemaVersion: number;
    size: SizeReport;
}

/**
 * linkifyjs 把紧跟在网址后面的中文标点、全角字符也算进网址（「见 https://a.com/x。下一句」），在第一个这样的字符处截断。
 * 网址里的汉字（中文维基的地址）照样保留
 */
const FULLWIDTH = /[\u3000-\u303f\uff00-\uffef]/;

const CLOSING: Record<string, string> = { ')': '(', ']': '[', '}': '{' };

/**
 * 网址里括号要成对：linkifyjs 会把「x)y」「(x」这样不成对的也算进去，写成 Markdown 的 [文字](地址) 之后，
 * 地址里不成对的括号让整个链接失效。从第一个不成对的括号起不算，再去掉末尾的标点
 */
function balanced(value: string): string {
    const open: number[] = [];
    let end = value.length;
    for (let i = 0; i < value.length; i += 1) {
        const char = value[i]!;
        if (char === '(' || char === '[' || char === '{') open.push(i);
        else if (CLOSING[char]) {
            const last = open.at(-1);
            if (last === undefined || value[last] !== CLOSING[char]) {
                end = i;
                break;
            }
            open.pop();
        }
    }
    if (open.length) end = Math.min(end, open[0]!);
    return value.slice(0, end).replace(/[.,:;!?'"]+$/, '');
}

/** 文字里的网址、邮箱拆成带链接标记的文字节点 */
function inline(line: string): DocNode[] {
    const nodes: DocNode[] = [];
    let at = 0;
    for (const link of find(line)) {
        if (!link.isLink || link.start < at) continue;
        const cut = link.value.search(FULLWIDTH);
        const value = balanced(cut < 0 ? link.value : link.value.slice(0, cut));
        // 没写协议的（example.com）href 前面补了 http://，截掉的部分都在末尾
        const href = link.href.slice(0, link.href.length - (link.value.length - value.length));
        // 截到只剩协议（「https://(x」）的不算
        if (!value || /:\/*$/.test(value) || !isAllowedLinkHref(href)) continue;
        if (link.start > at) nodes.push({ type: 'text', text: line.slice(at, link.start) });
        nodes.push({ type: 'text', text: value, marks: [{ type: 'link', attrs: { href } }] });
        at = link.start + value.length;
    }
    if (at < line.length) nodes.push({ type: 'text', text: line.slice(at) });
    return nodes;
}

/** 一段：行与行之间是硬换行。空行（只有空白的行）不会出现在这里 */
function paragraph(lines: string[]): DocNode {
    const content: DocNode[] = [];
    lines.forEach((line, index) => {
        if (index > 0) content.push({ type: 'hardBreak' });
        content.push(...inline(line));
    });
    return content.length ? { type: 'paragraph', content } : { type: 'paragraph' };
}

/**
 * 文字按空行分段。文档里不能有空的文字节点，也不能有控制字符（换行、制表符以外的换成空格）。
 * 每段开头的空格、制表符去掉：四个空格开头的段落在 Markdown 里是代码块，Markdown 笔记会显示成代码
 */
function paragraphs(text: string): DocNode[] {
    const clean = text
        .replace(/\r\n?/g, '\n')
        // eslint-disable-next-line no-control-regex
        .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, ' ')
        .replace(/\s+$/, '');
    if (!clean.trim()) return [];
    return clean
        .split(/\n(?:[ \t]*\n)+/)
        .map((block) => block.replace(/^[ \t\n]+/, ''))
        .filter((block) => block.trim())
        .map((block) => paragraph(block.split('\n')));
}

/** 和编辑器里插入的附件节点一样：图片的说明、视频和音频的标题是文件名去掉扩展名的部分，文件卡片用全名 */
function attachmentNode({ id, name, size, kind }: UploadedAttachment): DocNode {
    if (kind === 'file') return { type: 'file', attrs: { attachmentId: id, name, size } };
    if (kind === 'image') return { type: 'image', attrs: { attachmentId: id, alt: fileStem(name) || null } };
    return { type: kind, attrs: { attachmentId: id, title: fileStem(name) || null } };
}

/** 拼出正文。结果一定符合 schema；附件 id 不合格时抛错 */
export function composeNote(input: ComposeInput): ComposedNote {
    const { manager, schema } = getShared();
    const content = [...paragraphs(input.text), ...(input.attachments ?? []).map(attachmentNode)];
    const doc = normalizeNode(schema, {
        type: 'doc',
        content: content.length ? content : [{ type: 'paragraph' }],
    });
    const ids = attachmentIdsFromDoc(doc);
    if (ids.length !== new Set((input.attachments ?? []).map((item) => item.id)).size) {
        throw new Error('invalid attachment id');
    }
    // 和 docToMarkdown 一样（不从 ./index 引入，免得互相引用）
    const markdown = manager.serialize(doc as JSONContent);
    const excerpt = docToExcerpt(doc);
    if (input.format === 'markdown') {
        return {
            format: 'markdown',
            markdown,
            excerpt,
            attachmentIds: ids,
            schemaVersion: 0,
            size: measureMarkdown(markdown),
        };
    }
    return {
        format: 'rich',
        doc,
        markdown,
        excerpt,
        attachmentIds: ids,
        schemaVersion: EDITOR_SCHEMA_VERSION,
        size: measureRich(JSON.stringify(doc), markdown),
    };
}
