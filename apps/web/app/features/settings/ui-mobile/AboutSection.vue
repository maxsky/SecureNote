<!-- 移动端 设置 · 关于：版本、协议、源代码的链接和开源许可。 -->
<script setup lang="ts">
import { ref } from 'vue';
import { useAboutSection } from '../core/useAboutSection';
import LicensesPopup from './LicensesPopup.vue';
import PaneNote from './PaneNote.vue';
import SettingsPane from './SettingsPane.vue';

const { text, clientVersion, serverVersion, license, sourceUrl, helpUrl } = useAboutSection();
const showLicenses = ref(false);
</script>

<template>
    <SettingsPane test-id="settings-about">
        <van-cell-group inset style="margin-top: 12px">
            <van-cell :title="text.clientVersion">
                <template #value
                    ><span data-testid="about-client-version">{{ clientVersion }}</span></template
                >
            </van-cell>
            <van-cell :title="text.serverVersion">
                <template #value
                    ><span data-testid="about-server-version">{{ serverVersion }}</span></template
                >
            </van-cell>
            <van-cell :title="text.license">
                <template #label>
                    <a
                        :href="license.url"
                        target="_blank"
                        rel="noopener noreferrer"
                        style="color: var(--van-primary-color)"
                        data-testid="about-license"
                    >
                        {{ license.name }}（{{ license.id }}）
                    </a>
                </template>
            </van-cell>
            <van-cell :title="text.source">
                <template #label>
                    <a
                        v-if="sourceUrl"
                        :href="sourceUrl"
                        target="_blank"
                        rel="noopener noreferrer"
                        style="color: var(--van-primary-color); word-break: break-all"
                        data-testid="about-source"
                    >
                        {{ sourceUrl }}
                    </a>
                    <span v-else>{{ text.sourceMissing }}</span>
                </template>
            </van-cell>
            <van-cell
                :title="text.help"
                is-link
                :url="helpUrl"
                target="_blank"
                rel="noopener noreferrer"
                data-testid="about-help"
            />
            <van-cell :title="text.licenses.entry" is-link data-testid="about-licenses" @click="showLicenses = true" />
        </van-cell-group>
        <PaneNote>{{ text.notice }}</PaneNote>
        <LicensesPopup v-model:show="showLicenses" />
    </SettingsPane>
</template>
