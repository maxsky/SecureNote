// 解锁界面的视图模型：二级密码或恢复密钥（docs/07-auth.md 第 7.2 节）。
import { storeToRefs } from 'pinia';
import { computed, reactive, ref } from 'vue';
import { useRouter } from 'vue-router';
import { isWebAuthnAvailable } from '../../passkeys/core/webauthn';
import { isWrongSecret } from '../../shell/core/api';
import { useConfirm } from '../../shell/core/confirm';
import { ROUTE } from '../../shell/core/navigation';
import { describeVaultError, describeVaultPasskeyError, VAULT_TEXT } from './texts';
import type { UnlockStage } from './vault-controller';
import { useVaultStore } from './vault.store';

export function useVaultUnlock() {
    const text = VAULT_TEXT.unlock;
    const router = useRouter();
    const vault = useVaultStore();
    const confirm = useConfirm();
    const { lockReason, passkeyUnlock } = storeToRefs(vault);

    const form = reactive<{ mode: 'password' | 'recovery'; password: string; recoveryKey: string }>({
        mode: 'password',
        password: '',
        recoveryKey: '',
    });
    const fieldError = ref<string | null>(null);
    const errorMessage = ref<string | null>(null);
    const submitting = ref(false);
    /** 正在用哪种办法解锁：表单（二级密码或恢复密钥），还是 Passkey */
    const method = ref<'form' | 'passkey' | null>(null);
    /** 有登记过、建立了密钥槽的 Passkey，而且这个浏览器能用：多一个「用 Passkey 解锁」 */
    const canUsePasskey = computed(() => passkeyUnlock.value && isWebAuthnAvailable());
    const stage = ref<UnlockStage | null>(null);

    /** 为什么上了锁（闲置、后台、另一个标签页……）。刚打开页面时没有 */
    const reasonText = computed(() => (lockReason.value ? text.reason[lockReason.value] : ''));
    /** 派生密钥要算一两秒，之后还要拉取和解密：按钮上显示进行到哪一步 */
    const stageText = computed(() => (stage.value ? text.stage[stage.value] : null));

    function switchMode(mode: 'password' | 'recovery'): void {
        Object.assign(form, { mode, password: '', recoveryKey: '' });
        fieldError.value = null;
        errorMessage.value = null;
    }

    async function submit(): Promise<void> {
        if (submitting.value) return;
        errorMessage.value = null;
        const mode = form.mode;
        // 口令原样使用，不裁剪空白；恢复密钥里的空白在解析时忽略
        const empty = mode === 'password' ? form.password === '' : form.recoveryKey.trim() === '';
        fieldError.value = empty ? (mode === 'password' ? text.passwordRequired : text.recoveryRequired) : null;
        if (empty) return;

        submitting.value = true;
        method.value = 'form';
        const onStage = (next: UnlockStage): void => {
            stage.value = next;
        };
        try {
            if (mode === 'password') await vault.unlockWithPassword(form.password, onStage);
            else await vault.unlockWithRecoveryKey(form.recoveryKey, onStage);
            // 解锁成功后页面换成里面的内容，这个界面随之消失
            Object.assign(form, { password: '', recoveryKey: '' });
            if (mode === 'recovery') void offerNewPassword();
        } catch (error) {
            errorMessage.value = describeVaultError(error, mode);
            // 输错了就清掉，重新输入；断网、服务器出错时留着（isWrongSecret）。恢复密钥很长，不清
            if (mode === 'password' && isWrongSecret(error)) form.password = '';
        } finally {
            submitting.value = false;
            method.value = null;
            stage.value = null;
        }
    }

    /** 用恢复密钥解锁的多半是忘了二级密码：问一次要不要现在设个新的。不等它，解锁已经完成了 */
    async function offerNewPassword(): Promise<void> {
        const agreed = await confirm({
            title: text.newPasswordTitle,
            message: text.newPasswordMessage,
            confirmText: text.newPasswordConfirm,
            cancelText: text.newPasswordLater,
        });
        if (!agreed) return;
        vault.resetWithRecovery = true;
        await router.push({ name: ROUTE.settings, params: { section: 'security', part: 'vault' } });
    }

    /** 用 Passkey 解锁：全程不输入二级密码。在认证器那里取消时留在这个界面，不算失败。 */
    async function unlockWithPasskey(): Promise<void> {
        if (submitting.value) return;
        errorMessage.value = null;
        fieldError.value = null;
        submitting.value = true;
        method.value = 'passkey';
        try {
            await vault.unlockWithPasskey((next) => {
                stage.value = next;
            });
            Object.assign(form, { password: '', recoveryKey: '' });
        } catch (error) {
            errorMessage.value = describeVaultPasskeyError(error);
        } finally {
            submitting.value = false;
            method.value = null;
            stage.value = null;
        }
    }

    return {
        text,
        form,
        fieldError,
        errorMessage,
        submitting,
        method,
        stageText,
        reasonText,
        switchMode,
        submit,
        canUsePasskey,
        unlockWithPasskey,
        /** 两样都丢了：去设置 · 安全 · 私密笔记本里重建 */
        forgotAll: () => router.push({ name: ROUTE.settings, params: { section: 'security', part: 'vault' } }),
    };
}
