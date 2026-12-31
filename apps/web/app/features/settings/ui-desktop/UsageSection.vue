<!-- 设置 · 用量：当日用量相对预算的进度、数据库大小、近 30 天的记录。 -->
<script setup lang="ts">
import SettingsPane from './SettingsPane.vue';
import type { DataTableColumns } from 'naive-ui';
import { formatFileSize, useUsageSection } from '../core/useSettingsSections';

const {
    text,
    usage,
    loading,
    refresh,
    meters,
    stateLabel,
    stateHint,
    resets,
    database,
    databaseRegion,
    shares,
    history,
} = useUsageSection();

const columns: DataTableColumns<{ day: string; requests: string; rows_written: string; rows_read: string }> = [
    { title: text.day, key: 'day' },
    { title: text.requests, key: 'requests', align: 'right' },
    { title: text.rowsWritten, key: 'rows_written', align: 'right' },
    { title: text.rowsRead, key: 'rows_read', align: 'right' },
];
</script>

<template>
    <SettingsPane :loading="loading && !usage" test-id="settings-usage">
        <n-flex v-if="usage" vertical :size="24">
            <n-flex justify="space-between" align="center">
                <n-flex align="center" size="small">
                    <n-tag
                        :type="usage.state === 'normal' ? 'success' : 'warning'"
                        :bordered="false"
                        data-testid="usage-state"
                    >
                        {{ stateLabel }}
                    </n-tag>
                    <n-text depth="3">{{ resets }}</n-text>
                </n-flex>
                <n-button size="small" :loading="loading" @click="refresh">
                    <template #icon>
                        <Icon name="lucide:refresh-cw" />
                    </template>
                    {{ text.refresh }}
                </n-button>
            </n-flex>
            <n-alert v-if="stateHint" type="warning" :bordered="false">{{ stateHint }}</n-alert>
            <n-flex v-for="meter in meters" :key="meter.key" vertical size="small" :data-testid="`usage-${meter.key}`">
                <n-flex justify="space-between">
                    <n-text>{{ meter.label }}</n-text>
                    <n-text depth="3">{{ meter.detail }}</n-text>
                </n-flex>
                <n-progress type="line" :percentage="meter.percentage" :status="meter.status" :height="10" />
            </n-flex>
            <n-descriptions :column="1" label-placement="left" bordered size="small">
                <n-descriptions-item :label="text.database">
                    <n-text data-testid="usage-database">{{ database }}</n-text>
                </n-descriptions-item>
                <n-descriptions-item v-if="databaseRegion" :label="text.databaseRegion">
                    <n-text data-testid="usage-database-region">{{ databaseRegion }}</n-text>
                </n-descriptions-item>
                <n-descriptions-item :label="text.storage">
                    <n-text data-testid="usage-storage">
                        {{
                            usage.storage.enabled
                                ? text.storageEnabled(
                                      formatFileSize(usage.storage.used_bytes),
                                      formatFileSize(usage.storage.quota_bytes),
                                  )
                                : text.storageDisabled
                        }}
                    </n-text>
                </n-descriptions-item>
                <n-descriptions-item :label="text.shares">
                    <n-text data-testid="usage-shares">{{ shares }}</n-text>
                </n-descriptions-item>
            </n-descriptions>
            <n-text depth="3">{{ text.approx }}</n-text>
            <n-card size="small" :title="text.history">
                <n-data-table size="small" :columns="columns" :data="history" :bordered="false" :max-height="320" />
            </n-card>
        </n-flex>
    </SettingsPane>
</template>
