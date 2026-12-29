// @securenote/editor/vue/markdown：Markdown 源码编辑器的 Vue 组件。
//
// 用法与富文本组件相同（模板引用上是 NoteEditor 接口），多一个 view 属性：源码 / 分栏 / 预览。
// 源码和预览各自滚动，所以组件需要一个确定的高度：它会撑满父元素，父元素要有高度。
// 样式另外引入：import '@securenote/editor/style.css'
import { type PropType, defineComponent, h, watch } from 'vue';

import type { ViewMode } from '../core/types';
import { type MarkdownEditor, createMarkdownEditor } from '../source';
import { commonProps, useCore } from './shared';

/** 模板引用上能调用的方法 */
export type MarkdownEditorExposed = Omit<MarkdownEditor, 'destroy'>;

export const SnMarkdownEditor = defineComponent({
    name: 'SnMarkdownEditor',
    props: {
        ...commonProps,
        /** 三种视图。移动端屏幕太窄，不用分栏 */
        view: { type: String as PropType<ViewMode>, default: 'source' },
    },
    setup(props, { expose }) {
        const { root, get, peek } = useCore(
            props,
            (element, host) => {
                const editor = createMarkdownEditor(element, host);
                editor.setView(props.view);
                return editor;
            },
            'SnMarkdownEditor',
        );
        watch(
            () => props.view,
            (view) => peek()?.setView(view),
        );
        const exposed: MarkdownEditorExposed = {
            setDocument: (input, options) => get().setDocument(input, options),
            getDocument: () => get().getDocument(),
            setView: (mode) => get().setView(mode),
            getOutline: () => get().getOutline(),
            scrollToHeading: (id) => get().scrollToHeading(id),
            exec: (command, args) => get().exec(command, args),
            setEditable: (editable) => get().setEditable(editable),
            focus: () => get().focus(),
            blur: () => get().blur(),
            setTheme: (theme) => get().setTheme(theme),
            setExternalMedia: (policy) => get().setExternalMedia(policy),
            loadExternalMedia: () => get().loadExternalMedia(),
            setCapabilities: (capabilities) => get().setCapabilities(capabilities),
            whenPreviewReady: () => get().whenPreviewReady(),
        };
        expose(exposed);
        return () => h('div', { ref: root, class: 'sn-host sn-host-markdown', style: { height: '100%' } });
    },
});
