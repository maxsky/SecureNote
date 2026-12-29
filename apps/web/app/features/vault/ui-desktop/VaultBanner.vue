<!--
    私密笔记本里左栏顶部的那一块：标出「现在是在私密笔记本里」，放上锁和回到普通区的按钮。
    有解不开的条目时在这里提示，点开可以看到是哪些。
-->
<script setup lang="ts">
import { useVaultBanner } from '../core/useVaultBanner';

/** 左栏折起来了：只放图标（私密笔记本的标识、上锁、返回） */
defineProps<{ collapsed?: boolean }>();

const { text, locking, lock, leave, broken, brokenLabel, showBroken, purgingId, purgeBroken, describeBroken, hintOf } =
    useVaultBanner();
</script>

<template>
    <n-flex v-if="collapsed" vertical align="center" :size="4" style="padding: 12px 0 8px" data-testid="vault-banner">
        <n-tooltip placement="right" :width="260">
            <template #trigger>
                <n-button quaternary type="warning" data-testid="vault-badge">
                    <template #icon>
                        <Icon name="lucide:lock-keyhole-open" />
                    </template>
                </n-button>
            </template>
            {{ text.banner.badge }}：{{ text.banner.hint }}
        </n-tooltip>
        <n-tooltip placement="right">
            <template #trigger>
                <n-button quaternary :loading="locking" data-testid="vault-lock" @click="lock">
                    <template #icon>
                        <Icon name="lucide:lock" />
                    </template>
                </n-button>
            </template>
            {{ text.banner.lock }}
        </n-tooltip>
        <n-tooltip placement="right">
            <template #trigger>
                <n-button quaternary data-testid="vault-leave" @click="leave">
                    <template #icon>
                        <Icon name="lucide:arrow-left" />
                    </template>
                </n-button>
            </template>
            {{ text.backToNormal }}
        </n-tooltip>
        <n-tooltip v-if="broken.length > 0" placement="right">
            <template #trigger>
                <n-button quaternary type="error" data-testid="vault-broken" @click="showBroken = true">
                    <template #icon>
                        <Icon name="lucide:triangle-alert" />
                    </template>
                </n-button>
            </template>
            {{ brokenLabel }}
        </n-tooltip>
    </n-flex>
    <n-flex v-else vertical :size="8" style="padding: 12px 12px 8px" data-testid="vault-banner">
        <n-flex justify="space-between" align="center" :wrap="false">
            <n-tooltip :width="260">
                <template #trigger>
                    <n-tag type="warning" :bordered="false" round data-testid="vault-badge">
                        <template #icon>
                            <Icon name="lucide:lock-keyhole-open" />
                        </template>
                        {{ text.banner.badge }}
                    </n-tag>
                </template>
                {{ text.banner.hint }}
            </n-tooltip>
            <n-button size="tiny" type="warning" secondary :loading="locking" data-testid="vault-lock" @click="lock">
                <template #icon>
                    <Icon name="lucide:lock" />
                </template>
                {{ text.banner.lock }}
            </n-button>
        </n-flex>
        <n-flex justify="space-between" align="center">
            <n-button text size="tiny" data-testid="vault-leave" @click="leave">
                <template #icon>
                    <Icon name="lucide:arrow-left" />
                </template>
                {{ text.backToNormal }}
            </n-button>
            <n-button
                v-if="broken.length > 0"
                text
                type="error"
                size="tiny"
                data-testid="vault-broken"
                @click="showBroken = true"
            >
                <template #icon>
                    <Icon name="lucide:triangle-alert" />
                </template>
                {{ brokenLabel }}
            </n-button>
        </n-flex>
    </n-flex>
    <n-divider style="margin: 0" />
    <n-modal
        v-model:show="showBroken"
        preset="card"
        :title="text.broken.title"
        style="max-width: 560px"
        data-testid="vault-broken-dialog"
    >
        <n-flex vertical>
            <n-text depth="3">{{ text.broken.intro }}</n-text>
            <n-list :show-divider="false">
                <n-list-item v-for="item in broken" :key="item.id" data-testid="vault-broken-item">
                    <template #prefix>
                        <Icon :name="item.type === 'folder' ? 'lucide:folder' : 'lucide:file-text'" />
                    </template>
                    <n-thing :title="describeBroken(item)" :description="hintOf(item)" />
                    <template v-if="item.type === 'note'" #suffix>
                        <n-button
                            size="small"
                            type="error"
                            ghost
                            :loading="purgingId === item.id"
                            :disabled="purgingId !== null && purgingId !== item.id"
                            data-testid="vault-broken-purge"
                            @click="purgeBroken(item)"
                        >
                            {{ text.broken.purge }}
                        </n-button>
                    </template>
                </n-list-item>
            </n-list>
        </n-flex>
    </n-modal>
</template>
