<!-- 移动端 设置 · 用量：当日用量相对预算的进度、数据库大小、近 30 天的记录。 -->
<script setup lang="ts">
import { toneColor } from '../../shell/ui-mobile/tone';
import { formatFileSize, useUsageSection } from '../core/useSettingsSections';
import PaneAlert from '../../shell/ui-mobile/PaneAlert.vue';
import PaneNote from './PaneNote.vue';
import SettingsPane from './SettingsPane.vue';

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
</script>

<template>
    <SettingsPane :loading="loading && !usage" test-id="settings-usage">
        <template v-if="usage">
            <van-cell-group inset style="margin-top: 12px">
                <van-cell :label="resets" center>
                    <template #title>
                        <van-tag
                            :type="usage.state === 'normal' ? 'success' : 'warning'"
                            size="medium"
                            data-testid="usage-state"
                        >
                            {{ stateLabel }}
                        </van-tag>
                    </template>
                    <template #right-icon>
                        <van-button size="small" :loading="loading" @click="refresh">
                            <template #icon><Icon name="lucide:refresh-cw" /></template>
                            {{ text.refresh }}
                        </van-button>
                    </template>
                </van-cell>
            </van-cell-group>
            <PaneAlert v-if="stateHint" tone="warning">{{ stateHint }}</PaneAlert>

            <van-cell-group inset style="margin-top: 12px">
                <van-cell
                    v-for="meter in meters"
                    :key="meter.key"
                    :title="meter.label"
                    :data-testid="`usage-${meter.key}`"
                >
                    <template #label>
                        {{ meter.detail }}
                        <van-progress
                            track-color="var(--van-border-color)"
                            :percentage="meter.percentage"
                            :color="toneColor(meter.status)"
                            :show-pivot="false"
                            stroke-width="8"
                            style="margin-top: 8px"
                        />
                    </template>
                </van-cell>
            </van-cell-group>

            <van-cell-group inset style="margin-top: 12px">
                <van-cell :title="text.database">
                    <template #label
                        ><span data-testid="usage-database">{{ database }}</span></template
                    >
                </van-cell>
                <van-cell v-if="databaseRegion" :title="text.databaseRegion">
                    <template #label
                        ><span data-testid="usage-database-region">{{ databaseRegion }}</span></template
                    >
                </van-cell>
                <van-cell :title="text.storage">
                    <template #label>
                        <span data-testid="usage-storage">
                            {{
                                usage.storage.enabled
                                    ? text.storageEnabled(
                                          formatFileSize(usage.storage.used_bytes),
                                          formatFileSize(usage.storage.quota_bytes),
                                      )
                                    : text.storageDisabled
                            }}
                        </span>
                    </template>
                </van-cell>
                <van-cell :title="text.shares">
                    <template #label
                        ><span data-testid="usage-shares">{{ shares }}</span></template
                    >
                </van-cell>
            </van-cell-group>
            <PaneNote>{{ text.approx }}</PaneNote>

            <van-cell-group inset :title="text.history">
                <van-cell
                    v-for="row in history"
                    :key="row.day"
                    :title="row.day"
                    :label="`${text.requests} ${row.requests} · ${text.rowsWritten} ${row.rows_written} · ${text.rowsRead} ${row.rows_read}`"
                />
            </van-cell-group>
        </template>
    </SettingsPane>
</template>
