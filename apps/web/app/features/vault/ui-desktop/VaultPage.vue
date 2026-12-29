<!--
    桌面的私密笔记本页面。/vault 下面的几个地址都是它：
    没创建 → 创建向导；上着锁 → 解锁界面；已解锁 → 三栏主界面（回收站的地址显示回收站）。
    里面的三栏和回收站是普通区的同一套组件，这个页面指定它们用私密笔记本这个空间。
-->
<script setup lang="ts">
import TrashPage from '../../notes/ui-desktop/TrashPage.vue';
import LibraryLayout from '../../shell/ui-desktop/LibraryLayout.vue';
import { useVaultPage } from '../core/useVaultPage';
import VaultBanner from './VaultBanner.vue';
import VaultCreateWizard from './VaultCreateWizard.vue';
import VaultUnlockPanel from './VaultUnlockPanel.vue';

const { text, view, loadError, retry, leave } = useVaultPage();
</script>

<template>
    <LibraryLayout v-if="view === 'library'" test-id="vault-library">
        <template #sider-top="{ collapsed }">
            <VaultBanner :collapsed="collapsed" />
        </template>
    </LibraryLayout>
    <TrashPage v-else-if="view === 'trash'" />
    <n-layout v-else position="absolute" data-testid="vault-gate">
        <n-layout-header bordered style="height: 56px">
            <n-flex align="center" style="height: 100%; padding: 0 16px">
                <n-button quaternary size="small" data-testid="vault-gate-back" @click="leave">
                    <template #icon>
                        <Icon name="lucide:arrow-left" />
                    </template>
                    {{ text.backToNormal }}
                </n-button>
                <Icon name="lucide:lock-keyhole" size="18" />
                <n-text strong>{{ text.name }}</n-text>
            </n-flex>
        </n-layout-header>
        <n-layout position="absolute" style="top: 56px" :native-scrollbar="false" content-style="padding: 48px 24px">
            <n-flex justify="center">
                <n-spin v-if="view === 'loading'" :description="text.loading" style="padding: 48px 0" />
                <n-result
                    v-else-if="view === 'error'"
                    status="error"
                    :title="text.loadFailed"
                    :description="loadError ?? undefined"
                    data-testid="vault-load-error"
                >
                    <template #footer>
                        <n-button type="primary" @click="retry">{{ text.retry }}</n-button>
                    </template>
                </n-result>
                <VaultCreateWizard v-else-if="view === 'create'" />
                <VaultUnlockPanel v-else />
            </n-flex>
        </n-layout>
    </n-layout>
</template>
