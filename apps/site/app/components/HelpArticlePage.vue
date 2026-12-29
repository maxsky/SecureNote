<!--
    一篇帮助文章，外框和目录见 HelpShell。正文按篇下载，加载中用骨架，失败时只在正文这里提示、可以重试。目录里没有的地址显示 404 页面。
-->
<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import helpIndex from 'virtual:help-index';
import { useHead } from '#app';
import { useLocale, useSiteText } from '~/composables/useSiteText';
import { loadArticle } from '~/help/articles';

const route = useRoute();
const locale = useLocale();
const t = useSiteText();

// 离开这一页时路由先变，slug 停在进来时的那一篇
const slug = String(route.params.slug);
const page = computed(() => helpIndex[locale.value][slug]);
const html = ref<string | null>(null);
const failed = ref(false);

async function load() {
    failed.value = false;
    html.value = null;
    try {
        html.value = await loadArticle(locale.value, slug);
    } catch (error) {
        console.warn('[help] article failed to load', error);
        failed.value = true;
        return;
    }
    // 地址里带小节时，正文出来之后再滚过去
    await nextTick();
    if (route.hash) document.getElementById(decodeURIComponent(route.hash.slice(1)))?.scrollIntoView();
}

watch(
    page,
    (value) => {
        if (value) void load();
    },
    { immediate: true },
);

useHead({
    htmlAttrs: { lang: locale },
    title: () => (page.value ? t.value.help.pageTitle(page.value.title) : t.value.notFound.metaTitle),
});
</script>

<template>
    <NotFoundPage v-if="!page" />
    <HelpShell v-else :current="slug">
        <article class="help-article">
            <n-text tag="h1" class="t-title">{{ page.title }}</n-text>
            <n-text tag="p" depth="3" class="t-lead" style="margin-top: 16px">
                {{ page.description }}
            </n-text>
            <n-alert v-if="failed" type="error" :title="t.help.failed" style="margin-top: 32px">
                <n-button size="small" @click="load">{{ t.help.retry }}</n-button>
            </n-alert>
            <n-skeleton v-else-if="html === null" text :repeat="8" style="margin-top: 32px" />
            <!-- eslint-disable-next-line vue/no-v-html -- 仓库里的 Markdown，构建时转好的 -->
            <div v-else class="help-prose" v-html="html" />
        </article>
    </HelpShell>
</template>
