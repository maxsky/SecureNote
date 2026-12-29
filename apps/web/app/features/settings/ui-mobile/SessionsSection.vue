<!-- 移动端 设置 · 安全 · 登录的设备：列出所有会话，可以登出别的设备。 -->
<script setup lang="ts">
import { useSessionsSection } from '../core/useSettingsSections';
import SettingsPane from './SettingsPane.vue';

const { text, sessions, loading, busyId, revoke, kindLabel, lastSeen, expires } = useSessionsSection();
</script>

<template>
    <SettingsPane :loading="loading && sessions.length === 0" test-id="settings-sessions">
        <van-cell-group v-if="sessions.length > 0" inset style="margin-top: 12px">
            <van-cell
                v-for="session in sessions"
                :key="session.id"
                :label="`${lastSeen(session)} · ${expires(session)}`"
                center
                data-testid="session-item"
            >
                <template #icon>
                    <Icon
                        :name="session.kind === 'app' ? 'lucide:smartphone' : 'lucide:monitor'"
                        size="20"
                        style="margin-right: 12px"
                    />
                </template>
                <template #title>
                    <van-space :size="6" wrap>
                        {{ session.device_name }}
                        <van-tag plain>{{ kindLabel(session) }}</van-tag>
                        <van-tag v-if="session.current" type="success">{{ text.current }}</van-tag>
                    </van-space>
                </template>
                <template v-if="!session.current" #right-icon>
                    <van-button
                        size="small"
                        type="danger"
                        plain
                        :loading="busyId === session.id"
                        :disabled="busyId !== null && busyId !== session.id"
                        style="margin-left: 12px"
                        data-testid="session-revoke"
                        @click="revoke(session)"
                    >
                        {{ text.revoke }}
                    </van-button>
                </template>
            </van-cell>
        </van-cell-group>
    </SettingsPane>
</template>
