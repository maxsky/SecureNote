<!-- 桌面界面的根：主题（明暗）、语言、加载进度条、消息提示和确认框的容器。 -->
<script setup lang="ts">
import { darkTheme, dateEnUS, dateZhCN, enUS, zhCN } from 'naive-ui';
import { pickLocale } from '../../../utils/helper/locale';
import { useAppColorMode } from '../core/color-mode';
import AppFrame from './AppFrame.vue';
import { naiveThemeOverrides } from './theme';

const { isDark } = useAppColorMode();
// Naive UI 自己的文字（日期选择、空状态、分页……）跟着界面语言
const naiveLocale = pickLocale({ 'zh-CN': zhCN, en: enUS });
const naiveDateLocale = pickLocale({ 'zh-CN': dateZhCN, en: dateEnUS });
</script>

<template>
    <n-config-provider
        :locale="naiveLocale"
        :date-locale="naiveDateLocale"
        :theme="isDark ? darkTheme : null"
        :theme-overrides="naiveThemeOverrides"
    >
        <n-loading-bar-provider>
            <n-message-provider>
                <n-dialog-provider>
                    <AppFrame />
                </n-dialog-provider>
            </n-message-provider>
        </n-loading-bar-provider>
    </n-config-provider>
</template>
