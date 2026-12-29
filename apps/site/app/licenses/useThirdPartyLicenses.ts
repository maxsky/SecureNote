// 开源许可清单：弹窗打开时才下载构建时收集的声明（虚拟模块 virtual:sn-third-party-licenses，一个文件名只有 hash 的代码块，
// 和别的脚本一样受内容安全策略的 script-src 'self' 约束）。
import { ref, shallowRef, watch, type Ref } from 'vue';
import { licenseRows, type LicenseRow } from './rows';

async function loadBundled(): Promise<LicenseRow[]> {
    const { default: entries, packages } = await import('virtual:sn-third-party-licenses');
    return licenseRows(entries, packages);
}

/** show 变成 true 时加载一次；失败（断网、部署后旧的代码块没了）时显示失败，可以重试，下次打开也会再试 */
export function useThirdPartyLicenses(show: Readonly<Ref<boolean>>, load: () => Promise<LicenseRow[]> = loadBundled) {
    const rows = shallowRef<LicenseRow[] | null>(null);
    const failed = ref(false);
    let loading = false;

    async function fetchRows() {
        if (rows.value || loading) return;
        loading = true;
        failed.value = false;
        try {
            rows.value = await load();
        } catch (error) {
            console.warn('[licenses] failed to load the license list', error);
            failed.value = true;
        } finally {
            loading = false;
        }
    }

    watch(
        show,
        (open) => {
            if (open) void fetchRows();
        },
        { immediate: true },
    );
    return { rows, failed, retry: fetchRows };
}
