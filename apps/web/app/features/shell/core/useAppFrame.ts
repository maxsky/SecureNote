// 界面根组件的视图模型：启动失败时显示什么、明暗模式、前端版本过旧时的提示、Cloudflare Access 的验证过期时的提示。
import { useSessionStorage } from '@vueuse/core';
import { storeToRefs } from 'pinia';
import { computed } from 'vue';
import { retryBoot } from './boot';
import { useAppColorMode } from './color-mode';
import { useInstanceStore } from './instance.store';
import { SHELL_TEXT } from './texts';
import { CLIENT_VERSION, shouldPromptReload } from './version';

export function useAppFrame() {
    const { bootError, meta, accessRequired } = storeToRefs(useInstanceStore());
    const { isDark } = useAppColorMode();

    // 记在 sessionStorage 里：刷新之后还在，关掉标签页就忘记
    const acknowledgedVersion = useSessionStorage<string | null>('sn-update-acknowledged', null);
    const updateAvailable = computed(() =>
        shouldPromptReload(meta.value?.server_version, CLIENT_VERSION, acknowledgedVersion.value),
    );
    const acknowledge = () => {
        acknowledgedVersion.value = meta.value?.server_version ?? null;
    };
    /** 刷新页面以载入新版本的前端。先记下来，刷新后如果仍然不一致就不再提示 */
    function reloadForUpdate(): void {
        acknowledge();
        window.location.reload();
    }

    /** 刷新页面：Access 会先让人重新验证，再回到这里 */
    const reloadForAccess = () => window.location.reload();
    const dismissAccess = () => {
        accessRequired.value = false;
    };

    return {
        text: SHELL_TEXT,
        accessRequired,
        reloadForAccess,
        dismissAccess,
        bootError,
        retry: retryBoot,
        isDark,
        updateAvailable,
        reloadForUpdate,
        dismissUpdate: acknowledge,
    };
}
