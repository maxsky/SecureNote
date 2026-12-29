// 设置页「私密笔记本」分区的视图模型：没创建时说明它是什么并给出创建入口；
// 创建之后可以修改二级密码、重新生成恢复密钥（docs/06-crypto-spec.md 第 7 节）。
//
// 这两项都要求解锁态：除了服务端的要求，客户端也要手里有 Vault Key 才能用新的密钥重新加密它。
import { InvalidRecoveryKeyError } from '@securenote/crypto/lite';
import { storeToRefs } from 'pinia';
import { computed, onBeforeUnmount, onMounted, reactive, ref } from 'vue';
import { useRouter } from 'vue-router';
import { ReauthCancelledError, useReauthGuard } from '../../settings/core/reauth';
import { isApiError, isWrongSecret } from '../../shell/core/api';
import { useConfirm } from '../../shell/core/confirm';
import { ROUTE } from '../../shell/core/navigation';
import { useNotify } from '../../shell/core/notify';
import { formatDateTime } from '../../../utils/helper/time';
import { describeVaultError, VAULT_TEXT } from './texts';
import type { CurrentSecret } from './vault-controller';
import {
    describeVaultPasswordStrength,
    type PreparedRecovery,
    validateVaultPassword,
    type VaultPasswordErrors,
} from './vault-setup';
import { useRecoveryKeyConfirm } from './useRecoveryKey';
import { useVaultStore } from './vault.store';

/** idle：没在进行。verify：输入当前的二级密码。show：显示新的恢复密钥。confirm：确认抄对了。 */
export type RegenerateStep = 'idle' | 'verify' | 'show' | 'confirm';

export function useVaultSection() {
    const text = VAULT_TEXT.section;
    const vault = useVaultStore();
    const router = useRouter();
    const notify = useNotify();
    const confirm = useConfirm();
    const { phase, params } = storeToRefs(vault);
    const loadError = ref<string | null>(null);

    async function load(): Promise<void> {
        loadError.value = null;
        try {
            await vault.refresh();
        } catch (error) {
            loadError.value = describeVaultError(error);
        }
    }
    onMounted(() => void load());

    const info = computed(() =>
        params.value
            ? [
                  text.createdAt(formatDateTime(params.value.created_at)),
                  text.passwordChangedAt(formatDateTime(params.value.password_changed_at)),
              ]
            : [],
    );
    const openVault = () => router.push({ name: ROUTE.vault });

    /** 当前的二级密码不对时，服务端返回 401 */
    const wrongCurrent = (error: unknown): boolean => isApiError(error) && error.code === 'invalid_credentials';

    // ---------------------------------------------------------------- 修改二级密码

    /** current 是当前的二级密码；忘了的切到 recovery，输恢复密钥 */
    const passwordForm = reactive<{
        method: CurrentSecret['method'];
        current: string;
        password: string;
        passwordConfirm: string;
    }>({
        method: vault.resetWithRecovery ? 'recovery' : 'password',
        current: '',
        password: '',
        passwordConfirm: '',
    });
    vault.resetWithRecovery = false;
    const passwordErrors = ref<VaultPasswordErrors & { current?: string }>({});
    const passwordError = ref<string | null>(null);
    const changing = ref(false);
    const strength = computed(() => describeVaultPasswordStrength(passwordForm.password));

    function switchCurrent(): void {
        passwordForm.method = passwordForm.method === 'password' ? 'recovery' : 'password';
        passwordForm.current = '';
        passwordErrors.value = {};
        passwordError.value = null;
    }

    async function changePassword(): Promise<void> {
        if (changing.value) return;
        const recovery = passwordForm.method === 'recovery';
        passwordError.value = null;
        passwordErrors.value = {
            ...(passwordForm.current.trim() === ''
                ? { current: recovery ? VAULT_TEXT.unlock.recoveryRequired : text.currentRequired }
                : {}),
            ...validateVaultPassword(passwordForm),
        };
        if (Object.keys(passwordErrors.value).length > 0) return;
        if (strength.value.level === 'weak') {
            const agreed = await confirm({
                title: VAULT_TEXT.create.weakTitle,
                message: VAULT_TEXT.create.weakMessage,
                confirmText: VAULT_TEXT.create.weakConfirm,
                cancelText: VAULT_TEXT.create.weakCancel,
            });
            if (!agreed) return;
        }
        changing.value = true;
        try {
            if (await vault.sameAsMaster(passwordForm.password)) {
                passwordErrors.value = { password: VAULT_TEXT.password.sameAsMaster };
                return;
            }
            await vault.changePassword(
                { method: passwordForm.method, text: passwordForm.current },
                passwordForm.password,
            );
            Object.assign(passwordForm, { method: 'password', current: '', password: '', passwordConfirm: '' });
            notify.success(text.changed);
        } catch (error) {
            // 恢复密钥很长，写错了也留着改
            if (!recovery && isWrongSecret(error)) passwordForm.current = '';
            if (recovery && (wrongCurrent(error) || error instanceof InvalidRecoveryKeyError)) {
                passwordErrors.value = { current: describeVaultError(error, 'recovery') };
            } else if (wrongCurrent(error)) passwordErrors.value = { current: text.currentWrong };
            else passwordError.value = describeVaultError(error);
        } finally {
            changing.value = false;
        }
    }

    // ---------------------------------------------------------------- 重新生成恢复密钥

    const regenerate = reactive<{ step: RegenerateStep; current: string; error: string | null; busy: boolean }>({
        step: 'idle',
        current: '',
        error: null,
        busy: false,
    });
    /** 新的恢复密钥。只在这个流程进行期间存在 */
    const recoveryKey = ref('');
    const saved = ref(false);
    const confirmation = useRecoveryKeyConfirm(recoveryKey);
    /** 当前的二级密码派生的认证值，和已经在本机生成好、等着提交的恢复密钥槽 */
    let pending: { currentAuth: string; prepared: PreparedRecovery } | null = null;

    function resetRegenerate(): void {
        pending = null;
        recoveryKey.value = '';
        saved.value = false;
        Object.assign(regenerate, { step: 'idle', current: '', error: null, busy: false });
    }

    function startRegenerate(): void {
        resetRegenerate();
        regenerate.step = 'verify';
    }

    /** 第一步：核对当前的二级密码，然后在本机生成新的恢复密钥。此时还没有提交，旧的仍然有效。 */
    async function verifyRegenerate(): Promise<void> {
        if (regenerate.busy) return;
        regenerate.error = regenerate.current === '' ? text.currentRequired : null;
        if (regenerate.error) return;
        regenerate.busy = true;
        try {
            const currentAuth = await vault.verifyPassword(regenerate.current);
            const prepared = await vault.prepareRecovery();
            pending = { currentAuth, prepared };
            recoveryKey.value = prepared.recoveryKey;
            regenerate.current = '';
            regenerate.step = 'show';
        } catch (error) {
            regenerate.error = wrongCurrent(error) ? text.currentWrong : describeVaultError(error);
            if (isWrongSecret(error)) regenerate.current = '';
        } finally {
            regenerate.busy = false;
        }
    }

    function toConfirm(): void {
        if (!saved.value) return;
        confirmation.reset();
        regenerate.error = null;
        regenerate.step = 'confirm';
    }

    function backToShow(): void {
        regenerate.error = null;
        regenerate.step = 'show';
    }

    /** 最后一步：确认抄对了才提交。提交成功后旧的恢复密钥作废。 */
    async function finishRegenerate(): Promise<void> {
        if (regenerate.busy || !pending) return;
        regenerate.error = null;
        if (!confirmation.check()) return;
        regenerate.busy = true;
        try {
            await vault.commitRecovery(pending.currentAuth, pending.prepared);
            resetRegenerate();
            notify.success(text.regenerated);
        } catch (error) {
            regenerate.error = describeVaultError(error);
        } finally {
            regenerate.busy = false;
        }
    }

    onBeforeUnmount(resetRegenerate);

    // ---------------------------------------------------------------- 删除、重建

    const guard = useReauthGuard();
    const removing = ref(false);

    /** 服务端说里面还有内容：409，details 里是还剩多少 */
    const leftOf = (error: unknown): { notes: number; folders: number } | null =>
        isApiError(error) && error.code === 'conflict' && error.details.reason === 'vault_not_empty'
            ? { notes: Number(error.details.notes ?? 0), folders: Number(error.details.folders ?? 0) }
            : null;

    async function removeVault(): Promise<void> {
        if (removing.value) return;
        const agreed = await confirm({
            title: text.removeTitle,
            message: text.removeConfirm,
            confirmText: text.remove,
            danger: true,
        });
        if (!agreed) return;
        removing.value = true;
        try {
            await vault.remove(guard);
            notify.success(text.removed);
        } catch (error) {
            if (error instanceof ReauthCancelledError) return;
            const left = leftOf(error);
            notify.error(left ? text.notEmpty(left.notes, left.folders) : describeVaultError(error));
        } finally {
            removing.value = false;
        }
    }

    const resetDialog = reactive({
        show: false,
        phrase: '',
        running: false,
        left: null as { notes: number; folders: number } | null,
        error: null as string | null,
    });
    /** 输入的那句话对上了才能执行。原样比较，只忽略首尾的空白 */
    const resetReady = computed(() => resetDialog.phrase.trim() === text.resetPhrase);

    const openReset = () =>
        Object.assign(resetDialog, { show: true, phrase: '', running: false, left: null, error: null });
    const closeReset = () => {
        if (!resetDialog.running) resetDialog.show = false;
    };

    async function runReset(): Promise<void> {
        if (resetDialog.running || !resetReady.value) return;
        resetDialog.running = true;
        resetDialog.error = null;
        try {
            await vault.reset(guard, (left) => {
                resetDialog.left = left;
            });
            resetDialog.show = false;
            notify.success(text.resetDone);
            await openVault();
        } catch (error) {
            if (error instanceof ReauthCancelledError) return;
            resetDialog.error = describeVaultError(error);
        } finally {
            resetDialog.running = false;
        }
    }

    return {
        text,
        passwordText: VAULT_TEXT.password,
        removing,
        removeVault,
        resetDialog,
        resetReady,
        openReset,
        closeReset,
        runReset,
        phase,
        loadError,
        reload: load,
        info,
        openVault,
        lock: () => vault.lock('manual'),
        passwordForm,
        passwordErrors,
        passwordError,
        changing,
        strength,
        changePassword,
        switchCurrent,
        recoveryText: VAULT_TEXT.unlock,
        regenerate,
        recoveryKey,
        saved,
        confirmation,
        startRegenerate,
        verifyRegenerate,
        toConfirm,
        backToShow,
        finishRegenerate,
        cancelRegenerate: resetRegenerate,
    };
}
