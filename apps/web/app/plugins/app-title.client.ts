// 浏览器标签页上的标题跟着笔记本的标题走。
// 访客看到的分享页不在此列：它不读实例信息，标题由它自己设（见 features/share-page）。
//
// 自定义的标题只给已登录的请求（服务端的 /api/v1/meta）：登录、认领、重置主密码这几页一律是 SecureNote。
// 登录之后重新读一次实例信息拿到它；登出之后换回默认的。
import { defineNuxtPlugin, useRoute } from '#app';
import { storeToRefs } from 'pinia';
import { watch, watchEffect } from 'vue';
import { useSessionStore } from '../features/auth/core/session.store';
import { DEFAULT_APP_TITLE, useAppTitle } from '../features/shell/core/app-title';
import { useInstanceStore } from '../features/shell/core/instance.store';
import { ROUTE } from '../features/shell/core/navigation';

/** 还没登录时看到的几页 */
const SIGNED_OUT_PAGES = new Set<unknown>([ROUTE.login, ROUTE.setup, ROUTE.recover]);

export default defineNuxtPlugin(() => {
    const title = useAppTitle();
    const route = useRoute();
    const instance = useInstanceStore();
    const { session } = storeToRefs(useSessionStore());

    watchEffect(() => {
        if (route.meta.standalone) return;
        document.title = SIGNED_OUT_PAGES.has(route.name) ? DEFAULT_APP_TITLE : title.value;
    });

    watch(
        () => session.value?.id ?? null,
        (id, previous) => {
            if (id === previous || !instance.meta) return;
            if (id === null) instance.setTitle(DEFAULT_APP_TITLE);
            // 启动时带着会话读到的实例信息里已经是自定义的标题，不用再读
            else if (instance.meta.title === DEFAULT_APP_TITLE) void instance.load().catch(() => undefined);
        },
    );
});
