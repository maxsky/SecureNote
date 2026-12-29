<!-- 404 页面，语言由地址决定（/zh/ 下面是中文）。入口 HTML 是 404.html，带 noindex（scripts/postgenerate.mjs） -->
<script setup lang="ts">
import { useHead } from '#app';
import { useLocale, useSiteText } from '~/composables/useSiteText';
import { HOME_PATH } from '~/utils/locale';

const locale = useLocale();
const t = useSiteText();

useHead({
    htmlAttrs: { lang: locale },
    title: () => t.value.notFound.metaTitle,
});
</script>

<template>
    <SiteShell>
        <section class="site-container site-hero site-hero--short">
            <n-flex vertical :size="24">
                <n-text type="primary" class="t-folio">404</n-text>
                <n-text tag="h1" class="t-title">{{ t.notFound.title }}</n-text>
                <n-text tag="p" depth="3" class="t-lead">{{ t.notFound.body }}</n-text>
                <n-flex>
                    <n-button type="primary" tag="a" :href="HOME_PATH[locale]">
                        <template #icon>
                            <Icon name="lucide:arrow-left" />
                        </template>
                        {{ t.notFound.home }}
                    </n-button>
                </n-flex>
            </n-flex>
        </section>
    </SiteShell>
</template>
