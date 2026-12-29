<!--
    官网的根：主题跟随系统的明暗。页面在 pages/ 里。
    标题、描述、分享卡片和站点图标写在入口 HTML 里（scripts/postgenerate.mjs），这里不重复设置。
-->
<script setup lang="ts">
import { usePreferredDark } from '@vueuse/core';
import { darkTheme } from 'naive-ui';
import { naiveThemeOverrides } from '~/utils/theme';

const prefersDark = usePreferredDark();
</script>

<template>
    <n-config-provider :theme="prefersDark ? darkTheme : null" :theme-overrides="naiveThemeOverrides">
        <n-global-style />
        <NuxtPage />
    </n-config-provider>
</template>
