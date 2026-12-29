<!--
    移动端私密笔记本里列表导航栏下面的那一条：标出「现在是在私密笔记本里」，右边是上锁。
    回到普通区用导航栏左边的「返回」（或底部的「笔记」标签），这里不再放。有解不开的条目时多一个提示，点开从底部弹出是哪些。
    逻辑和桌面是同一份（core/useVaultBanner.ts）。
-->
<script setup lang="ts">
import HintCell from '../../settings/ui-mobile/HintCell.vue';
import { useVaultBanner } from '../core/useVaultBanner';

const { text, locking, lock, broken, brokenLabel, showBroken, purgingId, purgeBroken, describeBroken, hintOf } =
    useVaultBanner();
</script>

<template>
    <!-- Vant 通知栏的浅黄底色在深色模式下不变：底色用卡片的背景色，文字用警示色，两种模式都跟着主题 -->
    <van-notice-bar
        :scrollable="false"
        color="var(--van-warning-color)"
        background="var(--van-background-2)"
        data-testid="vault-banner"
    >
        <template #left-icon>
            <Icon name="lucide:lock-keyhole-open" style="margin-right: 8px; flex: none" />
        </template>
        <span data-testid="vault-badge">{{ text.banner.badge }}</span>
        <template #right-icon>
            <van-space :size="8">
                <van-button
                    v-if="broken.length > 0"
                    size="mini"
                    type="danger"
                    plain
                    data-testid="vault-broken"
                    @click="showBroken = true"
                >
                    {{ brokenLabel }}
                </van-button>
                <van-button size="mini" type="warning" :loading="locking" data-testid="vault-lock" @click="lock">
                    <template #icon><Icon name="lucide:lock" /></template>
                    {{ text.banner.lock }}
                </van-button>
            </van-space>
        </template>
    </van-notice-bar>

    <van-popup
        v-model:show="showBroken"
        position="bottom"
        round
        closeable
        safe-area-inset-bottom
        style="max-height: 80%"
        data-testid="vault-broken-dialog"
    >
        <van-nav-bar :title="text.broken.title" :border="false" />
        <van-cell-group inset style="margin-bottom: 16px">
            <HintCell :text="text.broken.intro" />
            <van-cell
                v-for="item in broken"
                :key="item.id"
                :title="describeBroken(item)"
                data-testid="vault-broken-item"
            >
                <template #icon>
                    <Icon
                        :name="item.type === 'folder' ? 'lucide:folder' : 'lucide:file-text'"
                        style="margin-right: 8px; align-self: center"
                    />
                </template>
                <template #label>
                    {{ hintOf(item) }}
                    <van-button
                        v-if="item.type === 'note'"
                        size="small"
                        type="danger"
                        plain
                        style="margin-top: 8px; display: block"
                        :loading="purgingId === item.id"
                        :disabled="purgingId !== null && purgingId !== item.id"
                        data-testid="vault-broken-purge"
                        @click="purgeBroken(item)"
                    >
                        {{ text.broken.purge }}
                    </van-button>
                </template>
            </van-cell>
        </van-cell-group>
    </van-popup>
</template>
