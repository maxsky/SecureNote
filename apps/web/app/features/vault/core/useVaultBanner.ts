// 私密笔记本里左栏顶部那一块的视图模型：一眼看得出现在是在私密笔记本里，
// 以及上锁、回到普通区、查看解不开的条目。
import { storeToRefs } from 'pinia';
import { computed, ref } from 'vue';
import { useRouter } from 'vue-router';
import { useConfirm } from '../../shell/core/confirm';
import { ROUTE } from '../../shell/core/navigation';
import { useNotify } from '../../shell/core/notify';
import { describeCommonError } from '../../shell/core/texts';
import { formatDateTime } from '../../../utils/helper/time';
import { VAULT_TEXT } from './texts';
import type { BrokenItem } from './vault-library';
import { useVaultStore } from './vault.store';

export function useVaultBanner() {
    const text = VAULT_TEXT;
    const vault = useVaultStore();
    const router = useRouter();
    const notify = useNotify();
    const confirm = useConfirm();
    const { broken } = storeToRefs(vault);

    const locking = ref(false);
    const showBroken = ref(false);
    /** 正在删除的那一条 */
    const purgingId = ref<string | null>(null);

    /** 上锁：先把打开的私密笔记尽量存上，再丢掉钥匙。页面随之回到解锁界面。 */
    async function lock(): Promise<void> {
        if (locking.value) return;
        locking.value = true;
        try {
            await vault.lock('manual');
        } finally {
            locking.value = false;
        }
    }

    /** 回到普通区。不上锁：闲置或页面到后台够久了它自己会锁 */
    const leave = () => router.push({ name: ROUTE.home });

    async function purgeBroken(item: BrokenItem): Promise<void> {
        if (purgingId.value) return;
        const agreed = await confirm({
            title: text.broken.purgeTitle,
            message: text.broken.purgeMessage,
            confirmText: text.broken.purge,
            danger: true,
        });
        if (!agreed) return;
        purgingId.value = item.id;
        try {
            await vault.purgeBroken(item.id);
            notify.success(text.broken.purged);
            if (broken.value.length === 0) showBroken.value = false;
        } catch (error) {
            notify.error(describeCommonError(error));
        } finally {
            purgingId.value = null;
        }
    }

    return {
        text,
        locking,
        lock,
        leave,
        broken,
        brokenLabel: computed(() => text.banner.broken(broken.value.length)),
        showBroken,
        purgingId,
        purgeBroken,
        describeBroken: (item: BrokenItem) =>
            [
                item.type === 'folder' ? text.broken.folder : text.broken.note,
                text.broken.updatedAt(formatDateTime(item.updatedAt)),
                ...(item.deletedAt !== null ? [text.broken.inTrash] : []),
            ].join(' · '),
        hintOf: (item: BrokenItem) => (item.type === 'folder' ? text.broken.folderHint : text.broken.noteHint),
    };
}
