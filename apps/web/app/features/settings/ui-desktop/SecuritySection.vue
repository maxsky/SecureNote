<!--
    设置 · 安全（D48，2026-12-15 定的二级菜单）：/settings/security 是几项的列表（主密码、Passkey、登录的设备、
    人机验证、私密笔记本），点一项进到 /settings/security/<项>，上面是回到列表的箭头和这一项的标题。
    每一项还是原来的分区组件。几项和打开的是哪一项由设置页传进来（不在这里再调用 useSettingsPage：
    它会再登记一份「再次验证」）。
-->
<script setup lang="ts">
import { computed } from 'vue';
import PasskeysSection from '../../passkeys/ui-desktop/PasskeysSection.vue';
import PasskeyUnlockAction from '../../vault/ui-desktop/PasskeyUnlockAction.vue';
import VaultSection from '../../vault/ui-desktop/VaultSection.vue';
import type { SecurityPart } from '../core/sections';
import PasswordSection from './PasswordSection.vue';
import SessionsSection from './SessionsSection.vue';
import SettingsPane from './SettingsPane.vue';
import TurnstileSection from './TurnstileSection.vue';

const props = defineProps<{
    parts: { name: SecurityPart; label: string; hint: string }[];
    /** 打开的那一项；null 时显示列表 */
    current: SecurityPart | null;
}>();
const emit = defineEmits<{ open: [name: SecurityPart]; back: [] }>();

// 图标打包时会扫描整个 .vue 文件，写在脚本里的名字也能找到。Passkey 和登录页、Passkey 列表用的是同一个
const ICONS: Record<SecurityPart, string> = {
    password: 'lucide:rectangle-ellipsis',
    passkeys: 'lucide:key-round',
    sessions: 'lucide:monitor-smartphone',
    turnstile: 'lucide:bot-off',
    vault: 'lucide:lock-keyhole',
};

const title = computed(() => props.parts.find((item) => item.name === props.current)?.label ?? '');
</script>

<template>
    <template v-if="current">
        <n-page-header :title="title" style="padding: 0 24px 24px" @back="emit('back')">
            <template #back>
                <Icon name="lucide:arrow-left" data-testid="settings-security-back" />
            </template>
        </n-page-header>
        <PasswordSection v-if="current === 'password'" />
        <PasskeysSection v-else-if="current === 'passkeys'">
            <!-- Passkey 的分区不认识私密笔记本：「用于解锁私密笔记本」由私密笔记本的功能域插进来 -->
            <template #actions="{ passkey, reload }">
                <PasskeyUnlockAction :passkey="passkey" @changed="reload" />
            </template>
        </PasskeysSection>
        <SessionsSection v-else-if="current === 'sessions'" />
        <TurnstileSection v-else-if="current === 'turnstile'" />
        <VaultSection v-else />
    </template>
    <SettingsPane v-else test-id="settings-security" narrow>
        <n-list bordered hoverable clickable>
            <n-list-item
                v-for="item in parts"
                :key="item.name"
                tabindex="0"
                :data-testid="`settings-part-${item.name}`"
                @click="emit('open', item.name)"
                @keydown.enter="emit('open', item.name)"
            >
                <template #prefix>
                    <Icon :name="ICONS[item.name]" size="20" />
                </template>
                <n-thing :title="item.label" :description="item.hint" />
                <template #suffix>
                    <Icon name="lucide:chevron-right" size="18" />
                </template>
            </n-list-item>
        </n-list>
    </SettingsPane>
</template>
