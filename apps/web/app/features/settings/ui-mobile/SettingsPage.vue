<!--
    移动端的设置页（docs/14-web-client.md 第 4.2 节）：/settings 是分区的列表，下面有底部标签；
    点一个分区进到 /settings/<分区>，导航栏左边回到列表。「安全」多一层：先是几项的列表，点一项进到
    /settings/security/<项>，导航栏左边回到「安全」的列表。分区的逻辑和桌面是同一份（各自的 core）。
    敏感操作需要再次验证时，在这里弹出主密码的输入框。
-->
<script setup lang="ts">
import { computed, defineAsyncComponent } from 'vue';
import { SHELL_TEXT } from '../../shell/core/texts';
import MainTabbar from '../../shell/ui-mobile/MainTabbar.vue';
import type { SettingsSection } from '../core/sections';
import { useSettingsPage } from '../core/useSettingsPage';
import ReauthDialog from './ReauthDialog.vue';

// 每个分区一个代码块，进到它时才下载。「安全」要传参数，单独写在模板里
const SecuritySection = defineAsyncComponent(() => import('./SecuritySection.vue'));
const SECTIONS: Record<Exclude<SettingsSection, 'security'>, ReturnType<typeof defineAsyncComponent>> = {
    preferences: defineAsyncComponent(() => import('./PreferencesSection.vue')),
    origin: defineAsyncComponent(() => import('./OriginSection.vue')),
    usage: defineAsyncComponent(() => import('./UsageSection.vue')),
    limits: defineAsyncComponent(() => import('./LimitsSection.vue')),
    notifications: defineAsyncComponent(() => import('./NotificationsSection.vue')),
    shares: defineAsyncComponent(() => import('../../shares/ui-mobile/SharesSection.vue')),
    storage: defineAsyncComponent(() => import('./StorageSection.vue')),
    backups: defineAsyncComponent(() => import('../../backups/ui-mobile/BackupsSection.vue')),
    transfer: defineAsyncComponent(() => import('../../backups/ui-mobile/TransferSection.vue')),
    about: defineAsyncComponent(() => import('./AboutSection.vue')),
};

// 图标打包时会扫描整个 .vue 文件，写在脚本里的名字也能找到
const ICONS: Record<SettingsSection, string> = {
    preferences: 'lucide:sliders-horizontal',
    security: 'lucide:shield-check',
    origin: 'lucide:globe',
    usage: 'lucide:gauge',
    limits: 'lucide:list-checks',
    notifications: 'lucide:bell',
    shares: 'lucide:share-2',
    storage: 'lucide:hard-drive',
    backups: 'lucide:archive',
    transfer: 'lucide:arrow-down-up',
    about: 'lucide:info',
};

/** 列表里的分组：自己的偏好和安全、实例的访问、数据、关于 */
const GROUPS: SettingsSection[][] = [
    ['preferences', 'security'],
    ['origin'],
    ['usage', 'limits', 'notifications', 'shares', 'storage', 'backups', 'transfer'],
    ['about'],
];

const {
    text,
    sections,
    securityParts,
    part,
    current,
    enterSection,
    openPart,
    goUp,
    reauthDialog,
    submitReauth,
    cancelReauth,
} = useSettingsPage();

const groups = computed(() =>
    GROUPS.map((names) => sections.filter((item) => names.includes(item.name))).filter((group) => group.length > 0),
);
/** 导航栏的标题：「安全」下面的一项，或者分区；在分区列表上是「设置」 */
const title = computed(() => {
    const name = part.value ?? current.value;
    return name ? text.sections[name] : text.title;
});
</script>

<template>
    <van-nav-bar :title="title" fixed placeholder safe-area-inset-top data-testid="settings-page" @click-left="goUp">
        <template v-if="current" #left>
            <van-space :size="2" style="color: var(--van-nav-bar-text-color)" data-testid="settings-back">
                <Icon name="lucide:chevron-left" size="20" />
                {{ SHELL_TEXT.mobile.back }}
            </van-space>
        </template>
    </van-nav-bar>

    <SecuritySection v-if="current === 'security'" :parts="securityParts" :current="part" @open="openPart" />
    <component :is="SECTIONS[current]" v-else-if="current" :key="current" />
    <template v-else>
        <van-space direction="vertical" fill :size="0" style="padding-bottom: 16px" data-testid="settings-sections">
            <van-cell-group v-for="(group, index) in groups" :key="index" inset style="margin-top: 12px">
                <van-cell
                    v-for="item in group"
                    :key="item.name"
                    :title="item.label"
                    is-link
                    center
                    :data-testid="`settings-section-${item.name}`"
                    @click="enterSection(item.name)"
                >
                    <template #icon>
                        <Icon :name="ICONS[item.name]" size="18" style="margin-right: 12px" />
                    </template>
                </van-cell>
            </van-cell-group>
        </van-space>
        <MainTabbar />
    </template>

    <ReauthDialog
        :dialog="reauthDialog"
        @update:password="reauthDialog.password = $event"
        @submit="submitReauth"
        @cancel="cancelReauth"
    />
</template>
