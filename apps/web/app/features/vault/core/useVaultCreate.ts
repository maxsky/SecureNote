// 创建向导的视图模型：设置二级密码 → 保存恢复密钥 → 确认抄对了 → 提交。
//
// 密钥、恢复密钥、两个密钥槽都在第一步里在本机生成好；直到最后一步确认通过，才向服务端提交
// （POST /vault）。中途放弃的话服务端什么都不知道，生成的东西清零丢掉。
// 提交要求最近再次验证过身份，所以包在 settings/core/reauth.ts 的 guard 里：服务端要求时弹出主密码的输入框。
import { computed, onBeforeUnmount, reactive, ref } from 'vue';
import { ReauthCancelledError } from '../../settings/core/reauth';
import { useMasterPasswordReauth } from '../../settings/core/useReauth';
import { isApiError } from '../../shell/core/api';
import { useConfirm } from '../../shell/core/confirm';
import { useNotify } from '../../shell/core/notify';
import { describeVaultError, VAULT_TEXT } from './texts';
import {
    describeVaultPasswordStrength,
    type PreparedVault,
    validateVaultPassword,
    type VaultPasswordErrors,
} from './vault-setup';
import { useRecoveryKeyConfirm } from './useRecoveryKey';
import { useVaultStore } from './vault.store';

export type CreateStep = 'password' | 'recovery' | 'confirm';

const STEPS: readonly CreateStep[] = ['password', 'recovery', 'confirm'];

export function useVaultCreate() {
    const text = VAULT_TEXT.create;
    const vault = useVaultStore();
    const confirm = useConfirm();
    const notify = useNotify();
    const reauth = useMasterPasswordReauth();

    const step = ref<CreateStep>('password');
    const form = reactive({ password: '', passwordConfirm: '' });
    const fieldErrors = ref<VaultPasswordErrors>({});
    const errorMessage = ref<string | null>(null);
    const busy = ref(false);
    /** 「我已经保存好了」 */
    const saved = ref(false);
    /** 显示给主人看的恢复密钥。只在这个向导打开期间存在 */
    const recoveryKey = ref('');
    /** 第一步里生成好、等着提交的东西。里面有 Vault Key，不放进响应式状态 */
    let prepared: PreparedVault | null = null;

    const strength = computed(() => describeVaultPasswordStrength(form.password));
    const confirmation = useRecoveryKeyConfirm(recoveryKey);

    function discard(): void {
        prepared?.vaultKey.fill(0);
        prepared = null;
        recoveryKey.value = '';
        saved.value = false;
    }

    /** 第一步：检查二级密码，在本机生成密钥和恢复密钥。 */
    async function submitPassword(): Promise<void> {
        if (busy.value) return;
        errorMessage.value = null;
        fieldErrors.value = validateVaultPassword(form);
        if (Object.keys(fieldErrors.value).length > 0) return;
        if (strength.value.level === 'weak') {
            const agreed = await confirm({
                title: text.weakTitle,
                message: text.weakMessage,
                confirmText: text.weakConfirm,
                cancelText: text.weakCancel,
            });
            if (!agreed) return;
        }
        busy.value = true;
        try {
            if (await vault.sameAsMaster(form.password)) {
                fieldErrors.value = { password: VAULT_TEXT.password.sameAsMaster };
                return;
            }
            discard();
            prepared = await vault.prepareCreation(form.password);
            recoveryKey.value = prepared.recoveryKey;
            // 二级密码已经用完，不在页面上多留
            Object.assign(form, { password: '', passwordConfirm: '' });
            step.value = 'recovery';
        } catch (error) {
            errorMessage.value = describeVaultError(error);
        } finally {
            busy.value = false;
        }
    }

    /** 第二步 → 第三步：确认已经保存好了。 */
    function toConfirm(): void {
        if (!saved.value) return;
        confirmation.reset();
        step.value = 'confirm';
    }

    /** 回去再看一眼恢复密钥。 */
    function backToRecovery(): void {
        errorMessage.value = null;
        step.value = 'recovery';
    }

    /** 第三步：输入的几组对上了才提交。 */
    async function finish(): Promise<void> {
        if (busy.value || !prepared) return;
        errorMessage.value = null;
        if (!confirmation.check()) return;
        busy.value = true;
        try {
            await vault.commitCreation(prepared, reauth.guard);
            discard();
            notify.success(text.created);
            // 创建成功后直接是解锁态，页面换成里面的内容
        } catch (error) {
            if (error instanceof ReauthCancelledError) return;
            // 已经在别处创建过了：这一份作废，回到解锁界面
            if (isApiError(error) && error.code === 'conflict') {
                discard();
                notify.error(text.exists);
                await vault.refresh().catch(() => undefined);
                return;
            }
            errorMessage.value = describeVaultError(error);
        } finally {
            busy.value = false;
        }
    }

    /** 放弃：生成的东西全部丢掉，回到第一步。 */
    function cancel(): void {
        discard();
        errorMessage.value = null;
        step.value = 'password';
    }

    onBeforeUnmount(discard);

    return {
        text,
        passwordText: VAULT_TEXT.password,
        step,
        stepIndex: computed(() => STEPS.indexOf(step.value) + 1),
        form,
        fieldErrors,
        errorMessage,
        busy,
        strength,
        submitPassword,
        recoveryKey,
        saved,
        toConfirm,
        backToRecovery,
        confirmation,
        finish,
        cancel,
        reauthDialog: reauth.dialog,
        submitReauth: reauth.submit,
        cancelReauth: reauth.cancel,
    };
}
