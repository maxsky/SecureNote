<!-- 设置 · 备份：定期备份的设置、备份列表、立即备份、浏览与恢复、下载、删除。需要实例启用了 R2。 -->
<script setup lang="ts">
import FormActions from '../../settings/ui-desktop/FormActions.vue';
import SettingsPane from '../../settings/ui-desktop/SettingsPane.vue';
import VaultUnlockPanel from '../../vault/ui-desktop/VaultUnlockPanel.vue';
import type { DataTableColumns, DataTableRowKey } from 'naive-ui';
import { SETTINGS_TEXT } from '../../settings/core/texts';
import type { BackupVaultRow } from '../core/useBackupVault';
import { type BrowserRow, useBackupsSection } from '../core/useBackupsSection';

const saveText = SETTINGS_TEXT.save;
const {
    text,
    available,
    loading,
    loaded,
    form,
    intervalRange,
    keepRange,
    saving,
    saveSettings,
    starting,
    running,
    startNow,
    nextLabel,
    totalLabel,
    backups,
    remove,
    removeAll,
    browser,
    browserTitle,
    rows,
    vaultGroup,
    vaultRows,
    checkedCount,
    browse,
    restore,
    otpItems,
    restoreOtp,
    downloading,
    download,
} = useBackupsSection();
const {
    text: vaultText,
    state: vaultState,
    count: vaultCount,
    rebuilt: vaultRebuilt,
    checked: vaultChecked,
    unlockDialog,
    secretDialog,
    askSecret,
    switchSecretMode,
    cancelSecret,
    submitSecret,
} = vaultGroup;

const columns: DataTableColumns<BrowserRow> = [
    { type: 'selection' },
    { title: text.browser.noteTitle, key: 'title', ellipsis: { tooltip: true } },
    { title: text.browser.folder, key: 'folder', width: 160, ellipsis: { tooltip: true } },
    {
        title: text.browser.updated,
        key: 'updated',
        width: 210,
        render: (row) => row.updatedLabel,
    },
];
const rowKey = (row: BrowserRow): string => row.id;
const onChecked = (keys: DataTableRowKey[]): void => {
    browser.checked = keys.map(String);
};
// 私密笔记本那一组：解不开的不能选
const vaultColumns: DataTableColumns<BackupVaultRow> = [
    { type: 'selection', disabled: (row) => row.broken },
    ...(columns.slice(1) as DataTableColumns<BackupVaultRow>),
];
const vaultRowKey = (row: BackupVaultRow): string => row.id;
const onVaultChecked = (keys: DataTableRowKey[]): void => {
    vaultChecked.value = keys.map(String);
};
/** 确定由视图模型解开之后关掉 */
function onSecretConfirm(): boolean {
    void submitSecret();
    return false;
}
</script>

<template>
    <SettingsPane :loading="loading && !loaded" test-id="settings-backups">
        <n-alert
            v-if="!available"
            type="info"
            :bordered="false"
            :title="text.disabledTitle"
            data-testid="backups-disabled"
        >
            {{ text.disabledMessage }}
        </n-alert>
        <n-flex v-else-if="loaded" vertical :size="24">
            <n-card size="small" :title="text.settings">
                <n-form
                    label-placement="top"
                    :disabled="saving"
                    style="max-width: 560px"
                    @submit.prevent="saveSettings"
                >
                    <n-form-item :label="text.enabled">
                        <n-switch v-model:value="form.enabled" data-testid="backup-enabled" />
                    </n-form-item>
                    <n-form-item :label="text.interval" :feedback="text.range(intervalRange.min, intervalRange.max)">
                        <n-input-number
                            v-model:value="form.intervalDays"
                            :min="intervalRange.min"
                            :max="intervalRange.max"
                            :precision="0"
                            style="width: 100%"
                            data-testid="backup-interval"
                        />
                    </n-form-item>
                    <n-form-item :label="text.keep" :feedback="text.keepHint">
                        <n-input-number
                            v-model:value="form.keep"
                            :min="keepRange.min"
                            :max="keepRange.max"
                            :precision="0"
                            style="width: 100%"
                            data-testid="backup-keep"
                        />
                    </n-form-item>
                    <n-form-item :label="text.retain" :feedback="text.retainHint">
                        <n-switch v-model:value="form.retain" data-testid="backup-retain" />
                    </n-form-item>
                    <FormActions>
                        <n-button type="primary" attr-type="submit" :loading="saving" data-testid="backup-save">
                            {{ saveText }}
                        </n-button>
                    </FormActions>
                </n-form>
            </n-card>
            <n-card size="small" :title="text.list">
                <template #header-extra>
                    <n-button
                        type="primary"
                        size="small"
                        :loading="starting || running"
                        data-testid="backup-start"
                        @click="startNow"
                    >
                        <template #icon><Icon name="lucide:archive" /></template>
                        {{ text.startNow }}
                    </n-button>
                </template>
                <n-flex vertical :size="16">
                    <n-text depth="3">{{ nextLabel }}。{{ totalLabel }}。</n-text>
                    <n-empty v-if="backups.length === 0" :description="text.empty" />
                    <n-table v-else size="small" :bordered="false" data-testid="backup-list">
                        <thead>
                            <tr>
                                <th>{{ text.time }}</th>
                                <th>{{ text.status }}</th>
                                <th>{{ text.size }}</th>
                                <th>{{ text.notes }}</th>
                                <th>{{ text.actions }}</th>
                            </tr>
                        </thead>
                        <tbody>
                            <tr v-for="backup in backups" :key="backup.id" data-testid="backup-item">
                                <td>{{ backup.time }} · {{ backup.trigger }}</td>
                                <td>
                                    <n-tag
                                        size="small"
                                        :bordered="false"
                                        :type="backup.tone"
                                        :data-status="backup.status"
                                    >
                                        {{ backup.statusLabel }}
                                    </n-tag>
                                </td>
                                <td>{{ backup.size }}</td>
                                <td>{{ backup.notes }}</td>
                                <td>
                                    <n-flex size="small">
                                        <template v-if="backup.status === 'complete'">
                                            <n-button
                                                size="tiny"
                                                data-testid="backup-browse"
                                                @click="browse(backup.id, backup.startedAt)"
                                            >
                                                {{ text.browse }}
                                            </n-button>
                                            <n-button
                                                size="tiny"
                                                :loading="downloading === backup.id"
                                                data-testid="backup-download"
                                                @click="download(backup.id, backup.startedAt)"
                                            >
                                                {{ text.download }}
                                            </n-button>
                                        </template>
                                        <n-button
                                            size="tiny"
                                            type="error"
                                            quaternary
                                            data-testid="backup-remove"
                                            @click="remove(backup.id, backup.startedAt)"
                                        >
                                            {{ text.remove }}
                                        </n-button>
                                    </n-flex>
                                </td>
                            </tr>
                        </tbody>
                    </n-table>
                    <n-flex v-if="backups.length > 1" justify="end">
                        <n-button size="small" type="error" quaternary @click="removeAll">
                            {{ text.removeAll }}
                        </n-button>
                    </n-flex>
                    <n-text depth="3">{{ text.limits }}</n-text>
                </n-flex>
            </n-card>
        </n-flex>
        <n-modal
            v-model:show="browser.show"
            preset="card"
            :title="browserTitle"
            :mask-closable="false"
            style="width: 880px; max-width: 94vw"
            data-testid="backup-browser"
        >
            <n-flex vertical>
                <n-text v-if="browser.loading" depth="3">
                    {{ text.browser.loading(browser.loading.done, browser.loading.total) }}
                </n-text>
                <template v-else>
                    <n-input
                        v-model:value="browser.filter"
                        clearable
                        :placeholder="text.browser.search"
                        :input-props="{ name: 'backup-filter', autocomplete: 'off' }"
                    />
                    <n-data-table
                        size="small"
                        :columns="columns"
                        :data="rows"
                        :row-key="rowKey"
                        :checked-row-keys="browser.checked"
                        :max-height="vaultState === 'open' ? 200 : 360"
                        data-testid="backup-notes"
                        @update:checked-row-keys="onChecked"
                    />
                    <!-- 私密笔记本单独一组：锁着时只有篇数和「解锁」，解开之后和上面一样能选 -->
                    <template v-if="vaultState !== 'none'">
                        <n-flex align="center" size="small" style="margin-top: 4px" data-testid="backup-vault-group">
                            <Icon name="lucide:lock" />
                            <n-text strong>{{ vaultText.title }}</n-text>
                            <n-text depth="3">{{ vaultText.count(vaultCount) }}</n-text>
                        </n-flex>
                        <n-data-table
                            v-if="vaultState === 'open'"
                            size="small"
                            :columns="vaultColumns"
                            :data="vaultRows"
                            :row-key="vaultRowKey"
                            :checked-row-keys="vaultChecked"
                            :max-height="200"
                            data-testid="backup-vault-notes"
                            @update:checked-row-keys="onVaultChecked"
                        />
                        <n-text
                            v-if="vaultState === 'open' && vaultRebuilt"
                            depth="3"
                            data-testid="backup-vault-rebuilt"
                        >
                            {{ vaultText.rebuiltNote }}
                        </n-text>
                        <n-alert v-else type="info" :bordered="false" data-testid="backup-vault-state">
                            <n-flex align="center" justify="space-between" :wrap="false">
                                <n-text v-if="vaultState === 'absent'">{{ vaultText.absent(vaultCount) }}</n-text>
                                <n-text v-else-if="vaultState === 'locked'">{{ vaultText.locked(vaultCount) }}</n-text>
                                <n-text v-else-if="vaultState === 'opening'">{{ vaultText.opening }}</n-text>
                                <n-text v-else-if="vaultState === 'needs_secret'">
                                    {{ vaultText.needsSecret(vaultCount) }}
                                </n-text>
                                <n-text v-else>{{ vaultText.unavailable(vaultCount) }}</n-text>
                                <n-button
                                    v-if="vaultState === 'locked'"
                                    size="small"
                                    type="primary"
                                    data-testid="backup-vault-unlock"
                                    @click="unlockDialog = true"
                                >
                                    <template #icon><Icon name="lucide:lock-open" /></template>
                                    {{ vaultText.unlock }}
                                </n-button>
                                <n-button
                                    v-else-if="vaultState === 'needs_secret'"
                                    size="small"
                                    type="primary"
                                    data-testid="backup-vault-secret"
                                    @click="askSecret"
                                >
                                    {{ vaultText.enterSecret }}
                                </n-button>
                            </n-flex>
                        </n-alert>
                    </template>
                    <!-- 验证码器（格式 3 起）：网页碰不到它，只能让服务端从备份里原样写回，之后在 App 里解锁 -->
                    <n-alert
                        v-if="otpItems > 0"
                        type="info"
                        :bordered="false"
                        :title="text.browser.otp.title"
                        data-testid="backup-otp"
                    >
                        <n-flex vertical size="small" align="start">
                            <n-text>{{ text.browser.otp.note(otpItems) }}</n-text>
                            <n-button
                                size="small"
                                type="primary"
                                :loading="browser.otpRestoring !== null"
                                :disabled="!!browser.restoring"
                                data-testid="backup-otp-restore"
                                @click="restoreOtp"
                            >
                                {{ text.browser.otp.restore }}
                            </n-button>
                        </n-flex>
                    </n-alert>
                    <n-alert
                        v-if="browser.report"
                        type="success"
                        :bordered="false"
                        :title="text.report.title"
                        data-testid="restore-report"
                    >
                        <n-flex vertical size="small">
                            <n-text v-if="browser.report.restored">
                                {{ text.report.restored(browser.report.restored) }}
                            </n-text>
                            <n-text v-if="browser.report.copies">
                                {{ text.report.copies(browser.report.copies) }}
                            </n-text>
                            <n-text v-if="browser.report.folders">
                                {{ text.report.folders(browser.report.folders) }}
                            </n-text>
                            <n-text
                                v-if="
                                    browser.report.vault.restored ||
                                    browser.report.vault.copies ||
                                    browser.report.vault.folders
                                "
                                data-testid="restore-report-vault"
                            >
                                {{
                                    text.report.vault(
                                        browser.report.vault.restored,
                                        browser.report.vault.copies,
                                        browser.report.vault.folders,
                                    )
                                }}
                            </n-text>
                            <n-text v-if="browser.report.skippedTrashed">
                                {{ text.report.skippedTrashed(browser.report.skippedTrashed) }}
                            </n-text>
                            <n-text v-if="browser.report.skippedVault">
                                {{ text.report.skippedVault(browser.report.skippedVault) }}
                            </n-text>
                            <template v-if="browser.report.missingAttachments.length">
                                <n-text>
                                    {{ text.report.missing(browser.report.missingAttachments.length) }}
                                    {{ browser.report.missingAttachments.join('、') }}
                                </n-text>
                                <n-text depth="3" data-testid="restore-missing-hint">{{
                                    text.report.missingHint
                                }}</n-text>
                            </template>
                            <template v-if="browser.report.failed.length">
                                <n-text type="error">{{ text.report.failed(browser.report.failed.length) }}</n-text>
                                <n-text
                                    v-for="item in browser.report.failed"
                                    :key="item.title + item.reason"
                                    type="error"
                                >
                                    {{ item.title || text.browser.untitled }}：{{ item.reason }}
                                </n-text>
                            </template>
                        </n-flex>
                    </n-alert>
                </template>
            </n-flex>
            <template #footer>
                <n-flex justify="space-between" align="center">
                    <n-text depth="3">
                        {{
                            browser.restoring
                                ? text.browser.progress(browser.restoring.done, browser.restoring.total)
                                : text.browser.selected(checkedCount)
                        }}
                    </n-text>
                    <n-flex size="small">
                        <n-button
                            :disabled="checkedCount === 0 || !!browser.restoring || !!browser.loading"
                            data-testid="restore-copy"
                            @click="restore('copy', false)"
                        >
                            {{ text.browser.asCopy }}
                        </n-button>
                        <n-button
                            :disabled="checkedCount === 0 || !!browser.restoring || !!browser.loading"
                            data-testid="restore-overwrite"
                            @click="restore('overwrite', false)"
                        >
                            {{ text.browser.overwrite }}
                        </n-button>
                        <n-button
                            type="warning"
                            :disabled="!!browser.restoring || !!browser.loading"
                            :loading="!!browser.restoring"
                            data-testid="restore-all"
                            @click="restore('overwrite', true)"
                        >
                            {{ text.browser.whole }}
                        </n-button>
                    </n-flex>
                </n-flex>
            </template>
        </n-modal>
        <!-- 在这里解锁私密笔记本：解锁之后这个框自己关掉，浏览窗口里私密的那一组随之解开 -->
        <n-modal v-model:show="unlockDialog" data-testid="backup-vault-unlock-dialog">
            <VaultUnlockPanel />
        </n-modal>
        <!-- 备份之后重建过私密笔记本：输入备份时的二级密码（或者恢复密钥） -->
        <n-modal
            :show="secretDialog.show"
            preset="dialog"
            type="info"
            :title="vaultText.secretTitle"
            :positive-text="secretDialog.busy ? vaultText.deriving : vaultText.submit"
            :negative-text="vaultText.cancel"
            :loading="secretDialog.busy"
            :mask-closable="false"
            :closable="false"
            :close-on-esc="false"
            :on-positive-click="onSecretConfirm"
            data-testid="backup-vault-secret-dialog"
            @negative-click="cancelSecret"
        >
            <n-flex vertical>
                <n-text>{{ vaultText.secretIntro }}</n-text>
                <n-form-item
                    :label="secretDialog.mode === 'password' ? vaultText.password : vaultText.recoveryKey"
                    :validation-status="secretDialog.error ? 'error' : undefined"
                    :feedback="secretDialog.error ?? undefined"
                >
                    <n-input
                        v-if="secretDialog.mode === 'password'"
                        v-model:value="secretDialog.value"
                        type="password"
                        show-password-on="click"
                        autofocus
                        :disabled="secretDialog.busy"
                        :input-props="{ autocomplete: 'off', name: 'backup-vault-password' }"
                        data-testid="backup-vault-password"
                        @keydown.enter.prevent="submitSecret"
                    />
                    <n-input
                        v-else
                        v-model:value="secretDialog.value"
                        type="textarea"
                        :autosize="{ minRows: 3, maxRows: 4 }"
                        :disabled="secretDialog.busy"
                        :input-props="{ autocomplete: 'off', name: 'backup-vault-recovery-key', spellcheck: false }"
                        data-testid="backup-vault-recovery-key"
                    />
                </n-form-item>
                <n-flex>
                    <n-button
                        text
                        :disabled="secretDialog.busy"
                        data-testid="backup-vault-switch"
                        @click="switchSecretMode"
                    >
                        {{ secretDialog.mode === 'password' ? vaultText.useRecovery : vaultText.usePassword }}
                    </n-button>
                </n-flex>
            </n-flex>
        </n-modal>
    </SettingsPane>
</template>
