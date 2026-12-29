// 主界面的视图模型。本次只有外壳：当前会话的信息和登出。
import { useDateFormat } from '@vueuse/core';
import { storeToRefs } from 'pinia';
import { computed, ref } from 'vue';
import { useRouter } from 'vue-router';
import { useSessionStore } from '../../auth/core/session.store';
import { useScreenLockStore } from '../../lock/core/screen-lock.store';
import { usePreferencesStore } from '../../settings/core/preferences.store';
import { formatShortcut } from '../../../utils/helper/shortcut';
import { useConfirm } from './confirm';
import { confirmLogout, runLogoutCleanup } from './logout-guard';
import { ROUTE } from './navigation';
import { SHORTCUTS, showShortcutHelp } from './shortcuts';
import { useNotify } from './notify';
import { describeCommonError, SHELL_TEXT } from './texts';
import { useWriteProtectionNotice } from './useWriteProtectionNotice';

export function useHomePage() {
    const router = useRouter();
    const notify = useNotify();
    const confirm = useConfirm();
    const sessionStore = useSessionStore();
    const { session, setupTokenReminder } = storeToRefs(sessionStore);

    const deviceName = computed(() => session.value?.device_name ?? '');
    // 接口里的时间是 UTC 的 Unix 毫秒，换算成本地时间只在显示时进行
    const expiresAt = useDateFormat(
        computed(() => session.value?.expires_at ?? 0),
        'YYYY-MM-DD HH:mm',
    );
    const loggingOut = ref(false);

    async function logout(): Promise<void> {
        if (loggingOut.value) return;
        loggingOut.value = true;
        try {
            // 登出会清掉这台设备上的草稿。还有没存上的改动时先问一句
            if (!(await confirmLogout(confirm))) return;
            await sessionStore.logout();
            // 会话一结束就会清（见 plugins/note-cache.client.ts）；这里等它清完再离开主界面
            await runLogoutCleanup('logout');
            notify.success(SHELL_TEXT.session.loggedOut);
            await router.replace({ name: ROUTE.login });
        } catch (error) {
            notify.error(describeCommonError(error));
        } finally {
            loggingOut.value = false;
        }
    }

    function dismissSetupTokenReminder(): void {
        setupTokenReminder.value = false;
    }

    const screenLock = useScreenLockStore();
    const preferences = usePreferencesStore();

    return {
        text: SHELL_TEXT,
        /** 顶栏上的「锁屏」，悬停时提示快捷键 */
        lockScreen: () => screenLock.lock('manual'),
        lockHint: computed(() =>
            SHELL_TEXT.home.lockHint(formatShortcut(preferences.preferences.lock_shortcut).join(' + ')),
        ),
        openShortcutHelp: () => void showShortcutHelp.trigger(),
        helpHint: SHELL_TEXT.home.helpHint(formatShortcut(SHORTCUTS.help).join(' + ')),
        deviceName,
        expiresAt,
        loggingOut,
        logout,
        setupTokenReminder,
        dismissSetupTokenReminder,
        writeProtection: useWriteProtectionNotice(),
    };
}
