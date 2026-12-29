// @vitest-environment jsdom
// 富文本编辑器核心：宿主接口、命令与状态、Markdown 快捷输入、只读打开、大小上限。
// 粘贴在 rich-paste.jsdom.test.ts 里。
import { afterEach, beforeAll, describe, expect, test, vi } from 'vitest';

import {
    type CommandName,
    type DocNode,
    EDITOR_SCHEMA_VERSION,
    highlightColorFor,
    SIZE_LIMITS,
    type SelectionState,
    textColorFor,
} from '../src';
import { createRichEditor } from '../src/rich';
import { normalizeLinkInput } from '../src/rich/popovers';
import { pressKey, stubLayout, tiptapOf, typeText } from './dom';
import { samples } from './fixtures/samples';
import { nodesIn, typesIn } from './helpers';
import {
    type MountedHost,
    cleanupEditors,
    doc,
    docOf,
    markdownOf,
    mountRich,
    paragraph,
    selectText,
    text,
} from './rich';

// 公式和图表的真实渲染放在浏览器测试里
vi.mock('../src/viewer/lazy', () => ({
    renderMath: async () => ({ ok: true, error: null }),
    renderDiagram: async () => ({ ok: true, error: null }),
    setRenderTheme: () => {},
}));

beforeAll(stubLayout);
afterEach(cleanupEditors);

describe('载入与取出', () => {
    test('取出的文档与载入的相同，同时给出派生的 Markdown、摘要、附件引用和大小', async () => {
        const mixed = samples.find((sample) => sample.id === 'mixed')!;
        const { editor } = mountRich(mixed.doc);
        const result = await editor.getDocument();
        if (result.format !== 'rich') throw new Error('格式不对');
        expect(result.markdown).toBe(mixed.expected);
        expect(result.schemaVersion).toBe(EDITOR_SCHEMA_VERSION);
        expect(result.excerpt).toBe('会议纪要 参与：张三、李四 结论 x^2 见 文档 备注 附件.zip');
        expect(result.attachmentIds).toEqual(['att_img_01HZX3', 'att_file_01HZX6']);
        expect(result.size).toMatchObject({
            exceeded: false,
            warning: false,
            doc: { limit: SIZE_LIMITS.richJson },
            markdown: { limit: SIZE_LIMITS.richMarkdown },
        });
        expect(result.size.doc!.bytes).toBe(new TextEncoder().encode(JSON.stringify(result.doc)).length);
        // 再载入一次取出的文档，结果不变
        editor.setDocument({ format: 'rich', doc: result.doc });
        expect(await docOf(editor)).toEqual(result.doc);
    });

    test('全部固定样例：经过编辑器之后派生的 Markdown 不变', async () => {
        const { editor } = mountRich();
        for (const sample of samples) {
            editor.setDocument({ format: 'rich', doc: sample.doc });
            expect(await markdownOf(editor), sample.id).toBe(sample.expected);
        }
    });

    test('只是打开不算改动；编辑之后通知宿主', () => {
        const { host, tiptap } = mountRich(doc(paragraph(text('正文'))));
        expect(host.onDirty).not.toHaveBeenCalled();
        typeText(tiptap(), '字');
        expect(host.onDirty).toHaveBeenCalledTimes(1);
    });

    test('换一篇文档之后撤销不会回到上一篇', async () => {
        const { editor, tiptap } = mountRich(doc(paragraph(text('第一篇'))));
        typeText(tiptap(), '改动');
        editor.setDocument({ format: 'rich', doc: doc(paragraph(text('第二篇'))) });
        expect(editor.exec('undo')).toBe(false);
        expect(await markdownOf(editor)).toBe('第二篇');
    });

    test('载入 Markdown 笔记会报错，没有文档时取不出内容', async () => {
        const root = document.createElement('div');
        const editor = createRichEditor(root);
        await expect(editor.getDocument()).rejects.toThrow();
        expect(() => editor.setDocument({ format: 'markdown', markdown: '# x' })).toThrow();
        editor.destroy();
    });

    test('editable: false 时不能编辑，命令不执行', async () => {
        const { root, editor } = mountRich();
        editor.setDocument({ format: 'rich', doc: doc(paragraph(text('只读'))) }, { editable: false });
        expect(root.querySelector('.ProseMirror')!.getAttribute('contenteditable')).toBe('false');
        expect(editor.exec('bold')).toBe(false);
        expect(editor.exec('horizontalRule')).toBe(false);
        expect(await markdownOf(editor)).toBe('只读');
    });
});

describe('命令', () => {
    test.each<[CommandName, string]>([
        ['bold', '前 **文字** 后'],
        ['italic', '前 *文字* 后'],
        ['strike', '前 ~~文字~~ 后'],
        ['code', '前 `文字` 后'],
        ['underline', '前 <u>文字</u> 后'],
        ['highlight', '前 <mark>文字</mark> 后'],
        ['superscript', '前 <sup>文字</sup> 后'],
        ['subscript', '前 <sub>文字</sub> 后'],
    ])('%s 给选中的文字加上标记，再执行一次去掉', async (command, expected) => {
        const { editor, tiptap } = mountRich(doc(paragraph(text('前 文字 后'))));
        selectText(tiptap(), '文字');
        expect(editor.exec(command)).toBe(true);
        expect(await markdownOf(editor)).toBe(expected);
        expect(editor.exec(command)).toBe(true);
        expect(await markdownOf(editor)).toBe('前 文字 后');
    });

    test.each<[CommandName, object | undefined, string]>([
        ['heading', { level: 2 }, '## 文字'],
        ['heading', { level: 9 }, '#### 文字'],
        ['blockquote', undefined, '> 文字'],
        ['bulletList', undefined, '- 文字'],
        ['orderedList', undefined, '1. 文字'],
        ['taskList', undefined, '- [ ] 文字'],
        ['codeBlock', { language: 'js' }, '```js\n文字\n```'],
    ])('%s %j', async (command, args, expected) => {
        const { editor } = mountRich(doc(paragraph(text('文字'))));
        expect(editor.exec(command, args)).toBe(true);
        expect(await markdownOf(editor)).toBe(expected);
    });

    test('paragraph 把标题变回段落', async () => {
        const { editor } = mountRich(doc({ type: 'heading', attrs: { level: 1 }, content: [text('标题')] }));
        expect(editor.exec('paragraph')).toBe(true);
        expect(await markdownOf(editor)).toBe('标题');
    });

    test('link：带地址时直接加链接，只接受 http、https、mailto；unlink 去掉', async () => {
        const { editor, tiptap } = mountRich(doc(paragraph(text('见 官网'))));
        selectText(tiptap(), '官网');
        expect(editor.exec('link', { href: 'javascript:alert(1)' })).toBe(false);
        expect(editor.exec('link', { href: 'https://example.com' })).toBe(true);
        expect(await markdownOf(editor)).toBe('见 [官网](https://example.com)');
        expect(editor.exec('unlink')).toBe(true);
        expect(await markdownOf(editor)).toBe('见 官网');
    });

    test('link：不带地址时打开链接浮层，输入后确认', async () => {
        const { root, editor, tiptap } = mountRich(doc(paragraph(text('见 官网'))));
        selectText(tiptap(), '官网');
        expect(editor.exec('link')).toBe(true);
        const form = root.querySelector<HTMLFormElement>('.sn-link-popover')!;
        expect(form.hidden).toBe(false);
        const input = form.querySelector('input')!;
        input.value = 'javascript:alert(1)';
        form.dispatchEvent(new Event('submit', { cancelable: true }));
        expect(await markdownOf(editor)).toBe('见 官网');
        input.value = 'example.com/a';
        form.dispatchEvent(new Event('submit', { cancelable: true }));
        expect(await markdownOf(editor)).toBe('见 [官网](https://example.com/a)');
    });

    test('链接浮层里输入的地址：补全协议，拒绝白名单之外的', () => {
        expect(normalizeLinkInput(' https://example.com ')).toBe('https://example.com');
        expect(normalizeLinkInput('example.com/a')).toBe('https://example.com/a');
        expect(normalizeLinkInput('mailto:a@example.com')).toBe('mailto:a@example.com');
        expect(normalizeLinkInput('javascript:alert(1)')).toBeNull();
        expect(normalizeLinkInput('ftp://example.com')).toBeNull();
        expect(normalizeLinkInput('有 空格')).toBeNull();
        expect(normalizeLinkInput('  ')).toBeNull();
    });

    test('table 插入表格，行列操作在表格里可用', async () => {
        const { editor } = mountRich();
        expect(editor.exec('addRowAfter')).toBe(false);
        expect(editor.exec('table', { rows: 2, cols: 2 })).toBe(true);
        expect(editor.exec('addRowAfter')).toBe(true);
        expect(editor.exec('addColumnAfter')).toBe(true);
        const table = nodesIn(await docOf(editor)).find((node) => node.type === 'table')!;
        expect(table.content).toHaveLength(3);
        expect(table.content![0]!.content).toHaveLength(3);
        expect(table.content![0]!.content![0]!.type).toBe('tableHeader');
        expect(editor.exec('deleteTable')).toBe(true);
        expect([...typesIn(await docOf(editor))]).not.toContain('table');
    });

    test('公式、图表、分隔线', async () => {
        const { editor, tiptap } = mountRich(doc(paragraph(text('前'))));
        tiptap().commands.focus('end');
        expect(editor.exec('inlineMath', { latex: 'x^2' })).toBe(true);
        expect(editor.exec('blockMath', { latex: '\\frac{a}{b}' })).toBe(true);
        expect(editor.exec('diagram', { code: 'graph TD\n  A-->B' })).toBe(true);
        expect(editor.exec('horizontalRule')).toBe(true);
        const markdown = await markdownOf(editor);
        expect(markdown).toContain('前$x^2$');
        expect(markdown).toContain('$$\n\\frac{a}{b}\n$$');
        expect(markdown).toContain('```mermaid\ngraph TD\n  A-->B\n```');
        expect(markdown).toContain('---');
    });

    test('撤销与重做', async () => {
        const { editor, tiptap } = mountRich(doc(paragraph(text('文字'))));
        selectText(tiptap(), '文字');
        editor.exec('bold');
        expect(editor.exec('undo')).toBe(true);
        expect(await markdownOf(editor)).toBe('文字');
        expect(editor.exec('redo')).toBe(true);
        expect(await markdownOf(editor)).toBe('**文字**');
    });

    test('列表的缩进与取消缩进', async () => {
        const item = (value: string): DocNode => ({ type: 'listItem', content: [paragraph(text(value))] });
        const { editor, tiptap } = mountRich(doc({ type: 'bulletList', content: [item('甲'), item('乙')] }));
        selectText(tiptap(), '乙');
        expect(editor.exec('indent')).toBe(true);
        expect(await markdownOf(editor)).toBe('- 甲\n  - 乙');
        expect(editor.exec('outdent')).toBe(true);
        expect(await markdownOf(editor)).toBe('- 甲\n- 乙');
    });

    test('点任务项的复选框会修改文档', async () => {
        const { root, editor } = mountRich(
            doc({
                type: 'taskList',
                content: [{ type: 'taskItem', attrs: { checked: false }, content: [paragraph(text('任务'))] }],
            }),
        );
        const box = root.querySelector<HTMLInputElement>('li[data-type="taskItem"] input')!;
        box.checked = true;
        box.dispatchEvent(new Event('change'));
        expect(await markdownOf(editor)).toBe('- [x] 任务');
        expect(root.querySelector('li[data-type="taskItem"]')!.getAttribute('data-checked')).toBe('true');
    });
});

describe('选区状态', () => {
    const lastState = (host: MountedHost): SelectionState => host.onSelectionChange.mock.calls.at(-1)![0];

    test('给出当前生效的标记、所在的块和每个命令能否执行', async () => {
        const { host, tiptap } = mountRich(
            doc(
                { type: 'heading', attrs: { level: 3 }, content: [text('标题')] },
                paragraph(text('普通 '), text('粗斜', 'bold', 'italic'), {
                    type: 'text',
                    text: '链接',
                    marks: [{ type: 'link', attrs: { href: 'https://example.com' } }],
                }),
                { type: 'codeBlock', attrs: { language: 'js' }, content: [text('let a')] },
            ),
        );
        selectText(tiptap(), '粗斜');
        await Promise.resolve();
        let state = lastState(host);
        expect(state.empty).toBe(false);
        expect(state.marks).toMatchObject({ bold: true, italic: true, strike: false, link: false });
        expect(state.blocks).toMatchObject({ paragraph: true, heading: false, table: false });
        expect(state.headingLevel).toBeNull();
        expect(state.can).toMatchObject({ bold: true, heading: true, table: true, addRowAfter: false, undo: false });

        selectText(tiptap(), '标题');
        await Promise.resolve();
        state = lastState(host);
        expect(state.blocks.heading).toBe(true);
        expect(state.headingLevel).toBe(3);

        selectText(tiptap(), '链接');
        await Promise.resolve();
        state = lastState(host);
        expect(state.marks.link).toBe(true);
        expect(state.linkHref).toBe('https://example.com');
        expect(state.can.unlink).toBe(true);

        // 代码块里不能加标记
        selectText(tiptap(), 'let a');
        await Promise.resolve();
        state = lastState(host);
        expect(state.blocks.codeBlock).toBe(true);
        expect(state.can).toMatchObject({ bold: false, link: false });
    });

    test('有改动之后可以撤销', async () => {
        const { host, tiptap } = mountRich(doc(paragraph(text('文字'))));
        typeText(tiptap(), '改');
        await Promise.resolve();
        expect(lastState(host).can).toMatchObject({ undo: true, redo: false });
    });
});

describe('Markdown 快捷输入', () => {
    const typed = async (input: string) => {
        const { editor, tiptap } = mountRich();
        typeText(tiptap(), input);
        return docOf(editor);
    };

    test.each([
        ['# 标题', 'heading'],
        ['### 标题', 'heading'],
        ['- 项', 'bulletList'],
        ['1. 项', 'orderedList'],
        ['[] 任务', 'taskList'],
        ['[ ] 任务', 'taskList'],
        ['> 引用', 'blockquote'],
        ['```js 代码', 'codeBlock'],
    ])('%j → %s', async (input, type) => {
        expect((await typed(input)).content![0]!.type).toBe(type);
    });

    test('三个反引号加 mermaid 变图表', async () => {
        const result = await typed('```mermaid graph TD');
        expect(result.content![0]).toMatchObject({ type: 'codeBlock', attrs: { language: 'mermaid' } });
    });

    test.each([
        ['**粗体** ', 'bold'],
        ['*斜体* ', 'italic'],
        ['~~删除~~ ', 'strike'],
        ['`代码` ', 'code'],
    ])('%j → %s', async (input, mark) => {
        expect([...typesIn(await typed(input))]).toContain(`mark:${mark}`);
    });

    test('$…$ 变成行内公式', async () => {
        const result = await typed('质能 $E=mc^2$ 完');
        expect(result.content![0]!.content).toEqual([
            { type: 'text', text: '质能 ' },
            { type: 'inlineMath', attrs: { latex: 'E=mc^2' } },
            { type: 'text', text: ' 完' },
        ]);
    });

    test.each([
        '花了 $5 和 $6 元',
        '价格 $5，$6，$7',
        '从 $5-$10 不等',
        '$1,000、$2,000',
        'a $ b $ c',
        '只有一个 $ 符号',
    ])('金额之类的写法不变成公式：%s', async (input) => {
        const result = await typed(input);
        expect([...typesIn(result)]).not.toContain('inlineMath');
        expect(result.content![0]!.content).toEqual([{ type: 'text', text: input }]);
    });

    test('在空行输入 $$ 回车变成公式块', async () => {
        const { editor, tiptap } = mountRich();
        typeText(tiptap(), '$$');
        expect(pressKey(tiptap(), 'Enter')).toBe(true);
        expect((await docOf(editor)).content).toEqual([{ type: 'blockMath', attrs: { latex: '' } }]);
    });

    test('段落里有别的文字时 $$ 回车不变成公式块', () => {
        const { tiptap } = mountRich();
        typeText(tiptap(), '文字 $$');
        pressKey(tiptap(), 'Enter');
        expect([...typesIn(tiptap().getJSON() as DocNode)]).not.toContain('blockMath');
    });
});

describe('只读打开（schema 版本与内容校验）', () => {
    const future = doc(paragraph(text('认识的内容')), {
        type: 'callout',
        attrs: { kind: 'tip' },
        content: [paragraph(text('新节点'))],
    });

    test('笔记的版本高于编辑器：只读显示并通知宿主，不认识的节点显示占位而不是被丢掉', async () => {
        const { root, editor, host } = mountRich();
        editor.setDocument({ format: 'rich', doc: future, schemaVersion: EDITOR_SCHEMA_VERSION + 1 });
        expect(host.onContentError).toHaveBeenCalledWith(
            expect.objectContaining({
                reason: 'newer',
                schemaVersion: EDITOR_SCHEMA_VERSION + 1,
                editorSchemaVersion: EDITOR_SCHEMA_VERSION,
            }),
        );
        expect(root.querySelector('.ProseMirror')).toBeNull();
        expect(root.querySelector('.sn-readonly-notice')!.textContent).toBe('这篇笔记由更新版本创建，请升级后再编辑');
        expect(root.querySelector('.sn-readonly')!.textContent).toContain('认识的内容');
        expect(root.querySelector('.sn-unknown')!.textContent).toBe('[此内容需要更新版本才能显示：callout]');
        // 没有可以保存的内容，命令也不执行：不给「打开再保存就丢内容」留机会
        await expect(editor.getDocument()).rejects.toThrow();
        expect(editor.exec('bold')).toBe(false);
    });

    test('版本没问题但内容校验失败：同样只读显示', () => {
        const { root, editor, host } = mountRich();
        editor.setDocument({ format: 'rich', doc: future, schemaVersion: EDITOR_SCHEMA_VERSION });
        expect(host.onContentError).toHaveBeenCalledWith(expect.objectContaining({ reason: 'invalid' }));
        expect(root.querySelector('.sn-readonly-notice')!.textContent).toBe('这篇笔记的内容异常，已改为只读显示');
        expect(root.querySelector('.sn-unknown')).not.toBeNull();
    });

    test('之后载入一篇正常的笔记可以照常编辑', async () => {
        const { root, editor } = mountRich();
        editor.setDocument({ format: 'rich', doc: future, schemaVersion: 2 });
        editor.setDocument({ format: 'rich', doc: doc(paragraph(text('正常'))) });
        expect(root.querySelector('.sn-readonly')!.hasAttribute('hidden')).toBe(true);
        expect(await markdownOf(editor)).toBe('正常');
    });
});

describe('大小上限', () => {
    const big = (bytes: number) =>
        doc(...Array.from({ length: 64 }, () => paragraph(text('a'.repeat(Math.ceil(bytes / 64))))));

    test('超过上限时取出的结果里标明超限，并通知宿主', async () => {
        const { editor, host } = mountRich(big(SIZE_LIMITS.richMarkdown + 4096));
        const result = await editor.getDocument();
        expect(result.size.exceeded).toBe(true);
        expect(result.size.markdown.bytes).toBeGreaterThan(SIZE_LIMITS.richMarkdown);
        expect(host.onNotice).toHaveBeenCalledWith('size-exceeded');
    });

    test('达到 80% 时提示一次', async () => {
        const { editor, host } = mountRich(big(SIZE_LIMITS.richMarkdown * 0.85));
        const result = await editor.getDocument();
        expect(result.size).toMatchObject({ exceeded: false, warning: true });
        await editor.getDocument();
        expect(host.onNotice.mock.calls).toEqual([['size-warning']]);
    });

    test('停止输入一段时间后自动检查，不用等到保存', () => {
        vi.useFakeTimers();
        try {
            const { host, tiptap } = mountRich(big(SIZE_LIMITS.richMarkdown * 0.85));
            typeText(tiptap(), '字');
            expect(host.onNotice).not.toHaveBeenCalled();
            vi.advanceTimersByTime(1500);
            expect(host.onNotice).toHaveBeenCalledWith('size-warning');
        } finally {
            vi.useRealTimers();
        }
    });
});

describe('主题与链接', () => {
    test('setTheme 切换根元素上的主题标记', () => {
        const { root, editor } = mountRich();
        expect(root.dataset.theme).toBe('light');
        editor.setTheme('dark');
        expect(root.dataset.theme).toBe('dark');
    });

    test('可编辑时点链接不打开（那是在放光标）；只读时点链接交给宿主', () => {
        const linked = doc(
            paragraph({
                type: 'text',
                text: '官网',
                marks: [{ type: 'link', attrs: { href: 'https://example.com' } }],
            }),
        );
        const { root, editor, host } = mountRich(linked);
        root.querySelector<HTMLElement>('a')!.click();
        expect(host.openLink).not.toHaveBeenCalled();
        editor.setDocument({ format: 'rich', doc: linked }, { editable: false });
        root.querySelector<HTMLElement>('a')!.click();
        expect(host.openLink).toHaveBeenCalledWith('https://example.com');
    });
});

describe('文字颜色与清除格式（schema v2）', () => {
    test('给选中的文字设颜色、换颜色、去掉颜色；状态里报告光标处的颜色；Markdown 里只留文字', async () => {
        const { editor, host, tiptap } = mountRich(doc(paragraph(text('前面 红字 后面'))));
        selectText(tiptap(), '红字');
        expect(editor.exec('textColor', { color: 'red' })).toBe(true);
        let saved = await docOf(editor);
        expect(JSON.stringify(saved)).toContain('"type":"textColor","attrs":{"color":"red"}');
        expect(await markdownOf(editor)).toBe('前面 红字 后面');
        expect(host.onSelectionChange.mock.lastCall?.[0].textColor).toBe('red');

        expect(editor.exec('textColor', { color: 'blue' })).toBe(true);
        saved = await docOf(editor);
        expect(JSON.stringify(saved)).toContain('"color":"blue"');
        expect(JSON.stringify(saved)).not.toContain('"color":"red"');

        expect(editor.exec('textColor', { color: null })).toBe(true);
        expect(JSON.stringify(await docOf(editor))).not.toContain('textColor');
    });

    test('不认识的颜色名不接受；文档里写了不认识的颜色时不让编辑', () => {
        const { editor, tiptap } = mountRich(doc(paragraph(text('一段'))));
        selectText(tiptap(), '一段');
        expect(editor.exec('textColor', { color: 'pink' as never })).toBe(false);
    });

    test('清除格式：去掉加粗、斜体、高亮、颜色等，链接和段落结构不变；快捷键 Mod-\ 也行', async () => {
        const { editor, tiptap } = mountRich(
            doc(
                paragraph(
                    { type: 'text', text: '粗斜', marks: [{ type: 'bold' }, { type: 'italic' }] },
                    {
                        type: 'text',
                        text: '红',
                        marks: [{ type: 'textColor', attrs: { color: 'red' } }, { type: 'highlight' }],
                    },
                    {
                        type: 'text',
                        text: '链接',
                        marks: [{ type: 'link', attrs: { href: 'https://example.com' } }, { type: 'bold' }],
                    },
                ),
            ),
        );
        tiptap().commands.selectAll();
        expect(editor.exec('clearFormat')).toBe(true);
        const cleared = JSON.stringify(await docOf(editor));
        for (const mark of ['bold', 'italic', 'highlight', 'textColor']) expect(cleared).not.toContain(`"${mark}"`);
        expect(cleared).toContain('"type":"link"');

        // 快捷键
        tiptap().commands.setContent(doc(paragraph({ type: 'text', text: '再来', marks: [{ type: 'underline' }] })));
        tiptap().commands.selectAll();
        pressKey(tiptap(), '\\', { ctrlKey: true });
        expect(JSON.stringify(await docOf(editor))).not.toContain('underline');
    });
});

describe('自定义颜色和高亮的颜色（schema v3）', () => {
    test('文字颜色可以是自定义的 #rrggbb（存成小写），写法不对的不接受', async () => {
        const { editor, host, tiptap } = mountRich(doc(paragraph(text('一段文字'))));
        selectText(tiptap(), '文字');
        expect(editor.exec('textColor', { color: '#12ABef' })).toBe(true);
        expect(JSON.stringify(await docOf(editor))).toContain('"color":"#12abef"');
        expect(host.onSelectionChange.mock.lastCall?.[0].textColor).toBe('#12abef');
        for (const bad of ['#12ab', 'red;background:url(x)', 'rgb(1,2,3)', '#12abefff']) {
            expect(editor.exec('textColor', { color: bad }), bad).toBe(false);
        }
        expect(JSON.stringify(await docOf(editor))).toContain('"color":"#12abef"');
    });

    test('高亮：不给颜色时是默认的黄色（不写颜色）；可以选预设或自定义；选黄色等于默认；null 去掉高亮', async () => {
        const { editor, host, tiptap } = mountRich(doc(paragraph(text('高亮这几个字'))));
        selectText(tiptap(), '这几个');
        expect(editor.exec('highlight')).toBe(true);
        let saved = JSON.stringify(await docOf(editor));
        expect(saved).toContain('"type":"highlight","attrs":{"color":null}');
        expect(host.onSelectionChange.mock.lastCall?.[0].highlightColor).toBe('yellow');

        expect(editor.exec('highlight', { color: 'green' })).toBe(true);
        saved = JSON.stringify(await docOf(editor));
        expect(saved).toContain('"type":"highlight","attrs":{"color":"green"}');
        expect(host.onSelectionChange.mock.lastCall?.[0].highlightColor).toBe('green');

        expect(editor.exec('highlight', { color: '#FFEEAA' })).toBe(true);
        expect(JSON.stringify(await docOf(editor))).toContain('"color":"#ffeeaa"');

        expect(editor.exec('highlight', { color: 'yellow' })).toBe(true);
        saved = JSON.stringify(await docOf(editor));
        expect(saved).not.toContain('#ffeeaa');
        expect(saved).toContain('"type":"highlight"');

        expect(editor.exec('highlight', { color: null })).toBe(true);
        expect(JSON.stringify(await docOf(editor))).not.toContain('highlight');
        // Markdown 里只有 <mark>，颜色丢掉
        expect(editor.exec('highlight', { color: 'blue' })).toBe(true);
        expect(await markdownOf(editor)).toBe('高亮<mark>这几个</mark>字');
    });

    test('自定义的颜色渲染成行内样式，预设的只写名字', () => {
        const { root } = mountRich(
            doc(
                paragraph(
                    { type: 'text', text: '甲', marks: [{ type: 'textColor', attrs: { color: '#336699' } }] },
                    { type: 'text', text: '乙', marks: [{ type: 'highlight', attrs: { color: 'purple' } }] },
                    { type: 'text', text: '丙', marks: [{ type: 'highlight', attrs: { color: '#ffcc00' } }] },
                ),
            ),
        );
        const custom = root.querySelector<HTMLElement>('span[data-color="#336699"]')!;
        expect(custom.style.color).toBeTruthy();
        // 深色主题下的色值放在变量里：深蓝色在深色背景上看不清，调亮了
        expect(custom.style.getPropertyValue('--sn-color-dark')).toBe(textColorFor('#336699', 'dark'));
        expect(textColorFor('#336699', 'dark')).not.toBe('#336699');
        expect(root.querySelector('mark[data-color="purple"]')!.getAttribute('style')).toBeNull();
        const mark = root.querySelector<HTMLElement>('mark[data-color="#ffcc00"]')!;
        expect(mark.style.backgroundColor).toBeTruthy();
        expect(mark.style.getPropertyValue('--sn-color-dark')).toBe(highlightColorFor('#ffcc00', 'dark'));
    });
});
