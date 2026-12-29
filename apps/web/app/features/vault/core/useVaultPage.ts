// 私密笔记本页面的视图模型：按状态决定显示创建向导、解锁界面，还是里面的内容。
//
// /vault 下面的几个地址共用这一个页面：没创建 → 创建向导；上着锁 → 解锁界面；
// 已解锁 → 三栏主界面（回收站的地址显示回收站）。里面的界面和普通区是同一套，由页面指定它们用私密笔记本这个空间。
import { storeToRefs } from 'pinia';
import { computed, onMounted, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { provideLibrarySpace } from '../../notes/core/space';
import { goUp } from '../../shell/core/go-up';
import { ROUTE } from '../../shell/core/navigation';
import { describeVaultError, VAULT_TEXT } from './texts';
import { vaultParent, vaultSpace } from './vault-space';
import { useVaultStore } from './vault.store';

export type VaultView = 'loading' | 'error' | 'create' | 'unlock' | 'library' | 'trash';

export function useVaultPage() {
    const vault = useVaultStore();
    const route = useRoute();
    const router = useRouter();
    const { phase } = storeToRefs(vault);
    const loadError = ref<string | null>(null);

    // 这个页面下面的文件夹栏、列表栏、编辑栏、回收站用的都是私密笔记本的状态和数据源
    provideLibrarySpace(vaultSpace);

    const view = computed<VaultView>(() => {
        if (phase.value === 'unlocked') return route.name === ROUTE.vaultTrash ? 'trash' : 'library';
        if (phase.value === 'locked') return 'unlock';
        if (phase.value === 'absent') return 'create';
        return loadError.value === null ? 'loading' : 'error';
    });

    async function load(): Promise<void> {
        loadError.value = null;
        try {
            await vault.refresh();
        } catch (error) {
            loadError.value = describeVaultError(error);
        }
    }

    const leave = () => router.push({ name: ROUTE.home });
    /** 移动端解锁界面、创建向导导航栏上的「返回」：回到笔记首页（私密笔记本的入口在那里） */
    const up = () => goUp(router, vaultParent);

    onMounted(() => {
        // 实例没有这项能力时整个入口都不存在：直接打开这个地址的回到普通区
        if (!vault.capable) return void router.replace({ name: ROUTE.home });
        // 已解锁时不用再问服务端；否则每次进来都读一次（二级密码可能刚在别处改过）
        if (phase.value !== 'unlocked') void load();
    });

    return { text: VAULT_TEXT, view, loadError, retry: load, leave, up };
}
