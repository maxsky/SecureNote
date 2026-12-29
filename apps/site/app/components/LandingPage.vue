<!--
    首页（英文 / 和中文 /zh/ 共用），各个板块。
    描述、规范地址、hreflang 和分享卡片写在每种语言的入口 HTML 里（scripts/postgenerate.mjs）；
    这里只管语言和标题，站内切换页面时跟着变。
-->
<script setup lang="ts">
import { useHead } from '#app';
import { useLocale, useSiteText } from '~/composables/useSiteText';

const locale = useLocale();
const t = useSiteText();

useHead({
    htmlAttrs: { lang: locale },
    title: () => t.value.meta.title,
});
</script>

<template>
    <SiteShell>
        <HeroSection />
        <FeatureSection />
        <DataSection />
        <ScreenshotSection />
        <DeploySection />
        <DownloadSection />
        <StatusSection />
        <FaqSection />
    </SiteShell>
</template>
