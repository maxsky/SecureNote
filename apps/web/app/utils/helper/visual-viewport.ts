// 可见区域（visual viewport）：手机上弹出软键盘时，页面真正能看到的是键盘上方的那一块。
//
// iOS 上键盘弹出时布局视口不变，只有可见区域变矮，而且页面可能被系统往上推（offsetTop 不再是 0）；
// Android 的 Chrome 默认也只改可见区域。所以要让一块内容贴着键盘，就把它摆在可见区域里：
// top 取 offsetTop，高度取 height。不支持 visualViewport 的浏览器退回到窗口的大小。
import { useEventListener, useWindowSize } from '@vueuse/core';
import { type Ref, ref } from 'vue';

export interface VisualViewportBox {
    /** 可见区域的高度（CSS 像素） */
    height: Readonly<Ref<number>>;
    /** 可见区域的上边离布局视口顶部有多远 */
    offsetTop: Readonly<Ref<number>>;
}

export function useVisualViewport(): VisualViewportBox {
    // 高度直接用 VueUse 的（type: 'visual' 读的就是 visualViewport.height）
    const { height } = useWindowSize({ type: 'visual' });
    const viewport = typeof window === 'undefined' ? null : (window.visualViewport ?? null);
    const offsetTop = ref(viewport?.offsetTop ?? 0);
    if (viewport) {
        const update = () => {
            offsetTop.value = viewport.offsetTop;
        };
        useEventListener(viewport, 'resize', update, { passive: true });
        useEventListener(viewport, 'scroll', update, { passive: true });
    }
    return { height, offsetTop };
}
