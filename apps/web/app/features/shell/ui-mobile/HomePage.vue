<!--
    移动端的主界面（普通区）。私密笔记本的入口在首页导航栏的左边，是一个带钥匙孔的盾牌（用户 2026-12-22 定的，
    和桌面左栏下方的入口对应）；实例没有这项能力时没有这个图标。
-->
<script setup lang="ts">
import { useVaultEntry } from '../core/useVaultEntry';
import IconButton from './IconButton.vue';
import LibraryLayout from './LibraryLayout.vue';

const { text, available, open } = useVaultEntry();
</script>

<template>
    <LibraryLayout>
        <template v-if="available" #home-left>
            <!-- 导航栏左边的插槽不带颜色，用 Vant 导航栏图标的颜色，深色模式下跟着变 -->
            <IconButton
                icon="lucide:shield-keyhole"
                :label="text.entry"
                :size="22"
                style="color: var(--van-nav-bar-icon-color)"
                data-testid="open-vault"
                @click.stop="open"
            />
        </template>
    </LibraryLayout>
</template>
