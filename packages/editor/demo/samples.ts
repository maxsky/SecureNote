// 演示页默认载入的内容：每种节点都有一点，手工试用时一眼能看全。
import type { DocNode } from '@securenote/editor';

const text = (value: string, ...marks: string[]): DocNode => ({
    type: 'text',
    text: value,
    ...(marks.length ? { marks: marks.map((type) => ({ type })) } : {}),
});
const paragraph = (...content: DocNode[]): DocNode => ({ type: 'paragraph', content });
const cell = (type: 'tableHeader' | 'tableCell', value: string): DocNode => ({
    type,
    content: [paragraph(text(value))],
});

export const sampleDoc: DocNode = {
    type: 'doc',
    content: [
        { type: 'heading', attrs: { level: 1 }, content: [text('编辑器演示')] },
        paragraph(
            text('这是一段正文，有'),
            text('粗体', 'bold'),
            text('、'),
            text('斜体', 'italic'),
            text('、'),
            text('高亮', 'highlight'),
            text('、'),
            text('行内代码', 'code'),
            text('和'),
            { type: 'text', text: '链接', marks: [{ type: 'link', attrs: { href: 'https://example.com' } }] },
            text('。行内公式 '),
            { type: 'inlineMath', attrs: { latex: 'E = mc^2' } },
            text('。'),
        ),
        { type: 'blockMath', attrs: { latex: '\\int_0^1 x^2 \\, dx = \\frac{1}{3}' } },
        {
            type: 'taskList',
            content: [
                { type: 'taskItem', attrs: { checked: true }, content: [paragraph(text('已完成的任务'))] },
                { type: 'taskItem', attrs: { checked: false }, content: [paragraph(text('未完成的任务'))] },
            ],
        },
        {
            type: 'codeBlock',
            attrs: { language: 'ts' },
            content: [text('export function add(a: number, b: number): number {\n    return a + b;\n}')],
        },
        {
            type: 'codeBlock',
            attrs: { language: 'mermaid' },
            content: [
                text(
                    'flowchart TD\n    A[开始] --> B{判断}\n    B -->|是| C[处理]\n    B -->|否| D[结束]\n    C --> D',
                ),
            ],
        },
        {
            type: 'table',
            content: [
                { type: 'tableRow', content: [cell('tableHeader', '名称'), cell('tableHeader', '说明')] },
                { type: 'tableRow', content: [cell('tableCell', '富文本'), cell('tableCell', '所见即所得')] },
            ],
        },
        { type: 'image', attrs: { src: 'https://img.example.com/demo.png', alt: '外部图片' } },
        { type: 'blockquote', content: [paragraph(text('引用里的文字。'))] },
    ],
};

export const sampleMarkdown = `# Markdown 笔记演示

源码**原样保存**，一字不改。预览在右边，滚动是同步的。

- 行内公式 $E = mc^2$
- [链接](https://example.com)、~~删除线~~、<mark>高亮</mark>
- [ ] 任务

$$
\\int_0^1 x^2 \\, dx = \\frac{1}{3}
$$

\`\`\`ts
export function add(a: number, b: number): number {
    return a + b;
}
\`\`\`

\`\`\`mermaid
sequenceDiagram
    participant 浏览器
    participant 服务端
    浏览器->>服务端: 请求
    服务端-->>浏览器: 响应
\`\`\`

| 名称 | 说明 |
| --- | --- |
| Markdown | 源码就是全部 |

![外部图片](https://img.example.com/demo.png)

<script>alert('原始 HTML 不渲染，按文字显示')</script>
`;
