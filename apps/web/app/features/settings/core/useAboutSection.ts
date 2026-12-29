// 设置 · 关于：版本、协议、源代码和帮助的地址（shell/core/about.ts）；开源许可见 useThirdPartyLicenses.ts。
import { computed } from 'vue';
import { HELP_URL, LICENSE, SOURCE_URL } from '../../shell/core/about';
import { useInstanceStore } from '../../shell/core/instance.store';
import { CLIENT_VERSION } from '../../shell/core/version';
import { SETTINGS_TEXT } from './texts';

export function useAboutSection() {
    const instance = useInstanceStore();
    return {
        text: SETTINGS_TEXT.about,
        /** 网页的版本（构建时的版本号）和服务端的版本。平时两者一样 */
        clientVersion: CLIENT_VERSION ?? '—',
        serverVersion: computed(() => instance.meta?.server_version ?? '—'),
        license: LICENSE,
        sourceUrl: SOURCE_URL,
        helpUrl: HELP_URL,
    };
}
