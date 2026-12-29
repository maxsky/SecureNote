<!-- 设置 · 安全 · 登录的设备：列出所有会话，可以登出别的设备。 -->
<script setup lang="ts">
import SettingsPane from './SettingsPane.vue';
import { useSessionsSection } from '../core/useSettingsSections';

const { text, sessions, loading, busyId, revoke, kindLabel, lastSeen, expires } = useSessionsSection();
</script>

<template>
    <SettingsPane :loading="loading && sessions.length === 0" test-id="settings-sessions">
        <!-- 带边框：浅色、深色下都是一块有内边距的卡片（不带的话深色下是一块贴着内容的底色） -->
        <n-list bordered :show-divider="true">
            <n-list-item v-for="session in sessions" :key="session.id" data-testid="session-item">
                <template #prefix>
                    <Icon :name="session.kind === 'app' ? 'lucide:smartphone' : 'lucide:monitor'" size="20" />
                </template>
                <n-thing :description="`${lastSeen(session)} · ${expires(session)}`">
                    <template #header>
                        <n-flex align="center" size="small">
                            {{ session.device_name }}
                            <n-tag size="small" :bordered="false">{{ kindLabel(session) }}</n-tag>
                            <n-tag v-if="session.current" size="small" type="success" :bordered="false">
                                {{ text.current }}
                            </n-tag>
                        </n-flex>
                    </template>
                </n-thing>
                <template v-if="!session.current" #suffix>
                    <n-button
                        size="small"
                        type="error"
                        ghost
                        :loading="busyId === session.id"
                        :disabled="busyId !== null && busyId !== session.id"
                        data-testid="session-revoke"
                        @click="revoke(session)"
                    >
                        {{ text.revoke }}
                    </n-button>
                </template>
            </n-list-item>
        </n-list>
    </SettingsPane>
</template>
