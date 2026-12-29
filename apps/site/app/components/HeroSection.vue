<!-- 首屏：一句话说清是什么，两个按钮（部署、源代码），下面是一张桌面界面的截图（这种语言的那张，utils/screenshots.ts），点开看大图 -->
<script setup lang="ts">
import { useLocale, useSiteText } from '~/composables/useSiteText';
import { SCREENSHOTS } from '~/utils/screenshots';
import { APP_PRERELEASE, APP_VERSION, LINKS, SOURCE_URL } from '~/utils/site';

const locale = useLocale();
const t = useSiteText();
</script>

<template>
    <section class="site-container site-hero">
        <n-flex vertical :size="28">
            <n-flex align="center" :size="10">
                <n-tag v-if="APP_PRERELEASE" type="primary" size="small" :bordered="false">
                    {{ t.prerelease[APP_PRERELEASE] }}
                </n-tag>
                <n-text depth="3" class="t-small">{{ t.hero.version(APP_VERSION) }}</n-text>
            </n-flex>
            <n-text tag="h1" class="t-display">{{ t.hero.title }}</n-text>
            <n-text tag="p" depth="2" class="t-lead">{{ t.hero.subtitle }}</n-text>
            <n-flex :size="12">
                <n-button type="primary" size="large" tag="a" :href="LINKS.deploy[locale]">
                    <template #icon>
                        <Icon name="lucide:rocket" />
                    </template>
                    {{ t.hero.deploy }}
                </n-button>
                <n-button size="large" tag="a" :href="SOURCE_URL">
                    <template #icon>
                        <Icon name="lucide:github" />
                    </template>
                    {{ t.hero.source }}
                </n-button>
            </n-flex>
        </n-flex>
        <ShotGallery style="margin-top: 64px">
            <ShotImage :image="SCREENSHOTS[locale].web.diagrams" :caption="t.hero.caption" priority />
        </ShotGallery>
    </section>
</template>
