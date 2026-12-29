// 分享页的视图模型：把 share-page.ts 里的流程接到路由、网址和浏览器上。
import type { EditorHost, OutlineItem } from '@securenote/editor';
import { createViewer, type Viewer } from '@securenote/editor/viewer';
import { useIntervalFn, useLocalStorage, useMediaQuery, usePreferredDark, useTitle } from '@vueuse/core';
import { computed, onBeforeUnmount, onMounted, type Ref, ref, shallowRef, watch } from 'vue';
import { useRoute } from 'vue-router';
import { formatDateTime } from '../../../utils/helper/time';
import { SOURCE_URL } from '../../shell/core/about';
import { createSharePage } from './share-page';
import { createSharePageGateway } from './share-page.gateway';
import { RETRYABLE_FAILURES, SHARE_PAGE_TEXT } from './texts';

/** 目录（D49）在宽屏上展开没有：只存在这个浏览器里。分享页不登录，和主人的设置无关 */
const OUTLINE_OPEN_KEY = 'securenote-share-outline-open';
/** 这么宽时目录放在正文右边：正文 780 + 间距 40 + 目录 240 + 两边的留白 */
const WIDE_OUTLINE_QUERY = '(min-width: 1100px)';

/** 分享访问 cookie 的有效期是一小时，隔这么久续一次 */
const KEEP_ALIVE_MS = 45 * 60 * 1000;

/**
 * `content` 是放正文的元素。正文由编辑器包的只读渲染器画进去：它是手写的，不带任何编辑功能，
 * 公式、图表、代码高亮在笔记里用到时才下载。
 */
export function useSharePage(content: Ref<HTMLElement | null>) {
    const route = useRoute();
    const shareId = typeof route.params.shareId === 'string' ? route.params.shareId : '';
    // 令牌在网址的 # 后面：它不会被浏览器发给服务器，也就不会出现在访问日志和 Referer 里
    const token = window.location.hash.replace(/^#/, '');

    const page = createSharePage({
        gateway: createSharePageGateway(),
        shareId,
        token,
        // Markdown 的解析器按需加载，富文本笔记用不到它
        parseMarkdown: async (markdown) => (await import('@securenote/editor/convert')).markdownToDoc(markdown).doc,
        redirect: (origin) => {
            const { pathname, search, hash } = window.location;
            window.location.replace(`${origin}${pathname}${search}${hash}`);
        },
        download: (url) => {
            const link = document.createElement('a');
            link.href = url;
            link.download = '';
            link.click();
        },
    });

    const isDark = usePreferredDark();
    const text = SHARE_PAGE_TEXT;

    const title = computed(() => page.document.value?.title || text.untitled);
    useTitle(computed(() => (page.phase.value === 'ready' ? title.value : 'SecureNote')));

    const updatedText = computed(() => {
        const document = page.document.value;
        return document ? text.updated(formatDateTime(document.updatedAt)) : '';
    });
    const expiresText = computed(() =>
        page.expiresAt.value === null ? '' : text.expires(formatDateTime(page.expiresAt.value)),
    );
    const failureText = computed(() => (page.failure.value ? text.failures[page.failure.value] : null));
    const canRetry = computed(() => page.failure.value !== null && RETRYABLE_FAILURES.has(page.failure.value));

    // ---------------------------------------------------------------- 正文

    let viewer: Viewer | null = null;

    /** 只读渲染器报告的目录，和正在看的是哪一节（D49）。分享页整页滚动，「正在看」按整页算 */
    const outline = shallowRef<OutlineItem[]>([]);
    const activeHeading = ref<string | null>(null);
    const viewerHost: EditorHost = {
        ...page.host,
        onOutlineChange: (items) => {
            outline.value = items;
        },
        onActiveHeadingChange: (id) => {
            activeHeading.value = id;
        },
    };

    function paint(): void {
        const document = page.document.value;
        const root = content.value;
        if (!document || !root) return;
        if (!viewer) {
            viewer = createViewer(root, viewerHost);
            // 分享页始终加载外部图片和媒体：「点击后加载」是主人自己的浏览偏好，不适用于访客
            viewer.setExternalMedia('always');
        }
        viewer.setTheme(isDark.value ? 'dark' : 'light');
        viewer.setCapabilities({ attachments: page.attachments.value, blocked: page.blocked.value });
        viewer.setDocument(document.doc);
    }

    // 放正文的元素在内容就绪之后才出现在页面上，所以等它和文档都有了再画
    watch([content, page.document], paint, { flush: 'post' });
    watch(isDark, (dark) => viewer?.setTheme(dark ? 'dark' : 'light'));

    onMounted(() => void page.load());
    onBeforeUnmount(() => {
        viewer?.destroy();
        viewer = null;
    });

    // 页面开着的时候定期给访问 cookie 续期。标签页在后台时不续，回到前台后下一次再续
    useIntervalFn(() => {
        if (document.visibilityState === 'visible') void page.keepAlive();
    }, KEEP_ALIVE_MS);

    return {
        text,
        isDark,
        phase: page.phase,
        title,
        updatedText,
        expiresText,
        newerSchema: computed(() => page.document.value?.newerSchema === true),
        failureText,
        canRetry,
        password: page.password,
        passwordError: page.passwordError,
        submitting: page.submitting,
        submitPassword: page.submitPassword,
        retry: page.load,
        /** 底部「源代码」链接的地址。构建时没有取到时为 null，只显示「由 SecureNote 提供」 */
        sourceUrl: SOURCE_URL,
        outline,
        activeHeading,
        /** 点了目录里的一项：页面滚到那个标题（不改地址） */
        jumpToHeading: (id: string): void => viewer?.scrollToHeading(id),
        /** 宽屏时目录那一栏展开着。默认展开 */
        outlineOpen: useLocalStorage(OUTLINE_OPEN_KEY, true),
        wideOutline: useMediaQuery(WIDE_OUTLINE_QUERY),
    };
}
