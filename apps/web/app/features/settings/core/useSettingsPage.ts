// 设置页的视图模型：分区的切换（桌面是左边的标签，移动端是列表进到分区）、「安全」下面几项的进出，
// 以及各个分区共用的「再次验证」。分区和几项的定义在 sections.ts。
import { computed } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { useLibraryNav } from '../../notes/core/useLibraryNav';
import { isWebAuthnAvailable } from '../../passkeys/core/webauthn';
import { useInstanceStore } from '../../shell/core/instance.store';
import { ROUTE } from '../../shell/core/navigation';
import { provideReauthGuard } from './reauth';
import { SECURITY_PARTS, SETTINGS_SECTIONS, type SecurityPart, type SettingsSection } from './sections';
import { SETTINGS_TEXT } from './texts';
import { useMasterPasswordReauth } from './useReauth';

export function useSettingsPage() {
    const route = useRoute();
    const router = useRouter();
    const nav = useLibraryNav();
    const instance = useInstanceStore();
    const text = SETTINGS_TEXT;

    // 「安全」下面的几项：实例没有私密笔记本这项能力时没有它；浏览器或实例不支持 Passkey 时同理
    const passkeyAvailable = instance.hasCapability('passkey') && isWebAuthnAvailable();
    const parts = SECURITY_PARTS.filter(
        (name) => (name !== 'vault' || instance.hasCapability('vault')) && (name !== 'passkeys' || passkeyAvailable),
    );

    /** 地址里指定的分区；没有指定（或者没有这个分区）时为 null */
    const current = computed<SettingsSection | null>(
        () => SETTINGS_SECTIONS.find((name) => name === route.params.section) ?? null,
    );
    /** 「安全」下面打开的那一项（/settings/security/<项>）；在列表上（或者这个实例上没有它）时为 null */
    const part = computed<SecurityPart | null>(() =>
        current.value === 'security' ? (parts.find((name) => name === route.params.part) ?? null) : null,
    );
    /** 桌面没有分区列表这一层：没有指定时显示第一个 */
    const section = computed<SettingsSection>(() => current.value ?? 'preferences');
    const openSection = (name: string) => router.replace({ name: ROUTE.settings, params: { section: name } });

    // 移动端是两层：分区列表，点进去是一个分区。进去往历史里加一条，系统的返回手势能回到列表
    const enterSection = (name: string) => router.push({ name: ROUTE.settings, params: { section: name } });
    /** 进到「安全」下面的一项：两种界面都往历史里加一条，浏览器的后退、系统的返回手势能回到「安全」的列表 */
    const openPart = (name: SecurityPart) =>
        router.push({ name: ROUTE.settings, params: { section: 'security', part: name } });
    /**
     * 回到上一层：「安全」下面的一项回到「安全」的列表，分区回到分区列表（移动端）。
     * 历史里的上一个就是那里时后退一步，直接打开的链接换成那里的地址
     */
    async function goUp(): Promise<void> {
        const parent = router.resolve(
            part.value ? { name: ROUTE.settings, params: { section: 'security' } } : { name: ROUTE.settings },
        );
        if (router.options.history.state.back === parent.fullPath) router.back();
        else await router.replace(parent);
    }

    const reauth = useMasterPasswordReauth();
    provideReauthGuard(reauth.guard, reauth.ask);

    return {
        text,
        sections: SETTINGS_SECTIONS.map((name) => ({ name, label: text.sections[name] })),
        securityParts: parts.map((name) => ({ name, label: text.sections[name], hint: text.security[name] })),
        part,
        section,
        openSection,
        current,
        enterSection,
        openPart,
        goUp,
        back: () => nav.openFolder(nav.folderId.value),
        reauthDialog: reauth.dialog,
        submitReauth: reauth.submit,
        cancelReauth: reauth.cancel,
    };
}
