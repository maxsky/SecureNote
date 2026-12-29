<!--
    桌面的设置页：左边是分区，右边是当前分区的内容。「安全」右边先是几项的列表，点一项进到它，左边的「安全」一直选中，
    这时再点它回到列表。敏感操作需要再次验证时，在这里弹出主密码的输入框。
-->
<script setup lang="ts">
import BackupsSection from '../../backups/ui-desktop/BackupsSection.vue';
import TransferSection from '../../backups/ui-desktop/TransferSection.vue';
import SharesSection from '../../shares/ui-desktop/SharesSection.vue';
import type { GlobalThemeOverrides } from 'naive-ui';
import { useSettingsPage } from '../core/useSettingsPage';
import AboutSection from './AboutSection.vue';
import LimitsSection from './LimitsSection.vue';
import NotificationsSection from './NotificationsSection.vue';
import PreferencesSection from './PreferencesSection.vue';
import ReauthDialog from './ReauthDialog.vue';
import SecuritySection from './SecuritySection.vue';
import StorageSection from './StorageSection.vue';
import OriginSection from './OriginSection.vue';
import UsageSection from './UsageSection.vue';

const {
    text,
    sections,
    securityParts,
    part,
    section,
    openSection,
    openPart,
    goUp,
    back,
    reauthDialog,
    submitReauth,
    cancelReauth,
} = useSettingsPage();

/** 在「安全」下面的一项里时，点左边的「安全」回到列表（点已经选中的标签，标签页自己不会通知） */
const securityTab = {
    onClick: () => {
        if (part.value) void goUp();
    },
};

/**
 * 设置页里表单项之间的间距：每一项的标题上面留 18px，说明文字那一栏不预留高度。
 * 这样不管一项有没有说明、说明有几行，它的最后一行（输入框或说明）到下一项标题之间都是一样的空白。
 * 不能把空白放在说明栏下面：没有说明的项，说明栏整个不渲染，空白也就没了。
 * Naive UI 默认给说明栏预留 24px，没有说明的项后面就会多出一截空白。只在设置页里调，登录页这些地方不受影响
 * 卡片里的第一项上面是卡片的标题，不用再隔开，它的 18px 在 assets/css/settings.css 里去掉
 */
const roomyForms: GlobalThemeOverrides = {
    Form: {
        labelPaddingVertical: '18px 0 8px 2px',
        feedbackPadding: '6px 0 0 2px',
        feedbackHeightSmall: '0px',
        feedbackHeightMedium: '0px',
        feedbackHeightLarge: '0px',
    },
};
</script>

<template>
    <n-layout position="absolute" class="settings-page" data-testid="settings-page">
        <n-layout-header bordered style="height: 56px">
            <n-flex align="center" style="height: 100%; padding: 0 16px">
                <n-button quaternary size="small" data-testid="settings-back" @click="back">
                    <template #icon>
                        <Icon name="lucide:arrow-left" />
                    </template>
                    {{ text.back }}
                </n-button>
                <n-text strong>{{ text.title }}</n-text>
            </n-flex>
        </n-layout-header>
        <n-layout position="absolute" style="top: 56px" :native-scrollbar="false" content-style="padding: 24px">
            <n-config-provider abstract :theme-overrides="roomyForms">
                <n-tabs
                    type="line"
                    placement="left"
                    :value="section"
                    style="max-width: 960px; margin: 0 auto"
                    @update:value="openSection"
                >
                    <n-tab-pane
                        v-for="item in sections"
                        :key="item.name"
                        :name="item.name"
                        :tab="item.label"
                        display-directive="if"
                        :tab-props="item.name === 'security' ? securityTab : undefined"
                    >
                        <PreferencesSection v-if="item.name === 'preferences'" />
                        <SecuritySection
                            v-else-if="item.name === 'security'"
                            :parts="securityParts"
                            :current="part"
                            @open="openPart"
                            @back="goUp"
                        />
                        <OriginSection v-else-if="item.name === 'origin'" />
                        <UsageSection v-else-if="item.name === 'usage'" />
                        <NotificationsSection v-else-if="item.name === 'notifications'" />
                        <SharesSection v-else-if="item.name === 'shares'" />
                        <StorageSection v-else-if="item.name === 'storage'" />
                        <BackupsSection v-else-if="item.name === 'backups'" />
                        <TransferSection v-else-if="item.name === 'transfer'" />
                        <AboutSection v-else-if="item.name === 'about'" />
                        <LimitsSection v-else />
                    </n-tab-pane>
                </n-tabs>
            </n-config-provider>
        </n-layout>
        <ReauthDialog
            :dialog="reauthDialog"
            @update:password="reauthDialog.password = $event"
            @submit="submitReauth"
            @cancel="cancelReauth"
        />
    </n-layout>
</template>
