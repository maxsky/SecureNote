// 固定样例（docs/13-editor-spec.md 5.1 节）：schema v1 的每一种节点和标记至少一份，外加边界情况。
// expected 是按第 5 节映射表应得的 Markdown。升级 @tiptap/markdown 或 marked 之后输出有任何变化，
// test/markdown-fixtures.test.ts 就会失败，由人来判断是否接受。
// 新增节点时必须在这里补样例：没有序列化规则的节点不报错、不警告，直接输出空字符串。
import type { DocNode } from '../../src';

type JSONContent = DocNode;

export interface Sample {
    id: string;
    title: string;
    doc: JSONContent;
    expected: string;
    /** 规范本身就声明会丢失的内容；往返不等价时属于预期 */
    lossy?: string;
}

const t = (text: string, ...marks: (string | { type: string; attrs?: any })[]): JSONContent => ({
    type: 'text',
    text,
    ...(marks.length ? { marks: marks.map((m) => (typeof m === 'string' ? { type: m } : m)) } : {}),
});
const p = (...content: JSONContent[]): JSONContent => ({ type: 'paragraph', content });
const doc = (...content: JSONContent[]): JSONContent => ({ type: 'doc', content });
const li = (...content: JSONContent[]): JSONContent => ({ type: 'listItem', content });
const ti = (checked: boolean, ...content: JSONContent[]): JSONContent => ({
    type: 'taskItem',
    attrs: { checked },
    content,
});
const cell = (type: 'tableHeader' | 'tableCell', ...content: JSONContent[]): JSONContent => ({
    type,
    content: [p(...content)],
});
const row = (...content: JSONContent[]): JSONContent => ({ type: 'tableRow', content });
const link = (href: string) => ({ type: 'link', attrs: { href } });

export const ATT = {
    img: 'att_img_01HZX3',
    video: 'att_vid_01HZX4',
    audio: 'att_aud_01HZX5',
    file: 'att_file_01HZX6',
};

export const samples: Sample[] = [
    {
        id: 'paragraph',
        title: '段落',
        doc: doc(p(t('第一段，中文 and English.')), p(t('第二段。'))),
        expected: '第一段，中文 and English.\n\n第二段。',
    },
    {
        id: 'heading',
        title: '标题 1–4',
        doc: doc(
            { type: 'heading', attrs: { level: 1 }, content: [t('一级')] },
            { type: 'heading', attrs: { level: 2 }, content: [t('二级')] },
            { type: 'heading', attrs: { level: 3 }, content: [t('三级')] },
            { type: 'heading', attrs: { level: 4 }, content: [t('四级 '), t('粗', 'bold')] },
        ),
        expected: '# 一级\n\n## 二级\n\n### 三级\n\n#### 四级 **粗**',
    },
    {
        id: 'blockquote',
        title: '引用（两段 + 嵌套列表）',
        doc: doc({
            type: 'blockquote',
            content: [
                p(t('引用第一段')),
                p(t('引用第二段')),
                { type: 'bulletList', content: [li(p(t('引用里的列表')))] },
            ],
        }),
        expected: '> 引用第一段\n>\n> 引用第二段\n>\n> - 引用里的列表',
    },
    {
        id: 'bulletList',
        title: '无序列表（嵌套两层）',
        doc: doc({
            type: 'bulletList',
            content: [
                li(p(t('甲')), {
                    type: 'bulletList',
                    content: [
                        li(p(t('甲-1')), { type: 'bulletList', content: [li(p(t('甲-1-a')))] }),
                        li(p(t('甲-2'))),
                    ],
                }),
                li(p(t('乙'))),
            ],
        }),
        expected: '- 甲\n  - 甲-1\n    - 甲-1-a\n  - 甲-2\n- 乙',
    },
    {
        id: 'orderedList',
        title: '有序列表（start=3，嵌套无序）',
        doc: doc({
            type: 'orderedList',
            attrs: { start: 3 },
            content: [li(p(t('三')), { type: 'bulletList', content: [li(p(t('子项')))] }), li(p(t('四')))],
        }),
        expected: '3. 三\n   - 子项\n4. 四',
    },
    {
        id: 'orderedListNested',
        title: '有序列表嵌套有序',
        doc: doc({
            type: 'orderedList',
            attrs: { start: 1 },
            content: [
                li(p(t('一')), {
                    type: 'orderedList',
                    attrs: { start: 1 },
                    content: [li(p(t('一.一'))), li(p(t('一.二')))],
                }),
                li(p(t('二'))),
            ],
        }),
        expected: '1. 一\n   1. 一.一\n   2. 一.二\n2. 二',
    },
    {
        id: 'listItemMultiBlock',
        title: '列表项里有两段和代码块',
        doc: doc({
            type: 'bulletList',
            content: [
                li(p(t('第一段')), p(t('第二段')), {
                    type: 'codeBlock',
                    attrs: { language: 'js' },
                    content: [t('let a = 1')],
                }),
                li(p(t('另一项'))),
            ],
        }),
        // 官方在段落和代码块之间不留空行；围栏代码块可以打断段落，解析结果相同
        expected: '- 第一段\n\n  第二段\n  ```js\n  let a = 1\n  ```\n- 另一项',
    },
    {
        id: 'taskList',
        title: '任务列表（含嵌套）',
        doc: doc({
            type: 'taskList',
            content: [
                ti(false, p(t('未完成')), { type: 'taskList', content: [ti(true, p(t('子任务已完成')))] }),
                ti(true, p(t('已完成 '), t('粗体', 'bold'))),
            ],
        }),
        expected: '- [ ] 未完成\n  - [x] 子任务已完成\n- [x] 已完成 **粗体**',
    },
    {
        id: 'codeBlock',
        title: '代码块（带语言）',
        doc: doc({
            type: 'codeBlock',
            attrs: { language: 'typescript' },
            content: [t('const a: number = 1 // *不* 转义 <b>\n\nfunction f() {}')],
        }),
        expected: '```typescript\nconst a: number = 1 // *不* 转义 <b>\n\nfunction f() {}\n```',
    },
    {
        id: 'codeBlockNoLang',
        title: '代码块（无语言）',
        doc: doc({ type: 'codeBlock', attrs: { language: null }, content: [t('plain')] }),
        expected: '```\nplain\n```',
    },
    {
        id: 'codeBlockFence',
        title: '代码块内容里含三个反引号',
        doc: doc({ type: 'codeBlock', attrs: { language: 'md' }, content: [t('```js\nx\n```')] }),
        expected: '````md\n```js\nx\n```\n````',
    },
    {
        id: 'mermaid',
        title: '图表（language=mermaid 的代码块）',
        doc: doc({ type: 'codeBlock', attrs: { language: 'mermaid' }, content: [t('graph TD\n  A-->B')] }),
        expected: '```mermaid\ngraph TD\n  A-->B\n```',
    },
    {
        id: 'horizontalRule',
        title: '分隔线',
        doc: doc(p(t('上')), { type: 'horizontalRule' }, p(t('下'))),
        expected: '上\n\n---\n\n下',
    },
    {
        id: 'table',
        title: '表格（单元格含行内格式）',
        doc: doc({
            type: 'table',
            content: [
                row(cell('tableHeader', t('名称')), cell('tableHeader', t('说明'))),
                row(
                    cell('tableCell', t('粗体', 'bold')),
                    cell('tableCell', t('含 '), t('code', 'code'), t(' 和 '), t('链接', link('https://example.com'))),
                ),
                row(
                    cell('tableCell', t('斜体', 'italic'), t(' 与 '), t('删除', 'strike')),
                    cell('tableCell', t('高亮', 'highlight'), t(' H'), t('2', 'subscript'), t('O')),
                ),
            ],
        }),
        expected:
            // 官方会按字符数补空格对齐各列（中文按 1 个字符算，所以视觉上并不齐）
            '| 名称            | 说明                                   |\n| ------------- | ------------------------------------ |\n| **粗体**        | 含 `code` 和 [链接](https://example.com) |\n| *斜体* 与 ~~删除~~ | <mark>高亮</mark> H<sub>2</sub>O       |',
    },
    {
        id: 'tableEdge',
        title: '表格：单元格含竖线、换行、两段',
        doc: doc({
            type: 'table',
            content: [
                row(cell('tableHeader', t('a|b')), cell('tableHeader', t('x'))),
                row(cell('tableCell', t('第一行'), { type: 'hardBreak' }, t('第二行')), {
                    type: 'tableCell',
                    content: [p(t('段一')), p(t('段二'))],
                }),
            ],
        }),
        expected: '| a\\|b       | x        |\n| ---------- | -------- |\n| 第一行<br>第二行 | 段一<br>段二 |',
        lossy: '规范：单元格内的换行和列表会被压平',
    },
    {
        id: 'bold',
        title: '粗体',
        doc: doc(p(t('前 '), t('粗体', 'bold'), t(' 后'))),
        expected: '前 **粗体** 后',
    },
    {
        id: 'italic',
        title: '斜体',
        doc: doc(p(t('前 '), t('斜体', 'italic'), t(' 后'))),
        expected: '前 *斜体* 后',
    },
    {
        id: 'strike',
        title: '删除线',
        doc: doc(p(t('前 '), t('删除', 'strike'), t(' 后'))),
        expected: '前 ~~删除~~ 后',
    },
    {
        id: 'code',
        title: '行内代码',
        doc: doc(p(t('前 '), t('a*b_c', 'code'), t(' 后'))),
        expected: '前 `a*b_c` 后',
    },
    {
        id: 'codeBacktick',
        title: '行内代码里含反引号',
        doc: doc(p(t('a`b', 'code'))),
        expected: '``a`b``',
    },
    {
        id: 'link',
        title: '链接',
        doc: doc(
            p(
                t('见 '),
                t('官网', link('https://example.com/a?b=1&c=2')),
                t('、'),
                t('邮件', link('mailto:a@example.com')),
            ),
        ),
        expected: '见 [官网](https://example.com/a?b=1&c=2)、[邮件](mailto:a@example.com)',
    },
    {
        id: 'underline',
        title: '下划线',
        doc: doc(p(t('前 '), t('下划线', 'underline'), t(' 后'))),
        expected: '前 <u>下划线</u> 后',
    },
    {
        id: 'highlight',
        title: '高亮',
        doc: doc(p(t('前 '), t('高亮', 'highlight'), t(' 后'))),
        expected: '前 <mark>高亮</mark> 后',
    },
    {
        id: 'text-color',
        title: '文字颜色：Markdown 里没有颜色，只留文字',
        doc: doc(p(t('前 '), t('红字', { type: 'textColor', attrs: { color: 'red' } }), t(' 后'))),
        expected: '前 红字 后',
        lossy: '颜色',
    },
    {
        id: 'superscript',
        title: '上标',
        doc: doc(p(t('E=mc'), t('2', 'superscript'))),
        expected: 'E=mc<sup>2</sup>',
    },
    {
        id: 'subscript',
        title: '下标',
        doc: doc(p(t('H'), t('2', 'subscript'), t('O'))),
        expected: 'H<sub>2</sub>O',
    },
    {
        id: 'marksCombined',
        title: '标记叠加：粗斜、链接里的粗体、下划线里的高亮',
        doc: doc(
            p(
                t('粗斜', 'bold', 'italic'),
                t(' '),
                t('粗链', 'bold', link('https://example.com')),
                t(' '),
                t('亮线', 'underline', 'highlight'),
            ),
        ),
        expected: '***粗斜*** [**粗链**](https://example.com) <u><mark>亮线</mark></u>',
    },
    {
        id: 'marksNoSpace',
        title: '中文里紧贴的粗体（无空格）',
        doc: doc(p(t('这是'), t('重点', 'bold'), t('内容，'), t('“引号”', 'bold'), t('后面'))),
        // 「**“引号”**后面」按 CommonMark 规则无法结束粗体，标点必须挪到标记外
        expected: '这是**重点**内容，**“引号**”后面',
        lossy: '紧贴边界的标点被移出粗体（CommonMark 定界符规则所迫）',
    },
    {
        id: 'escape',
        title: '文字里的 Markdown 特殊字符',
        doc: doc(
            p(t('1 * 2 * 3，a_b_c，[不是链接](x)，<b>不是标签</b>，`不是代码`，#不是标题')),
            p(t('# 也不是标题')),
            p(t('1. 也不是列表')),
            p(t('- 也不是列表')),
            p(t('> 也不是引用')),
        ),
        expected:
            '1 \\* 2 \\* 3，a\\_b\\_c，\\[不是链接\\](x)，&lt;b&gt;不是标签&lt;/b&gt;，\\`不是代码\\`，#不是标题\n\n\\# 也不是标题\n\n1\\. 也不是列表\n\n\\- 也不是列表\n\n&gt; 也不是引用',
    },
    {
        id: 'cjkEmphasis',
        title: '中文标点紧贴强调边界',
        doc: doc(
            p(
                t('注意：', 'bold'),
                t('这里要小心；参见'),
                t('《手册》', 'italic'),
                t('第三章'),
                t('（完）', 'strike'),
                t('。'),
            ),
        ),
        expected: '**注意**：这里要小心；参见《*手册*》第三章（~~完）~~。',
        lossy: '紧贴边界的标点被移出粗体/斜体',
    },
    {
        id: 'dollar',
        title: '文字里的美元符号（不是公式）',
        doc: doc(p(t('价格 $5 和 $6，以及 a$b$c'))),
        expected: '价格 \\$5 和 \\$6，以及 a\\$b\\$c',
    },
    {
        id: 'hardBreak',
        title: '硬换行',
        doc: doc(p(t('第一行'), { type: 'hardBreak' }, t('第二行'))),
        expected: '第一行  \n第二行',
    },
    {
        id: 'emptyParagraphs',
        title: '连续空段落',
        doc: doc(p(t('上')), { type: 'paragraph' }, { type: 'paragraph' }, p(t('下'))),
        expected: '上\n\n\n\n&nbsp;\n\n下',
        lossy: '官方用 &nbsp; 占位来保留空段落；映射表没有规定',
    },
    {
        id: 'imageAttachment',
        title: '图片（附件）',
        doc: doc({ type: 'image', attrs: { attachmentId: ATT.img, alt: '架构图', width: 320 } }),
        expected: `![架构图](sn-attachment:${ATT.img})`,
        lossy: '规范：图片的显示宽度丢失',
    },
    {
        id: 'imageExternal',
        title: '图片（外部）',
        doc: doc({ type: 'image', attrs: { src: 'https://img.example.com/a/b.png?x=1', alt: '外链图' } }),
        expected: '![外链图](https://img.example.com/a/b.png?x=1)',
    },
    {
        id: 'imageAltBracket',
        title: '图片说明里含方括号，地址里含括号和空格',
        doc: doc({ type: 'image', attrs: { src: 'https://img.example.com/a (1).png', alt: '图 [1]' } }),
        expected: '![图 \\[1\\]](<https://img.example.com/a (1).png>)',
    },
    {
        id: 'imageNoAlt',
        title: '图片（无说明）',
        doc: doc({ type: 'image', attrs: { attachmentId: ATT.img } }),
        expected: `![](sn-attachment:${ATT.img})`,
    },
    {
        id: 'videoAttachment',
        title: '视频（附件）',
        doc: doc({ type: 'video', attrs: { attachmentId: ATT.video, title: '演示视频' } }),
        expected: `![演示视频](sn-attachment:${ATT.video}#video)`,
    },
    {
        id: 'videoExternal',
        title: '视频（外部）',
        doc: doc({ type: 'video', attrs: { src: 'https://cdn.example.com/v/a.mp4', title: '外链视频' } }),
        expected: '![外链视频](https://cdn.example.com/v/a.mp4)',
    },
    {
        id: 'audioAttachment',
        title: '音频（附件）',
        doc: doc({ type: 'audio', attrs: { attachmentId: ATT.audio, title: '录音' } }),
        expected: `![录音](sn-attachment:${ATT.audio}#audio)`,
    },
    {
        id: 'audioExternal',
        title: '音频（外部）',
        doc: doc({ type: 'audio', attrs: { src: 'https://cdn.example.com/a/b.mp3', title: '外链音频' } }),
        expected: '![外链音频](https://cdn.example.com/a/b.mp3)',
    },
    {
        id: 'file',
        title: '文件',
        doc: doc({ type: 'file', attrs: { attachmentId: ATT.file, name: '报告 [终版].pdf', size: 123456 } }),
        expected: `[报告 \\[终版\\].pdf](sn-attachment:${ATT.file})`,
        lossy: '规范：文件只保留为链接（size 丢失）',
    },
    {
        id: 'inlineMath',
        title: '行内公式',
        doc: doc(
            p(t('质能方程 '), { type: 'inlineMath', attrs: { latex: 'E = mc^2' } }, t('，以及 '), {
                type: 'inlineMath',
                attrs: { latex: 'a_1 * b_2 * c' },
            }),
        ),
        expected: '质能方程 $E = mc^2$，以及 $a_1 * b_2 * c$',
    },
    {
        id: 'blockMath',
        title: '公式块',
        doc: doc(
            p(t('上')),
            { type: 'blockMath', attrs: { latex: '\\int_0^1 x^2 \\, dx = \\frac{1}{3}' } },
            p(t('下')),
        ),
        expected: '上\n\n$$\n\\int_0^1 x^2 \\, dx = \\frac{1}{3}\n$$\n\n下',
    },
    {
        id: 'mixed',
        title: '综合文档',
        doc: doc(
            { type: 'heading', attrs: { level: 2 }, content: [t('会议纪要')] },
            p(t('参与：'), t('张三', 'bold'), t('、'), t('李四', 'italic')),
            {
                type: 'bulletList',
                content: [
                    li(p(t('结论 '), { type: 'inlineMath', attrs: { latex: 'x^2' } })),
                    li(p(t('见 '), t('文档', link('https://example.com')))),
                ],
            },
            { type: 'image', attrs: { attachmentId: ATT.img, alt: '白板' } },
            { type: 'blockquote', content: [p(t('备注'))] },
            { type: 'file', attrs: { attachmentId: ATT.file, name: '附件.zip', size: 1 } },
        ),
        expected: `## 会议纪要\n\n参与：**张三**、*李四*\n\n- 结论 $x^2$\n- 见 [文档](https://example.com)\n\n![白板](sn-attachment:${ATT.img})\n\n> 备注\n\n[附件.zip](sn-attachment:${ATT.file})`,
    },
];
