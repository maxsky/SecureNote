<!-- 设置 · 分享：所有分享的列表和批量撤销、分享的限额、熔断的状态。 -->
<script setup lang="ts">
import FormActions from '../../settings/ui-desktop/FormActions.vue';
import SettingsPane from '../../settings/ui-desktop/SettingsPane.vue';
import { type DataTableColumns, type DataTableRowKey, NButton, NText } from 'naive-ui';
import { h } from 'vue';
import { SETTINGS_TEXT } from '../../settings/core/texts';
import { SHARE_TEXT } from '../core/texts';
import { type ShareRow, useSharesSection } from '../core/useSharesSection';

const saveText = SETTINGS_TEXT.save;
const itemText = SHARE_TEXT.item;
const {
    text,
    loading,
    loaded,
    refresh,
    disabled,
    rows,
    countLabel,
    checked,
    revoking,
    revoke,
    revokeChecked,
    openNote,
    fields,
    values,
    allowMedia,
    saving,
    saveLimits,
    breaker,
    breakerError,
    breakerBusy,
    initBreaker,
    liftBreaker,
} = useSharesSection();

const columns: DataTableColumns<ShareRow> = [
    { type: 'selection' },
    {
        title: text.note,
        key: 'title',
        ellipsis: { tooltip: true },
        render: (row) =>
            h(NButton, { text: true, type: 'primary', onClick: () => openNote(row.noteId) }, () => row.title),
    },
    { title: text.expires, key: 'expires', width: 150 },
    {
        title: text.password,
        key: 'hasPassword',
        width: 60,
        render: (row) => row.passwordLabel,
    },
    {
        title: text.views,
        key: 'views',
        width: 100,
        render: (row) => h(NText, { depth: row.exhausted ? 3 : 1 }, () => row.views),
    },
    { title: text.requestsToday, key: 'requestsToday', width: 90 },
    {
        title: text.actions,
        key: 'actions',
        width: 70,
        render: (row) =>
            h(
                NButton,
                { size: 'tiny', type: 'error', quaternary: true, onClick: () => revoke(row.id) },
                () => itemText.revoke,
            ),
    },
];
const rowKey = (row: ShareRow): string => row.id;
const rowProps = (): Record<string, string> => ({ 'data-testid': 'shares-row' });
const onChecked = (keys: DataTableRowKey[]): void => {
    checked.value = keys.map(String);
};
</script>

<template>
    <SettingsPane :loading="loading && !loaded" test-id="settings-shares">
        <n-flex v-if="loaded" vertical :size="24">
            <n-alert v-if="disabled" type="warning" :bordered="false" data-testid="shares-disabled">
                {{ text.disabled }}
            </n-alert>

            <n-card size="small" :title="text.all">
                <template #header-extra>
                    <n-flex align="center" size="small">
                        <n-text depth="3" data-testid="shares-count">{{ countLabel }}</n-text>
                        <n-button size="tiny" quaternary :loading="loading" :title="text.refresh" @click="refresh">
                            <template #icon><Icon name="lucide:refresh-cw" /></template>
                        </n-button>
                    </n-flex>
                </template>
                <n-flex vertical :size="16">
                    <n-empty v-if="rows.length === 0" :description="text.empty" />
                    <template v-else>
                        <n-data-table
                            size="small"
                            :columns="columns"
                            :data="rows"
                            :row-key="rowKey"
                            :row-props="rowProps"
                            :checked-row-keys="checked"
                            :bordered="false"
                            :max-height="360"
                            data-testid="shares-table"
                            @update:checked-row-keys="onChecked"
                        />
                        <n-flex justify="space-between" align="center">
                            <n-text depth="3">{{ text.approx }}</n-text>
                        </n-flex>
                        <n-flex>
                            <n-button
                                type="error"
                                ghost
                                size="small"
                                :disabled="checked.length === 0"
                                :loading="revoking"
                                data-testid="shares-revoke-selected"
                                @click="revokeChecked"
                            >
                                {{ text.revokeSelected(checked.length) }}
                            </n-button>
                        </n-flex>
                    </template>
                </n-flex>
            </n-card>

            <n-card size="small" :title="text.limits">
                <n-flex vertical :size="16">
                    <n-text depth="3">{{ text.limitsIntro }}</n-text>
                    <n-form
                        label-placement="top"
                        :disabled="saving"
                        style="max-width: 560px"
                        @submit.prevent="saveLimits"
                    >
                        <n-form-item
                            v-for="field in fields"
                            :key="field.key"
                            :label="field.label"
                            :feedback="field.hint"
                        >
                            <n-input-number
                                v-model:value="values[field.key]"
                                :min="field.min"
                                :max="field.max"
                                :precision="0"
                                :show-button="false"
                                style="width: 100%"
                                :data-testid="`limit-${field.key}`"
                            />
                        </n-form-item>
                        <n-form-item :label="text.labels.share_allow_media" :feedback="text.hints.share_allow_media">
                            <n-switch v-model:value="allowMedia" data-testid="limit-share_allow_media" />
                        </n-form-item>
                        <FormActions>
                            <n-button
                                type="primary"
                                attr-type="submit"
                                :loading="saving"
                                data-testid="shares-limits-save"
                            >
                                {{ saveText }}
                            </n-button>
                        </FormActions>
                    </n-form>
                </n-flex>
            </n-card>

            <n-card v-if="breaker" size="small" :title="text.breaker.title" data-testid="share-breaker">
                <n-flex vertical :size="16">
                    <n-text depth="3">{{ text.breaker.intro }}</n-text>
                    <n-text v-if="breaker.state === 'not_configured'" data-testid="breaker-state">
                        {{ text.breaker.notConfigured }}
                    </n-text>
                    <template v-else-if="breaker.state === 'not_ready'">
                        <n-text data-testid="breaker-state">{{ text.breaker.notReady }}</n-text>
                        <n-flex>
                            <n-button :loading="breakerBusy" data-testid="breaker-init" @click="initBreaker">
                                {{ text.breaker.init }}
                            </n-button>
                        </n-flex>
                    </template>
                    <template v-else-if="breaker.state === 'active'">
                        <n-alert type="warning" :bordered="false" data-testid="breaker-state">
                            {{ breaker.summary }}
                        </n-alert>
                        <n-flex>
                            <n-button :loading="breakerBusy" data-testid="breaker-lift" @click="liftBreaker">
                                {{ text.breaker.lift }}
                            </n-button>
                        </n-flex>
                    </template>
                    <template v-else>
                        <n-text data-testid="breaker-state">{{ breaker.summary }}</n-text>
                        <n-text depth="3">{{ breaker.threshold }}</n-text>
                        <n-text v-if="breaker.held" depth="3">{{ text.breaker.held }}</n-text>
                    </template>
                    <n-alert v-if="breakerError" type="error" :bordered="false" data-testid="breaker-error">
                        {{ breakerError }}
                    </n-alert>
                    <n-text v-if="breaker.state !== 'not_configured'" depth="3">{{ text.breaker.workersDev }}</n-text>
                </n-flex>
            </n-card>
        </n-flex>
    </SettingsPane>
</template>
