// @vitest-environment node
// 「这篇文档能否被本版本编辑」（docs/13-editor-spec.md 第 3 节）。
import { describe, expect, test } from 'vitest';

import { EDITOR_SCHEMA_VERSION } from '../src';
import { checkDocument, getEditorSchema } from '../src/convert';
import { samples } from './fixtures/samples';

const valid = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: '正文' }] }] };

describe('schema v3 的内容', () => {
    test('版本号是 3（v2 加了文字颜色 textColor，v3 让文字颜色可以自定义、高亮可以选颜色）', () => {
        expect(EDITOR_SCHEMA_VERSION).toBe(3);
    });

    test('节点和标记与规范第 4 节一致', () => {
        const schema = getEditorSchema();
        expect(Object.keys(schema.nodes).sort()).toEqual(
            [
                'doc',
                'text',
                'paragraph',
                'heading',
                'blockquote',
                'bulletList',
                'orderedList',
                'listItem',
                'taskList',
                'taskItem',
                'codeBlock',
                'blockMath',
                'horizontalRule',
                'table',
                'tableRow',
                'tableHeader',
                'tableCell',
                'image',
                'video',
                'audio',
                'file',
                'hardBreak',
                'inlineMath',
            ].sort(),
        );
        expect(Object.keys(schema.marks).sort()).toEqual(
            [
                'bold',
                'italic',
                'strike',
                'code',
                'superscript',
                'subscript',
                'underline',
                'highlight',
                'link',
                'textColor',
            ].sort(),
        );
    });

    test('各节点的属性（属性是存储格式的一部分，只能加不能改）', () => {
        const schema = getEditorSchema();
        const attrs = Object.fromEntries(
            Object.entries(schema.nodes)
                .map(([name, type]) => [name, Object.keys(type.spec.attrs ?? {}).sort()] as const)
                .filter(([, names]) => names.length > 0),
        );
        expect(attrs).toEqual({
            heading: ['level'],
            orderedList: ['start'],
            taskItem: ['checked'],
            codeBlock: ['language'],
            blockMath: ['latex'],
            inlineMath: ['latex'],
            tableHeader: ['align', 'colspan', 'colwidth', 'rowspan'],
            tableCell: ['align', 'colspan', 'colwidth', 'rowspan'],
            image: ['alt', 'attachmentId', 'src', 'width'],
            video: ['attachmentId', 'src', 'title'],
            audio: ['attachmentId', 'src', 'title'],
            file: ['attachmentId', 'name', 'size'],
        });
        // 标记里带属性的只有链接（href）、文字颜色和高亮（color）
        const markAttrs = Object.fromEntries(
            Object.entries(schema.marks)
                .map(([name, type]) => [name, Object.keys(type.spec.attrs ?? {}).sort()] as const)
                .filter(([, names]) => names.length > 0),
        );
        expect(markAttrs).toEqual({ link: ['href'], textColor: ['color'], highlight: ['color'] });
    });
});

describe('能否编辑', () => {
    test('版本不高于编辑器、内容合法：可以编辑，并补全默认属性', () => {
        for (const version of [0, 1, undefined]) {
            const result = checkDocument(valid, version);
            expect(result.editable).toBe(true);
        }
        const result = checkDocument({
            type: 'doc',
            content: [{ type: 'orderedList', content: [{ type: 'listItem', content: [{ type: 'paragraph' }] }] }],
        });
        expect(result).toMatchObject({ editable: true, doc: { content: [{ attrs: { start: 1 } }] } });
    });

    test('全部固定样例都可以编辑', () => {
        for (const sample of samples) expect(checkDocument(sample.doc).editable, sample.id).toBe(true);
    });

    test('版本高于编辑器：只读，即使内容碰巧合法', () => {
        expect(checkDocument(valid, EDITOR_SCHEMA_VERSION + 1)).toMatchObject({ editable: false, reason: 'newer' });
    });

    test.each([
        ['不认识的节点', { type: 'doc', content: [{ type: 'callout', content: [{ type: 'paragraph' }] }] }],
        [
            '不认识的标记',
            {
                type: 'doc',
                content: [{ type: 'paragraph', content: [{ type: 'text', text: 'x', marks: [{ type: 'color' }] }] }],
            },
        ],
        [
            '段落里放了块',
            {
                type: 'doc',
                content: [
                    { type: 'paragraph', content: [{ type: 'image', attrs: { src: 'https://a.example.com/a.png' } }] },
                ],
            },
        ],
        ['空文档', { type: 'doc', content: [] }],
        [
            'code 与其它标记并存',
            {
                type: 'doc',
                content: [
                    {
                        type: 'paragraph',
                        content: [{ type: 'text', text: 'x', marks: [{ type: 'code' }, { type: 'bold' }] }],
                    },
                ],
            },
        ],
        ['顶层不是 doc', { type: 'paragraph' }],
        ['不是对象', '文字'],
        ['null', null],
    ])('内容校验失败：%s → 只读', (_title, doc) => {
        const result = checkDocument(doc);
        expect(result.editable).toBe(false);
        expect(result).toMatchObject({ reason: 'invalid' });
    });
});
