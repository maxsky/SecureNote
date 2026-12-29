// 换页面期间（包括按需下载页面的代码）算作「正在等」，顶部的加载进度条据此显示。见 features/shell/core/activity.ts。
import { defineNuxtPlugin, useRouter } from '#app';
import { beginActivity } from '../features/shell/core/activity';

export default defineNuxtPlugin(() => {
    const router = useRouter();
    let end: (() => void) | null = null;
    router.beforeEach(() => {
        end?.();
        end = beginActivity();
    });
    const finish = () => {
        end?.();
        end = null;
    };
    router.afterEach(finish);
    router.onError(finish);
});
