<!--
    05 下载：Android App 的 APK（M12 阶段 7，utils/download.ts）。清单是 null（还没发布）时只说一句还没发布。
    版本带预发布后缀（例如 1.1.0-beta.1）时，版本旁边标「测试版」（utils/version.ts）。
    App 的设置 · 关于链到这里（#download）：App 不自己联网查新版本（D44）。
-->
<script setup lang="ts">
import { computed } from 'vue';
import { useSiteText } from '~/composables/useSiteText';
import { ANDROID_PRERELEASE, ANDROID_RELEASE, apkPath } from '~/utils/download';

const t = useSiteText();

const release = ANDROID_RELEASE;
const files = computed(() =>
    (release?.files ?? []).map((file) => ({
        ...file,
        href: apkPath(file.sha256),
        label: t.value.download.abi[file.abi as keyof typeof t.value.download.abi] ?? file.abi,
        mib: (file.size / 1048576).toFixed(1),
    })),
);
</script>

<template>
    <SiteSection
        id="download"
        folio="05"
        :label="t.sections.download"
        :title="t.download.title"
        :intro="t.download.intro"
    >
        <n-grid responsive="screen" cols="1 s:4" :x-gap="32">
            <n-gi span="1 s:3" offset="0 s:1">
                <n-text v-if="!release" tag="p" depth="2" class="t-body">{{ t.download.pending }}</n-text>
                <n-flex v-else vertical :size="40">
                    <n-flex vertical :size="16">
                        <n-flex align="center" :size="10">
                            <n-tag v-if="ANDROID_PRERELEASE" type="primary" size="small" :bordered="false">
                                {{ t.prerelease[ANDROID_PRERELEASE] }}
                            </n-tag>
                            <n-text depth="3" class="t-small">{{
                                t.download.version(release.version, release.date)
                            }}</n-text>
                        </n-flex>
                        <n-flex :size="12">
                            <n-button
                                v-for="(file, index) in files"
                                :key="file.abi"
                                :type="index === 0 ? 'primary' : 'default'"
                                tag="a"
                                :href="file.href"
                                :download="file.name"
                            >
                                <template #icon>
                                    <Icon name="lucide:download" />
                                </template>
                                {{ t.download.button(file.label, file.mib) }}
                            </n-button>
                        </n-flex>
                        <n-text tag="p" depth="3" class="t-body">{{ t.download.abiNote }}</n-text>
                    </n-flex>
                    <n-flex vertical :size="14" class="rule" style="padding-top: 20px">
                        <n-text tag="h3" class="t-heading">{{ t.download.install.title }}</n-text>
                        <n-ol class="t-body">
                            <n-li v-for="step in t.download.install.steps" :key="step">
                                <RichText :text="step" />
                            </n-li>
                        </n-ol>
                    </n-flex>
                    <n-flex vertical :size="14" class="rule" style="padding-top: 20px">
                        <n-text tag="h3" class="t-heading">{{ t.download.verify.title }}</n-text>
                        <n-text tag="p" depth="3" class="t-body">
                            <RichText :text="t.download.verify.body" />
                        </n-text>
                        <template v-for="file in files" :key="file.abi">
                            <n-text depth="3" class="t-small">{{ t.download.verify.sha256(file.name) }}</n-text>
                            <n-code class="code-box" :code="file.sha256" word-wrap />
                        </template>
                        <n-text depth="3" class="t-small">{{ t.download.verify.cert }}</n-text>
                        <n-code class="code-box" :code="release.certSha256" word-wrap />
                    </n-flex>
                </n-flex>
            </n-gi>
        </n-grid>
    </SiteSection>
</template>
