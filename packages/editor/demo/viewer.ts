// 只读渲染器的演示页。这个入口只引入只读查看器，用来验证它不会带上 Tiptap 和 CodeMirror。
import { SnViewer } from '@securenote/editor/vue/viewer';

import { mountDemo } from './harness';
import { sampleDoc } from './samples';

const demo = mountDemo(SnViewer);
if (!location.search.includes('empty')) demo.extra.doc = sampleDoc;
