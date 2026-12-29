<!-- 07 常见问题：问题和答案直接展开显示，不折叠（2026-12-08 定的），下面链到帮助 -->
<script setup lang="ts">
import { useLocale, useSiteText } from '~/composables/useSiteText';
import { HELP_HOME } from '~/utils/help';

const locale = useLocale();
const t = useSiteText();
</script>

<template>
    <SiteSection id="faq" folio="07" :label="t.sections.faq" :title="t.faq.title" narrow>
        <n-list>
            <n-list-item v-for="(item, index) in t.faq.items" :key="index">
                <n-flex vertical :size="8">
                    <n-text tag="h3" class="t-heading">{{ item.q }}</n-text>
                    <n-text tag="p" depth="3" class="t-body">
                        <RichText :text="item.a" />
                    </n-text>
                </n-flex>
            </n-list-item>
        </n-list>
        <n-button
            text
            type="primary"
            tag="a"
            :href="HELP_HOME[locale]"
            icon-placement="right"
            style="align-self: flex-start"
        >
            <template #icon>
                <Icon name="lucide:arrow-right" />
            </template>
            {{ t.faq.more }}
        </n-button>
    </SiteSection>
</template>
