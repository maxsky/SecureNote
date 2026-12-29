// @securenote/editor/vue/viewer：只读查看器的 Vue 组件。
//
// 把文档 JSON 作为 doc 属性传进来即可显示；模板引用上有 loadExternalMedia()，供「全部加载」按钮调用，
// 还有目录的 getOutline()、scrollToHeading()（目录变了、正在看哪一节变了，经 host 上的两个回调通知）。
// 这个入口不带 Tiptap 和 CodeMirror。样式另外引入：import '@securenote/editor/style.css'
import { type PropType, defineComponent, h, onMounted, watch } from 'vue';

import type { DocNode, OutlineAccess } from '../core/types';
import { createViewer } from '../viewer';
import { commonProps, useCore } from './shared';

/** 模板引用上能调用的方法 */
export interface ViewerExposed extends OutlineAccess {
    /** 「点击后加载」策略下，一次加载这篇文档里的全部外部媒体 */
    loadExternalMedia(): void;
}

export const SnViewer = defineComponent({
    name: 'SnViewer',
    props: {
        ...commonProps,
        /** 要显示的文档（文档 JSON）。不认识的节点显示占位文字 */
        doc: { type: Object as PropType<DocNode | null>, default: null },
    },
    setup(props, { expose }) {
        const { root, get, peek } = useCore(props, createViewer, 'SnViewer');
        const show = () => peek()?.setDocument(props.doc ?? { type: 'doc', content: [] });
        // useCore 的 onMounted 先注册，所以到这里核心已经建好了
        onMounted(show);
        // 文档整体替换时重画。不做深度监听：正文可能很大，而且只读场景下不会就地修改
        watch(() => props.doc, show);
        const exposed: ViewerExposed = {
            loadExternalMedia: () => get().loadExternalMedia(),
            getOutline: () => get().getOutline(),
            scrollToHeading: (id) => get().scrollToHeading(id),
        };
        expose(exposed);
        return () => h('div', { ref: root, class: 'sn-host sn-host-viewer' });
    },
});
