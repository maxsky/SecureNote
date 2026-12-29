// @securenote/editor/vue/rich：富文本编辑器的 Vue 组件。
//
// 用法：给组件一个模板引用，通过它调用 setDocument、getDocument、exec 等方法（即 NoteEditor 接口）：
//   const editor = useTemplateRef<RichEditorExposed>('editor')
//   <SnRichEditor ref="editor" :host="host" :theme="theme" />
// 组件不带工具栏。样式另外引入：import '@securenote/editor/style.css'
import { defineComponent, h } from 'vue';

import type { NoteEditor } from '../core/types';
import { createRichEditor } from '../rich';
import { commonProps, useCore } from './shared';

/** 模板引用上能调用的方法 */
export type RichEditorExposed = Omit<NoteEditor, 'destroy'>;

export const SnRichEditor = defineComponent({
    name: 'SnRichEditor',
    props: commonProps,
    setup(props, { expose }) {
        const { root, get } = useCore(props, createRichEditor, 'SnRichEditor');
        const exposed: RichEditorExposed = {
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
        };
        expose(exposed);
        return () => h('div', { ref: root, class: 'sn-host sn-host-rich' });
    },
});
