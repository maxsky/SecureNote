<!-- 04 部署：README「部署」一节的摘要，细节链到帮助和 README -->
<script setup lang="ts">
import { useLocale, useSiteText } from '~/composables/useSiteText';
import { helpPath } from '~/utils/help';
import { LINKS } from '~/utils/site';

const locale = useLocale();
const t = useSiteText();

const STEPS = ['account', 'deploy', 'secrets', 'claim'] as const;
</script>

<template>
    <SiteSection id="deploy" folio="04" :label="t.sections.deploy" :title="t.deploy.title" :intro="t.deploy.intro">
        <n-flex vertical :size="40">
            <n-grid responsive="screen" cols="1 s:2" :x-gap="32" :y-gap="48">
                <n-gi v-for="(key, index) in STEPS" :key="key">
                    <n-flex vertical :size="14" class="rule" style="padding-top: 20px">
                        <n-text type="primary" class="t-step">{{ index + 1 }}</n-text>
                        <n-text tag="h3" class="t-heading">{{ t.deploy.steps[key].title }}</n-text>
                        <n-text tag="p" depth="3" class="t-body">
                            <RichText :text="t.deploy.steps[key].body" />
                        </n-text>
                        <n-code v-if="key === 'deploy'" class="code-box" :code="t.deploy.steps.deploy.cli" />
                    </n-flex>
                </n-gi>
            </n-grid>
            <n-flex :size="12">
                <n-button type="primary" secondary tag="a" :href="helpPath(locale, 'deploy')">
                    <template #icon>
                        <Icon name="lucide:book-open" />
                    </template>
                    {{ t.deploy.guide }}
                </n-button>
                <n-button tag="a" :href="LINKS.deploy[locale]">
                    <template #icon>
                        <Icon name="lucide:file-text" />
                    </template>
                    {{ t.deploy.readme }}
                </n-button>
            </n-flex>
        </n-flex>
    </SiteSection>
</template>
