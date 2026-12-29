<!-- 帮助的目录：帮助首页、各分组（可以收起）和里面的文章，当前这篇下面列出它的小节 -->
<script setup lang="ts">
import type { MenuOption } from 'naive-ui';
import { computed, h, nextTick, onMounted, useTemplateRef, watch } from 'vue';
import { NuxtLink } from '#components';
import helpIndex from 'virtual:help-index';
import { useLocale, useSiteText } from '~/composables/useSiteText';
import { HELP_GROUPS, helpPath } from '~/utils/help';

const props = defineProps<{ current?: string }>();

const HOME_KEY = 'home';

const locale = useLocale();
const t = useSiteText();

const link = (key: string, to: string, text: string, className?: string): MenuOption => ({
    key,
    label: () => h(NuxtLink, { to, title: text, class: className }, () => text),
});

function articleOptions(slug: string): MenuOption[] {
    const page = helpIndex[locale.value][slug];
    if (!page) return [];
    const path = helpPath(locale.value, slug);
    const sections = slug === props.current ? page.sections : [];
    return [
        link(slug, path, page.title),
        ...sections.map(({ anchor, title }) => link(`${slug}#${anchor}`, `${path}#${anchor}`, title, 'help-section')),
    ];
}

const options = computed<MenuOption[]>(() => [
    link(HOME_KEY, helpPath(locale.value), t.value.help.home),
    ...HELP_GROUPS.map((group) => ({
        key: `group:${group.id}`,
        label: t.value.help.groups[group.id],
        children: group.pages.flatMap(articleOptions),
    })),
]);

const nav = useTemplateRef<HTMLElement>('nav');

/** 目录长过一屏：当前这篇不在看得见的范围里时，把目录滚到它。只滚目录，不动正文 */
async function revealCurrent(): Promise<void> {
    await nextTick();
    const box = nav.value;
    const item = box?.querySelector('.n-menu-item-content--selected');
    if (!box || !item) return;
    const top = item.getBoundingClientRect().top - box.getBoundingClientRect().top;
    if (top < 0 || top > box.clientHeight - 80) box.scrollTop += top - box.clientHeight / 3;
}

onMounted(revealCurrent);
watch(() => props.current, revealCurrent);
</script>

<template>
    <nav ref="nav" :aria-label="t.help.contents">
        <n-menu :options="options" :value="current ?? HOME_KEY" default-expand-all :root-indent="20" :indent="12" />
    </nav>
</template>
