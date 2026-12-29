// 只读渲染器的最小用法：不经过 Vue，直接调用 createViewer。分享页会这样用。
// 这个入口的体积就是只读渲染器自己的体积（e2e/measure.mjs 量的是它）。
import '@securenote/editor/style.css';

import { createViewer } from '@securenote/editor/viewer';

import { sampleDoc } from './samples';

const viewer = createViewer(document.getElementById('app')!);
// 分享页始终加载外部媒体（规范 4.4.1）；演示页保持默认的「点击后加载」
viewer.setDocument(sampleDoc);
