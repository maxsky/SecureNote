// 截图的图片预览：PhotoSwipe 5 的一层包装。手机上左右滑动切换、双指缩放、双击放大，桌面上方向键切换、Esc 关闭。
// 一组里的缩略图（gallery 里带原图宽高的链接，components/ShotImage.vue）连着切换。
// 这里只载入很小的 Lightbox（监听缩略图的点击）；核心和样式点开时才载入（core.ts）。
// 按钮的提示文字、计数、读屏软件读的名字、加载失败的提示跟着页面的语言（texts 的 lightbox）。
import PhotoSwipeLightbox from 'photoswipe/lightbox';
import { onBeforeUnmount, watch, type Ref, type ShallowRef } from 'vue';
import type { SiteText } from '~/composables/useSiteText';

export type LightboxText = SiteText['lightbox'];

/** 缩略图：链接上带着原图宽高的 */
const THUMBNAIL = 'a[data-pswp-width]';

/** 图片四周留的空：上面是按钮栏（PhotoSwipe 的按钮高 60），下面是说明（lightbox.css 的 .pswp__caption 同高） */
const PADDING = { top: 60, bottom: 64, left: 16, right: 16 };

function createLightbox(gallery: HTMLElement, text: LightboxText): PhotoSwipeLightbox {
    const lightbox = new PhotoSwipeLightbox({
        gallery,
        children: THUMBNAIL,
        pswpModule: () => import('./core'),
        mainClass: 'site-lightbox',
        // 背景不透明：后面的页面（尤其是深色的缩略图）不从说明和按钮后面透出来
        bgOpacity: 1,
        padding: PADDING,
        // 焦点由下面的 destroy 还给点开的那张缩略图。PhotoSwipe 自带的只还给打开前有焦点的元素，
        // 而 Safari 里点链接不会让它获得焦点
        returnFocus: false,
        // 计数换成下面自己的，带上这种语言的提示文字
        counter: false,
        closeTitle: text.close,
        zoomTitle: text.zoom,
        arrowPrevTitle: text.previous,
        arrowNextTitle: text.next,
        errorMsg: text.error,
    });

    lightbox.on('uiRegister', () => {
        const pswp = lightbox.pswp;
        if (!pswp) return;
        pswp.element?.setAttribute('aria-label', text.dialog);
        pswp.element?.setAttribute('aria-modal', 'true');
        pswp.scrollWrap?.setAttribute('aria-roledescription', text.carousel);
        for (const holder of pswp.mainScroll.itemHolders) holder.el.setAttribute('aria-roledescription', text.slide);

        // 计数：显示「2 / 17」，悬停提示是这种语言的整句。只有一张时 PhotoSwipe 的样式把它藏起来
        pswp.ui?.registerElement({
            name: 'site-counter',
            className: 'pswp__counter',
            order: 5,
            onInit: (element, current) => {
                current.on('change', () => {
                    const index = current.currIndex + 1;
                    const total = current.getNumItems();
                    element.textContent = `${index} / ${total}`;
                    element.title = text.counter(index, total);
                });
            },
        });
        // 说明：就是缩略图下面那行字（ShotImage 把它同时用作图片的 alt，PhotoSwipe 读进了 data.alt）
        pswp.ui?.registerElement({
            name: 'site-caption',
            className: 'pswp__caption',
            appendTo: 'root',
            order: 9,
            onInit: (element, current) => {
                current.on('change', () => {
                    element.textContent = current.currSlide?.data.alt ?? '';
                });
            },
        });
    });

    let opener: HTMLElement | undefined;
    lightbox.on('afterInit', () => {
        opener = lightbox.pswp?.currSlide?.data.element;
    });
    lightbox.on('destroy', () => {
        opener?.focus({ preventScroll: true });
        opener = undefined;
    });

    lightbox.init();
    return lightbox;
}

/** gallery 挂上之后开始监听里面缩略图的点击；语言变了换一套文字重建，卸载时关掉 */
export function useLightbox(gallery: Readonly<ShallowRef<HTMLElement | null>>, text: Readonly<Ref<LightboxText>>) {
    let lightbox: PhotoSwipeLightbox | undefined;
    const stop = () => {
        lightbox?.destroy();
        lightbox = undefined;
    };
    watch(
        [gallery, text],
        ([element, current]) => {
            stop();
            if (element) lightbox = createLightbox(element, current);
        },
        { immediate: true },
    );
    onBeforeUnmount(stop);
}
