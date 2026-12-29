// @securenote/editor/markdown：Markdown 源码编辑器。基于 CodeMirror 6，不带工具栏，不引入富文本编辑器的界面。
// 预览的解析在 Web Worker 里进行；Worker 的那一份代码里有 schema 和 Markdown 规则，不在这个入口的主线程代码里。
export { createMarkdownEditor, type MarkdownEditor } from './editor';
export { detectLineSeparator } from './codemirror';
