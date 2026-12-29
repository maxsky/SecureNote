// 设置 · 关于 · 开源许可：打开时才下载声明的代码块（文件名只有 hash，和别的脚本一样受内容安全策略的 script-src 'self' 约束）。
import { ref, shallowRef, watch, type Ref } from 'vue';
import { SETTINGS_TEXT } from './texts';
import { licenseGroups, type LicenseEntry, type LicenseGroup } from './third-party-licenses';

const loadBundled = async (): Promise<LicenseEntry[]> => (await import('virtual:sn-third-party-licenses')).default;

/** show 变成 true 时加载一次；失败（断网、部署后旧的代码块没了）时下次打开再试 */
export function useThirdPartyLicenses(show: Ref<boolean>, load: () => Promise<LicenseEntry[]> = loadBundled) {
    const groups = shallowRef<LicenseGroup[] | null>(null);
    const failed = ref(false);
    let loading = false;
    watch(
        show,
        async (open) => {
            if (!open || groups.value || loading) return;
            loading = true;
            failed.value = false;
            try {
                groups.value = licenseGroups(await load());
            } catch {
                failed.value = true;
            } finally {
                loading = false;
            }
        },
        { immediate: true },
    );
    return { text: SETTINGS_TEXT.about.licenses, groups, failed };
}
