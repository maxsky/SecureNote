// 启动时把接口错误的统一处理接到接口客户端上。判断逻辑在 features/shell/core/api-guard.ts。
import { defineNuxtPlugin, useRouter } from '#app';
import { useSessionStore } from '../features/auth/core/session.store';
import { useScreenLockStore } from '../features/lock/core/screen-lock.store';
import { observeApiErrors } from '../features/shell/core/api';
import { createApiGuard } from '../features/shell/core/api-guard';
import { useInstanceStore } from '../features/shell/core/instance.store';
import { signalVaultLocked } from '../features/shell/core/vault-signal';

export default defineNuxtPlugin(() => {
    const router = useRouter();
    observeApiErrors(
        createApiGuard({
            isAuthenticated: () => useSessionStore().isAuthenticated,
            clearSession: () => useSessionStore().clear(),
            currentRoute: () => {
                const route = router.currentRoute.value;
                return { fullPath: route.fullPath, isPublic: route.meta.public === true };
            },
            redirect: (path) => void router.replace(path),
            markWriteProtected: (retryAfter) => useInstanceStore().markWriteProtected(retryAfter),
            markQuotaExhausted: (retryAfter) => useInstanceStore().markQuotaExhausted(retryAfter),
            vaultLocked: signalVaultLocked,
            sessionLocked: () => useScreenLockStore().requestRefused(),
            accessRequired: () => {
                useInstanceStore().accessRequired = true;
            },
        }),
    );
});
