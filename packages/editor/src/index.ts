// @securenote/editor：类型、常量和不依赖任何编辑器库的小工具。
//
// 这个入口很轻，可以在任何地方引用。真正的功能按需从各自的入口引入，互不拖累：
//   @securenote/editor/viewer        只读渲染器（不含 Tiptap 和 CodeMirror）
//   @securenote/editor/rich          富文本编辑器核心（Tiptap，不含 CodeMirror）
//   @securenote/editor/markdown      Markdown 源码编辑器（CodeMirror，解析在 Worker 里）
//   @securenote/editor/convert       转换器与 schema 校验（不碰 DOM，Worker 和 Node 里都能用）
//   @securenote/editor/vue/*         上面三者的 Vue 薄封装
//   @securenote/editor/style.css     样式
// KaTeX 和 Mermaid 只在动态 import() 里出现，文档里有公式或图表时才下载。
export * from './core/types';
export * from './core/constants';
export {
    ATTACHMENT_PREFIX,
    attachmentIdsFromDoc,
    attachmentUrl,
    isAttachmentId,
    parseAttachmentUrl,
} from './core/attachments';
export {
    type ColorTheme,
    contrastRatio,
    highlightColorFor,
    MIN_CONTRAST,
    PRESET_SWATCHES,
    swatchColor,
    textColorFor,
} from './core/colors';
export { docToExcerpt } from './core/excerpt';
export {
    hostnameOf,
    isAllowedLinkHref,
    isInsecureHttpUrl,
    isLoadableExternalUrl,
    mediaKindFromUrl,
    type MediaKindResult,
} from './core/media-kind';
export { createSizeWatcher, measureMarkdown, measureRich, utf8Length } from './core/size';
