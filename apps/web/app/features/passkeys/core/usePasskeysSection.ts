// 设置 · 安全 · Passkey：列出、添加、改名、删除（docs/07-auth.md 第 5 节）。
import type { Passkey } from '@securenote/api-contract';
import { computed, onMounted, reactive, ref } from 'vue';
import { ReauthCancelledError, useReauthGuard } from '../../settings/core/reauth';
import { useConfirm } from '../../shell/core/confirm';
import { useNotify } from '../../shell/core/notify';
import { formatListTime } from '../../../utils/helper/time';
import { passkeysGateway } from './passkeys.gateway';
import { registerPasskey } from './passkeys.service';
import { describePasskeyError, PASSKEY_NAME_MAX, PASSKEY_TEXT } from './texts';
import { createCredential, getCredential, isWebAuthnAvailable, PasskeyCancelledError } from './webauthn';

/** 列表里一个 Passkey 的说明：能做什么、什么时候加的、最近什么时候用过。 */
export function describePasskey(passkey: Passkey, now: number = Date.now()) {
    const text = PASSKEY_TEXT;
    return {
        ability: passkey.has_keyslot ? text.unlockReady : passkey.prf_capable ? text.canUnlock : text.loginOnly,
        times: [
            text.created(formatListTime(passkey.created_at, now)),
            passkey.last_used_at === null ? text.neverUsed : text.lastUsed(formatListTime(passkey.last_used_at, now)),
        ].join(' · '),
    };
}

export function usePasskeysSection() {
    const text = PASSKEY_TEXT;
    const notify = useNotify();
    const confirm = useConfirm();
    const guard = useReauthGuard();
    const supported = isWebAuthnAvailable();

    const passkeys = ref<Passkey[]>([]);
    const loading = ref(false);
    const busyId = ref<string | null>(null);
    /** 输入名称的对话框：添加时 id 为 null，改名时是那个 Passkey 的 id */
    const dialog = reactive({ show: false, id: null as string | null, name: '', submitting: false });
    const nameError = computed(() => (dialog.name.trim() === '' ? text.nameRequired : null));

    const report = (error: unknown): void => {
        if (error instanceof ReauthCancelledError) return;
        const message = describePasskeyError(error);
        if (message) notify.error(message);
    };

    async function load(): Promise<void> {
        loading.value = true;
        try {
            passkeys.value = await passkeysGateway.list();
        } catch (error) {
            report(error);
        } finally {
            loading.value = false;
        }
    }

    const openAdd = () => Object.assign(dialog, { show: true, id: null, name: '', submitting: false });
    const openRename = (passkey: Passkey) =>
        Object.assign(dialog, { show: true, id: passkey.id, name: passkey.name, submitting: false });
    const closeDialog = () => {
        if (!dialog.submitting) dialog.show = false;
    };

    async function submitDialog(): Promise<void> {
        if (dialog.submitting || nameError.value) return;
        const name = dialog.name.trim().slice(0, PASSKEY_NAME_MAX);
        dialog.submitting = true;
        try {
            if (dialog.id === null) {
                // 登记要求最近再次验证过：被要求时先弹出主密码的输入框，再重新来一遍
                await guard(() =>
                    registerPasskey(
                        { gateway: passkeysGateway, authenticator: { create: createCredential, get: getCredential } },
                        name,
                    ),
                );
                notify.success(text.added);
            } else {
                await passkeysGateway.update(dialog.id, { name });
                notify.success(text.renamed);
            }
            dialog.show = false;
            await load();
        } catch (error) {
            if (dialog.id === null && error instanceof PasskeyCancelledError) notify.info(text.addNotFinished);
            else report(error);
        } finally {
            dialog.submitting = false;
        }
    }

    async function remove(passkey: Passkey): Promise<void> {
        if (busyId.value) return;
        const agreed = await confirm({
            title: text.removeTitle,
            message: text.removeMessage(passkey.name),
            confirmText: text.remove,
            danger: true,
        });
        if (!agreed) return;
        busyId.value = passkey.id;
        try {
            await guard(() => passkeysGateway.remove(passkey.id));
            notify.success(text.removed);
            await load();
        } catch (error) {
            report(error);
        } finally {
            busyId.value = null;
        }
    }

    onMounted(load);

    return {
        text,
        supported,
        passkeys,
        loading,
        busyId,
        dialog,
        nameError,
        nameMax: PASSKEY_NAME_MAX,
        describe: (passkey: Passkey) => describePasskey(passkey),
        openAdd,
        openRename,
        closeDialog,
        submitDialog,
        remove,
        reload: load,
    };
}
