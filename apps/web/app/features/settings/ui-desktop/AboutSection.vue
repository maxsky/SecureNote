<!-- 设置 · 关于：版本、协议、源代码的链接和开源许可。 -->
<script setup lang="ts">
import { ref } from 'vue';
import LicensesDialog from './LicensesDialog.vue';
import SettingsPane from './SettingsPane.vue';
import { useAboutSection } from '../core/useAboutSection';

const { text, clientVersion, serverVersion, license, sourceUrl, helpUrl } = useAboutSection();
const showLicenses = ref(false);
</script>

<template>
    <SettingsPane narrow test-id="settings-about">
        <n-descriptions :column="1" label-placement="left" bordered label-style="white-space: nowrap">
            <n-descriptions-item :label="text.clientVersion">
                <span data-testid="about-client-version">{{ clientVersion }}</span>
            </n-descriptions-item>
            <n-descriptions-item :label="text.serverVersion">
                <span data-testid="about-server-version">{{ serverVersion }}</span>
            </n-descriptions-item>
            <n-descriptions-item :label="text.license">
                <n-a :href="license.url" target="_blank" rel="noopener noreferrer" data-testid="about-license">
                    {{ license.name }}（{{ license.id }}）
                </n-a>
            </n-descriptions-item>
            <n-descriptions-item :label="text.source">
                <n-a
                    v-if="sourceUrl"
                    :href="sourceUrl"
                    target="_blank"
                    rel="noopener noreferrer"
                    data-testid="about-source"
                >
                    {{ sourceUrl }}
                </n-a>
                <n-text v-else depth="3">{{ text.sourceMissing }}</n-text>
            </n-descriptions-item>
            <n-descriptions-item :label="text.help">
                <n-a :href="helpUrl" target="_blank" rel="noopener noreferrer" data-testid="about-help">
                    {{ text.helpOpen }}
                </n-a>
            </n-descriptions-item>
            <n-descriptions-item :label="text.licenses.entry">
                <!-- 文字按钮默认只有一个字高，比左边的标签偏上：行高改成和别的行一样 -->
                <n-button
                    text
                    type="primary"
                    class="licenses-button"
                    data-testid="about-licenses"
                    @click="showLicenses = true"
                >
                    {{ text.licenses.view }}
                </n-button>
            </n-descriptions-item>
        </n-descriptions>
        <n-text depth="3">{{ text.notice }}</n-text>
        <LicensesDialog v-model:show="showLicenses" />
    </SettingsPane>
</template>

<style scoped>
.licenses-button {
    height: auto;
    line-height: inherit;
}
</style>
