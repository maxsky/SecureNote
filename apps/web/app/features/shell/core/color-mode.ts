// 明暗模式（docs/14-web-client.md 第 3.5 节）。
//
// 默认跟随系统；用户在设置里指定后记在这台设备上（不同步，每台设备的环境光不一样）。
// 两套界面各自把结果映射到自己的界面库：Naive UI 的 darkTheme，Vant 的 theme="dark"。
import { createSharedComposable, useColorMode } from '@vueuse/core';
import { computed } from 'vue';

export type ColorPreference = 'auto' | 'light' | 'dark';

export const COLOR_MODE_STORAGE_KEY = 'sn-color-mode';

/** 整个应用共用一份状态：根组件用它换主题，设置页用它改偏好。 */
export const useAppColorMode = createSharedComposable(() => {
    const mode = useColorMode({
        storageKey: COLOR_MODE_STORAGE_KEY,
        initialValue: 'auto',
        // 写在 html 的一个自定义属性上，不占用 class，免得和界面库自己加的类名混在一起
        attribute: 'data-sn-theme',
    });

    /** 用户的选择：跟随系统、浅色、深色 */
    const preference = computed<ColorPreference>({
        get: () => mode.store.value as ColorPreference,
        set: (value) => {
            mode.store.value = value;
        },
    });
    /** 当前实际生效的是不是深色（「跟随系统」已经换算过） */
    const isDark = computed(() => mode.value === 'dark');

    return { preference, isDark };
});
