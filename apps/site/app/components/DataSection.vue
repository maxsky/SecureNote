<!-- 02 数据：跑在主人自己的 Cloudflare 账号里；哪些加密、哪些不加密，照实说（docs/19-decisions.md 的 C1）。验证码器见 docs/20 -->
<script setup lang="ts">
import { useSiteText } from '~/composables/useSiteText';

const t = useSiteText();

const ZONES = [
    { key: 'normal', icon: 'lucide:server', accent: false },
    { key: 'vault', icon: 'lucide:shield-check', accent: true },
    { key: 'otp', icon: 'lucide:shield-ellipsis', accent: true },
] as const;
</script>

<template>
    <SiteSection id="your-data" folio="02" :label="t.sections.data" :title="t.data.title" :intro="t.data.intro">
        <n-flex vertical :size="40">
            <n-grid responsive="screen" cols="1 m:3" :x-gap="32" :y-gap="40">
                <n-gi v-for="zone in ZONES" :key="zone.key">
                    <n-flex vertical :size="16" class="rule" style="padding-top: 20px">
                        <n-flex align="center" :size="10">
                            <n-text :type="zone.accent ? 'primary' : 'default'" :depth="zone.accent ? undefined : 3">
                                <Icon :name="zone.icon" size="22" />
                            </n-text>
                            <n-text tag="h3" class="t-heading">{{ t.data[zone.key].title }}</n-text>
                            <n-tag size="small" :type="zone.accent ? 'primary' : 'default'" :bordered="false">
                                {{ t.data[zone.key].tag }}
                            </n-tag>
                        </n-flex>
                        <n-ul class="t-body" style="margin: 0">
                            <n-li v-for="point in t.data[zone.key].points" :key="point">
                                <n-text depth="2">{{ point }}</n-text>
                            </n-li>
                        </n-ul>
                    </n-flex>
                </n-gi>
            </n-grid>
            <n-alert :bordered="false">
                <template #icon>
                    <n-text type="primary">
                        <Icon name="lucide:key-round" />
                    </n-text>
                </template>
                {{ t.data.accountTip }}
            </n-alert>
        </n-flex>
    </SiteSection>
</template>
