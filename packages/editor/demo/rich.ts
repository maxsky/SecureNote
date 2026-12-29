// 富文本编辑器的演示页。这个入口只引入富文本组件，用来验证它不会带上 CodeMirror。
import { SnRichEditor } from '@securenote/editor/vue/rich';

import { mountDemo } from './harness';
import { sampleDoc } from './samples';

const demo = mountDemo(SnRichEditor, { upload: true });
// 浏览器测试带 ?empty 打开，自己载入内容
if (!location.search.includes('empty')) {
    queueMicrotask(() => (demo.editor.setDocument as (input: unknown) => void)({ format: 'rich', doc: sampleDoc }));
}
