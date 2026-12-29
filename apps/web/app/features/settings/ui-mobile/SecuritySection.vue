<!--
    移动端的设置 · 安全（D48，2026-12-15 定的二级菜单）：/settings/security 是几项的列表，点一项进到
    /settings/security/<项>，导航栏的标题换成这一项、左边回到列表（这两样设置页管）。每一项还是原来的分区组件，
    进到它时才下载。几项和打开的是哪一项由设置页传进来（不在这里再调用 useSettingsPage：它会再登记一份「再次验证」）。
-->
<script setup lang="ts">
import { defineAsyncComponent } from 'vue';
import type { SecurityPart } from '../core/sections';

defineProps<{
    parts: { name: SecurityPart; label: string; hint: string }[];
    /** 打开的那一项；null 时显示列表 */
    current: SecurityPart | null;
}>();
const emit = defineEmits<{ open: [name: SecurityPart] }>();

const PARTS: Record<SecurityPart, ReturnType<typeof defineAsyncComponent>> = {
    password: defineAsyncComponent(() => import('./PasswordSection.vue')),
    passkeys: defineAsyncComponent(() => import('./PasskeysWithVault.vue')),
    sessions: defineAsyncComponent(() => import('./SessionsSection.vue')),
    turnstile: defineAsyncComponent(() => import('./TurnstileSection.vue')),
    vault: defineAsyncComponent(() => import('../../vault/ui-mobile/VaultSection.vue')),
};

// 图标打包时会扫描整个 .vue 文件，写在脚本里的名字也能找到。和桌面的一样
const ICONS: Record<SecurityPart, string> = {
    password: 'lucide:rectangle-ellipsis',
    passkeys: 'lucide:key-round',
    sessions: 'lucide:monitor-smartphone',
    turnstile: 'lucide:bot-off',
    vault: 'lucide:lock-keyhole',
};
</script>

<template>
    <component :is="PARTS[current]" v-if="current" :key="current" />
    <van-cell-group v-else inset style="margin-top: 12px" data-testid="settings-security">
        <van-cell
            v-for="item in parts"
            :key="item.name"
            :title="item.label"
            :label="item.hint"
            is-link
            center
            :data-testid="`settings-part-${item.name}`"
            @click="emit('open', item.name)"
        >
            <template #icon>
                <Icon :name="ICONS[item.name]" size="18" style="margin-right: 12px" />
            </template>
        </van-cell>
    </van-cell-group>
</template>
