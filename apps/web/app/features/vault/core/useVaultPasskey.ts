// 设置 · Passkey 里每一行的「用于解锁私密笔记本」（docs/07-auth.md 第 5.2 节）。
//
// Passkey 的分区（features/passkeys）不认识私密笔记本，它只在每一行留了一个位置；
// 这个操作属于私密笔记本：要用到手里的 Vault Key，所以只在这个标签页已经解锁时出现。
import type { Passkey } from '@securenote/api-contract';
import { storeToRefs } from 'pinia';
import { computed, ref, type Ref } from 'vue';
import { useNotify } from '../../shell/core/notify';
import { describeVaultPasskeyError, VAULT_TEXT } from './texts';
import { PasskeyPrfUnavailableError } from './vault-passkey';
import { useVaultStore } from './vault.store';

export function useVaultPasskey(passkey: Ref<Passkey>, changed: () => void) {
    const text = VAULT_TEXT.passkey;
    const vault = useVaultStore();
    const notify = useNotify();
    const { phase } = storeToRefs(vault);
    const busy = ref(false);

    /** 认证器确认过能给出 PRF 输出、还没有密钥槽，而且这个标签页解锁着 */
    const available = computed(
        () => vault.capable && phase.value === 'unlocked' && passkey.value.prf_capable && !passkey.value.has_keyslot,
    );

    async function enroll(): Promise<void> {
        if (busy.value) return;
        busy.value = true;
        try {
            await vault.addPasskeySlot(passkey.value);
            notify.success(text.enrolled);
            changed();
        } catch (error) {
            // 它给不出 PRF 输出：已经被改标成「仅可登录」，列表要跟着变
            if (error instanceof PasskeyPrfUnavailableError) changed();
            const message = describeVaultPasskeyError(error, passkey.value.name);
            if (message) notify.error(message);
        } finally {
            busy.value = false;
        }
    }

    return { text, available, busy, enroll };
}
