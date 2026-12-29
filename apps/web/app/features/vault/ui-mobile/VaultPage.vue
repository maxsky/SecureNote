<!--
    移动端的私密笔记本页面。/vault 下面的几个地址都是它：
    没创建 → 创建向导；上着锁 → 解锁界面；已解锁 → 和普通区同一套的逐级进入的主界面（回收站的地址显示回收站）。
    它是从笔记首页「文件夹」那一组最后的入口进来的（D53）：底部亮着「笔记」，解锁界面、创建向导和首页的导航栏左边是「返回」，
    回到笔记首页（点「笔记」标签也一样）。
    主界面的列表导航栏下面是私密笔记本的标识和上锁按钮。
    编辑页的导航栏上也有私密笔记本的标识。逻辑和桌面是同一份（core/useVaultPage.ts）。
-->
<script setup lang="ts">
import TrashPage from '../../notes/ui-mobile/TrashPage.vue';
import { SHELL_TEXT } from '../../shell/core/texts';
import LibraryLayout from '../../shell/ui-mobile/LibraryLayout.vue';
import MainTabbar from '../../shell/ui-mobile/MainTabbar.vue';
import { useVaultPage } from '../core/useVaultPage';
import VaultBanner from './VaultBanner.vue';
import VaultCreateWizard from './VaultCreateWizard.vue';
import VaultUnlockPanel from './VaultUnlockPanel.vue';

const { text, view, loadError, retry, up } = useVaultPage();
</script>

<template>
    <LibraryLayout v-if="view === 'library'" test-id="vault-library">
        <template #banner><VaultBanner /></template>
        <!-- 编辑页上也看得出是在私密笔记本里 -->
        <template #editor-badge>
            <van-tag type="warning" plain size="medium" data-testid="vault-editor-badge">
                <Icon name="lucide:lock-keyhole" style="margin-right: 2px" />
                {{ text.banner.badge }}
            </van-tag>
        </template>
    </LibraryLayout>
    <TrashPage v-else-if="view === 'trash'" />
    <template v-else>
        <van-nav-bar :title="text.name" fixed placeholder safe-area-inset-top data-testid="vault-gate" @click-left="up">
            <!-- 和列表导航栏上的返回一样，用 Vant 导航栏自己的颜色 -->
            <template #left>
                <van-space :size="2" style="color: var(--van-nav-bar-text-color)">
                    <Icon name="lucide:chevron-left" size="20" data-testid="vault-gate-back" />
                    {{ SHELL_TEXT.mobile.back }}
                </van-space>
            </template>
        </van-nav-bar>
        <van-loading v-if="view === 'loading'" vertical style="padding: 96px 0">{{ text.loading }}</van-loading>
        <van-empty v-else-if="view === 'error'" data-testid="vault-load-error">
            <template #image>
                <Icon name="lucide:circle-alert" size="64" style="color: var(--van-danger-color)" />
            </template>
            <template #description>
                <strong style="display: block">{{ text.loadFailed }}</strong>
                {{ loadError }}
            </template>
            <van-button round type="primary" @click="retry">{{ text.retry }}</van-button>
        </van-empty>
        <VaultCreateWizard v-else-if="view === 'create'" />
        <VaultUnlockPanel v-else />
        <MainTabbar />
    </template>
</template>
