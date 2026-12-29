// Markdown 编辑器的演示页。这个入口只引入 Markdown 组件，用来验证它不会带上富文本编辑器的界面。
import { SnMarkdownEditor } from '@securenote/editor/vue/markdown';

import { mountDemo } from './harness';
import { sampleMarkdown } from './samples';

const demo = mountDemo(SnMarkdownEditor, { views: true, upload: true });
if (!location.search.includes('empty')) {
    queueMicrotask(() =>
        (demo.editor.setDocument as (input: unknown) => void)({ format: 'markdown', markdown: sampleMarkdown }),
    );
}
