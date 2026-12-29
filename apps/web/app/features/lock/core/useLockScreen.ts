// 锁屏界面的视图模型：主密码或 Passkey 解锁，或者干脆登出。
import { storeToRefs } from 'pinia';
import { computed, reactive, ref } from 'vue';
import { useRouter } from 'vue-router';
import { useSessionStore } from '../../auth/core/session.store';
import { describeAuthError } from '../../auth/core/texts';
import { describePasskeyError } from '../../passkeys/core/texts';
import { isWebAuthnAvailable } from '../../passkeys/core/webauthn';
import { isWrongSecret } from '../../shell/core/api';
import { useInstanceStore } from '../../shell/core/instance.store';
import { useConfirm } from '../../shell/core/confirm';
import { confirmLogout, runLogoutCleanup } from '../../shell/core/logout-guard';
import { ROUTE } from '../../shell/core/navigation';
import { describeCommonError } from '../../shell/core/texts';
import { useScreenLockStore } from './screen-lock.store';
import { LOCK_TEXT } from './texts';

export function useLockScreen() {
    const text = LOCK_TEXT;
    const router = useRouter();
    const store = useScreenLockStore();
    const sessionStore = useSessionStore();
    const instance = useInstanceStore();
    const confirm = useConfirm();
    const { locked, reason } = storeToRefs(store);

    const form = reactive({ password: '' });
    const fieldError = ref<string | null>(null);
    const errorMessage = ref<string | null>(null);
    /** 正在用哪种办法解锁 */
    const busy = ref<'password' | 'passkey' | 'logout' | null>(null);
    const passkeyAvailable = computed(() => instance.hasCapability('passkey') && isWebAuthnAvailable());
    const reasonText = computed(() => (reason.value ? text.reason[reason.value] : ''));

    async function submit(): Promise<void> {
        if (busy.value) return;
        errorMessage.value = null;
        // 口令原样使用，不裁剪空白
        fieldError.value = form.password === '' ? text.passwordRequired : null;
        if (fieldError.value) return;
        busy.value = 'password';
        try {
            await store.unlockWithPassword(form.password);
            form.password = '';
        } catch (error) {
            errorMessage.value = describeAuthError(error, 'login');
            // 密码不对、被锁定时清空重新输；断网、服务器出错时留着（isWrongSecret）
            if (isWrongSecret(error)) form.password = '';
        } finally {
            busy.value = null;
        }
    }

    async function unlockWithPasskey(): Promise<void> {
        if (busy.value) return;
        errorMessage.value = null;
        busy.value = 'passkey';
        try {
            await store.unlockWithPasskey();
        } catch (error) {
            errorMessage.value = describePasskeyError(error);
        } finally {
            busy.value = null;
        }
    }

    async function logout(): Promise<void> {
        if (busy.value) return;
        busy.value = 'logout';
        try {
            // 和首页的登出一样，有没存上的改动时先问一句。锁着时笔记存不上（服务端返回 423），
            // 在别的标签页锁屏时，这里的改动正好只在本机的草稿里，登出会把它们清掉
            if (!(await confirmLogout(confirm))) return;
            await sessionStore.logout();
            await runLogoutCleanup('logout');
            store.reset();
            await router.replace({ name: ROUTE.login });
        } catch (error) {
            errorMessage.value = describeCommonError(error);
        } finally {
            busy.value = null;
        }
    }

    return {
        text,
        locked,
        reasonText,
        deviceName: computed(() => sessionStore.session?.device_name ?? ''),
        origin: window.location.origin,
        form,
        fieldError,
        errorMessage,
        busy,
        passkeyAvailable,
        submit,
        unlockWithPasskey,
        logout,
    };
}
