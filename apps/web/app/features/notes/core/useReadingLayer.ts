// 全屏阅读接到页面上（D49）：浏览器的全屏、Esc、什么时候自动关掉、背后的界面不能用键盘碰到。
// 流程本身在 reading-layer.ts。两套界面共用，阅读层长什么样由界面画。
//
// 铺满屏幕用的是整个页面（document.documentElement）的全屏，不是阅读层这个元素的：界面库的提示、悬浮说明
// 都放在 body 下面，只让阅读层全屏的话它们就看不见了。阅读层本来就盖住整个界面，看起来没有分别。
// 浏览器不支持（iPhone 的 Safari）、或者页面不允许全屏时只有窗口内这一种，界面上不显示切换的按钮。
import type { DocumentInput, EditorHost, ExternalMediaInfo, OutlineItem } from '@securenote/editor';
import { type EventHookOn, useFullscreen } from '@vueuse/core';
import { computed, onBeforeUnmount, type Ref, ref, shallowRef, watch } from 'vue';
import { useScreenLockStore } from '../../lock/core/screen-lock.store';
import { onLeavingEscape } from './escape';
import { createReadingLayer, toReadingDocument } from './reading-layer';

/** Nuxt 应用的根。阅读层开着时它整个不可操作（inert），键盘和读屏软件碰不到背后的界面 */
const APP_ROOT_ID = '__nuxt';

export interface ReadingLayerOptions {
    /** 编辑栏打开着的笔记。换了一篇就关 */
    noteId: Readonly<Ref<string | null>>;
    /** 这一篇还在、内容能显示。变成 false（被删、进回收站、重新载入）就关 */
    present: Readonly<Ref<boolean>>;
    /** 编辑器里此刻的内容（包括还没保存的改动） */
    read(): Promise<DocumentInput>;
    /** 编辑栏收起了（登出、私密笔记本上锁）。这时也关 */
    onEnded: EventHookOn<void>;
    /** 对话框、菜单开着：这时的 Esc 是关它们的 */
    overlayOpen(): boolean;
    /** 只读渲染器的宿主接口：附件、链接（和编辑器的一样，按笔记所在的空间）。目录、外部媒体的回调这里加上 */
    host: EditorHost;
}

/** 浏览器允许这个页面全屏（在不允许全屏的内嵌页里是 false）。没有这个属性的老浏览器按允许算 */
function fullscreenAllowed(): boolean {
    const doc = document as Document & { webkitFullscreenEnabled?: boolean };
    return doc.fullscreenEnabled ?? doc.webkitFullscreenEnabled ?? true;
}

export function useReadingLayer(options: ReadingLayerOptions) {
    const screen = useFullscreen(undefined, { autoExit: true });
    const layer = createReadingLayer({
        read: async () => toReadingDocument(await options.read()),
        fullscreen: {
            active: () => screen.isFullscreen.value,
            enter: screen.enter,
            exit: screen.exit,
        },
        now: () => performance.now(),
    });
    watch(screen.isFullscreen, (active) => layer.fullscreenChanged(active));

    const isOpen = computed(() => layer.phase.value !== 'closed');

    // 阅读层自己的目录：只读渲染器报的，和编辑器的那份分开（滚的是阅读层，正在看的那一节各算各的）
    const outline = shallowRef<OutlineItem[]>([]);
    const activeHeading = ref<string | null>(null);
    // 外部媒体也是只读渲染器自己报的：编辑页上「全部加载」过，阅读层里还是占位，要在这里再点一次
    const externalMedia = ref<ExternalMediaInfo>({ total: 0, pending: 0 });
    const host: EditorHost = {
        ...options.host,
        onOutlineChange: (items) => {
            outline.value = items;
        },
        onActiveHeadingChange: (id) => {
            activeHeading.value = id;
        },
        onExternalMediaChange: (info) => {
            externalMedia.value = info;
        },
    };
    watch(isOpen, (open) => {
        if (open) return;
        outline.value = [];
        activeHeading.value = null;
        externalMedia.value = { total: 0, pending: 0 };
    });
    /** 打开阅读层的那个按钮：用户自己关掉时焦点回到它上面 */
    let opener: HTMLElement | null = null;

    function setBackgroundInert(inert: boolean): void {
        document.getElementById(APP_ROOT_ID)?.toggleAttribute('inert', inert);
    }
    // 同步切换：关掉时焦点要马上回到背后的按钮上，背后还是 inert 的话聚焦不了
    watch(isOpen, setBackgroundInert, { flush: 'sync' });

    // 锁屏（包括正在锁、页面先盖住的那一下）、换笔记、笔记没了、编辑栏收起：立刻关，不等下一轮渲染
    const screenLock = useScreenLockStore();
    watch(
        () => screenLock.locked || screenLock.covered,
        (hidden) => {
            if (hidden) layer.close();
        },
        { flush: 'sync' },
    );
    watch(options.noteId, () => layer.close(), { flush: 'sync' });
    watch(
        options.present,
        (present) => {
            if (!present) layer.close();
        },
        { flush: 'sync' },
    );
    options.onEnded(() => layer.close());

    /** 用户自己关掉（按钮、Esc）：焦点回到打开它的按钮 */
    function closeByUser(): void {
        layer.close();
        const target = opener;
        opener = null;
        if (target?.isConnected) target.focus();
    }

    onLeavingEscape(options.overlayOpen, () => {
        if (!isOpen.value) return false;
        const wasFullscreen = screen.isFullscreen.value;
        layer.escape();
        if (!wasFullscreen && !isOpen.value) closeByUser();
        return true;
    });

    onBeforeUnmount(() => {
        layer.close();
        setBackgroundInert(false);
    });

    return {
        phase: layer.phase,
        doc: layer.doc,
        isOpen,
        /** 交给只读渲染器的宿主接口 */
        host,
        outline,
        activeHeading,
        /** 阅读层里还没加载的外部媒体（「点击后加载」时） */
        externalMedia,
        /** 有「铺满屏幕」的按钮 */
        canFillScreen: computed(() => screen.isSupported.value && fullscreenAllowed()),
        /** 正铺满屏幕 */
        filling: screen.isFullscreen,
        open: (): void => {
            if (!options.present.value) return;
            opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
            void layer.open();
        },
        close: closeByUser,
        retry: () => void layer.retry(),
        toggleFullscreen: () => void layer.toggleFullscreen(),
    };
}

export type ReadingLayerModel = ReturnType<typeof useReadingLayer>;
