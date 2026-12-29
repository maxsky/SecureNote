<!-- 01 功能 -->
<script setup lang="ts">
import { useSiteText } from '~/composables/useSiteText';

const t = useSiteText();

// 图标名要写在 .vue 文件里，@nuxt/icon 的扫描才找得到、才会打包（nuxt.config.ts 的 icon.clientBundle）
// 八项排成两行（桌面四列、平板两列）；桌面和手机两套界面、深色、中英文写在 intro 里
const FEATURES = [
    { key: 'notes', icon: 'lucide:file-pen-line' },
    { key: 'outline', icon: 'lucide:table-of-contents' },
    { key: 'library', icon: 'lucide:folder-tree' },
    { key: 'sharing', icon: 'lucide:link' },
    { key: 'vault', icon: 'lucide:lock-keyhole' },
    { key: 'otp', icon: 'lucide:shield-ellipsis' },
    { key: 'attachments', icon: 'lucide:paperclip' },
    { key: 'limits', icon: 'lucide:gauge' },
] as const;
</script>

<template>
    <SiteSection
        id="features"
        folio="01"
        :label="t.sections.features"
        :title="t.features.title"
        :intro="t.features.intro"
    >
        <n-grid responsive="screen" cols="1 s:2 m:4" :x-gap="32" :y-gap="48">
            <n-gi v-for="feature in FEATURES" :key="feature.key">
                <n-flex vertical :size="12" class="rule" style="padding-top: 20px">
                    <n-text type="primary">
                        <Icon :name="feature.icon" size="24" />
                    </n-text>
                    <n-text tag="h3" class="t-heading">{{ t.features.items[feature.key].title }}</n-text>
                    <n-text tag="p" depth="3" class="t-body">{{ t.features.items[feature.key].body }}</n-text>
                </n-flex>
            </n-gi>
        </n-grid>
    </SiteSection>
</template>
