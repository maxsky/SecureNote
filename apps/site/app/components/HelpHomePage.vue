<!-- 帮助首页：按分组列出全部文章。描述和 hreflang 写在入口 HTML 里（scripts/postgenerate.mjs） -->
<script setup lang="ts">
import helpIndex from 'virtual:help-index';
import { useHead } from '#app';
import { useLocale, useSiteText } from '~/composables/useSiteText';
import { HELP_GROUPS, helpPath } from '~/utils/help';

const locale = useLocale();
const t = useSiteText();

useHead({
    htmlAttrs: { lang: locale },
    title: () => t.value.help.metaTitle,
});
</script>

<template>
    <HelpShell>
        <n-flex vertical :size="40">
            <n-flex vertical :size="16">
                <n-text tag="h1" class="t-title">{{ t.help.title }}</n-text>
                <n-text tag="p" depth="3" class="t-lead">{{ t.help.intro }}</n-text>
            </n-flex>
            <n-grid
                v-for="group in HELP_GROUPS"
                :key="group.id"
                responsive="screen"
                cols="1 s:2"
                :x-gap="32"
                :y-gap="24"
                class="rule"
                style="padding-top: 24px"
            >
                <n-gi :span="2">
                    <n-text tag="h2" class="t-label">{{ t.help.groups[group.id] }}</n-text>
                </n-gi>
                <n-gi v-for="slug in group.pages" :key="slug">
                    <n-flex vertical :size="6">
                        <NuxtLink :to="helpPath(locale, slug)" class="help-link t-heading">
                            {{ helpIndex[locale][slug]?.title }}
                        </NuxtLink>
                        <n-text depth="3" class="t-body">
                            {{ helpIndex[locale][slug]?.description }}
                        </n-text>
                    </n-flex>
                </n-gi>
            </n-grid>
        </n-flex>
    </HelpShell>
</template>
