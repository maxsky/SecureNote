<!--
    页头：站名（回到本语言的首页）、帮助、切换语言、GitHub 常见的「Star | 星标数」按钮。
    星标数在页面显示出来之后由浏览器向 GitHub 的接口取（utils/site.ts 的 fetchStars），取不到时只有 Star 按钮。
    窄屏上按钮只留图标：「Star」在 480 宽以下、语言名在 400 宽以下不显示（读屏仍然读 aria-label）；
    360 宽以下放不下星标数，不显示。
-->
<script setup lang="ts">
import { useMediaQuery } from '@vueuse/core';
import { computed, onMounted, ref } from 'vue';
import { useRoute } from 'vue-router';
import { useLocale, useSiteText } from '~/composables/useSiteText';
import { HELP_HOME, helpPathInLocale } from '~/utils/help';
import { HOME_PATH, otherLocale } from '~/utils/locale';
import { fetchStars, LINKS, SOURCE_URL } from '~/utils/site';
import { BRAND_COLOR } from '~/utils/theme';

const locale = useLocale();
const t = useSiteText();
const other = computed(() => otherLocale(locale.value));
const route = useRoute();
/** 切换语言：帮助里换到同一篇，其它页面回首页 */
const otherPath = computed(() => helpPathInLocale(route.path, other.value) ?? HOME_PATH[other.value]);

const stars = ref<number | null>(null);
const tiny = useMediaQuery('(max-width: 359px)');
/** 不到一万照写（1,234），再多用简写（1.2万、12K），和 GitHub 自己的写法差不多 */
const starsText = computed(() => {
    if (stars.value === null) return '';
    const compact = stars.value >= 10000;
    return new Intl.NumberFormat(locale.value, compact ? { notation: 'compact', maximumFractionDigits: 1 } : {}).format(
        stars.value,
    );
});

onMounted(async () => {
    stars.value = await fetchStars();
});
</script>

<template>
    <n-layout-header bordered>
        <div class="site-container">
            <n-flex justify="space-between" align="center" :wrap="false" style="height: 64px">
                <n-button text tag="a" :href="HOME_PATH[locale]" :aria-label="t.header.home">
                    <template #icon>
                        <Icon name="sn:nib" :style="{ color: BRAND_COLOR }" />
                    </template>
                    <n-text strong style="font-size: 17px">SecureNote</n-text>
                </n-button>
                <n-flex align="center" :size="8" :wrap="false">
                    <n-button quaternary tag="a" :href="HELP_HOME[locale]">{{ t.header.help }}</n-button>
                    <n-button
                        quaternary
                        tag="a"
                        :href="otherPath"
                        :hreflang="other"
                        :lang="other"
                        :aria-label="t.header.languageLabel"
                    >
                        <template #icon>
                            <Icon name="lucide:languages" />
                        </template>
                        <span class="roomy-only">{{ t.header.language }}</span>
                    </n-button>
                    <n-button-group>
                        <n-button tag="a" :href="SOURCE_URL" :aria-label="t.header.starLabel">
                            <template #icon>
                                <Icon name="lucide:github" />
                            </template>
                            <span class="wide-only">{{ t.header.star }}</span>
                        </n-button>
                        <n-button
                            v-if="stars !== null && !tiny"
                            tag="a"
                            :href="LINKS.stargazers"
                            :aria-label="t.header.stars(stars)"
                            style="font-variant-numeric: tabular-nums"
                        >
                            {{ starsText }}
                        </n-button>
                    </n-button-group>
                </n-flex>
            </n-flex>
        </div>
    </n-layout-header>
</template>
