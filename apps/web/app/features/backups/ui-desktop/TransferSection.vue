<!--
    设置 · 导出与导入：把全部笔记打成 ZIP 下载；导入导出包或者 Markdown 文件。
    私密笔记本已经创建时，导出多一组选项（不导出、加密导出、明文导出）；导入加密导出的包时要输入导出时的二级密码。
-->
<script setup lang="ts">
import SettingsPane from '../../settings/ui-desktop/SettingsPane.vue';
import { useTransferSection } from '../core/useTransferSection';

const {
    text,
    attachmentsEnabled,
    busy,
    progress,
    includeAttachments,
    exportSummary,
    result,
    exportAll,
    pickZip,
    pickFiles,
    pickFolder,
    closeResult,
    vaultExists,
    vaultUnlocked,
    vaultMode,
    secretDialog,
    switchSecretMode,
    submitSecret,
    skipSecret,
} = useTransferSection();

const VAULT_MODES = ['none', 'encrypted', 'plain'] as const;

/** 对话框的确定按钮：解开之后由视图模型关掉，这里一律先不关 */
function onSecretConfirm(): boolean {
    void submitSecret();
    return false;
}
</script>

<template>
    <SettingsPane test-id="settings-transfer">
        <n-card :title="text.exportTitle" size="small">
            <n-flex vertical :size="16">
                <n-text depth="3">{{ text.exportIntro }}</n-text>
                <n-checkbox
                    v-model:checked="includeAttachments"
                    :disabled="!attachmentsEnabled || busy !== null"
                    data-testid="export-attachments"
                >
                    {{ text.includeAttachments }}
                </n-checkbox>
                <n-text depth="3">
                    {{ attachmentsEnabled ? text.includeAttachmentsHint : text.attachmentsDisabled }}
                </n-text>
                <n-flex v-if="vaultExists" vertical size="small" data-testid="export-vault">
                    <n-text strong>{{ text.vault.title }}</n-text>
                    <n-radio-group v-model:value="vaultMode" :disabled="!vaultUnlocked || busy !== null">
                        <n-flex>
                            <n-radio
                                v-for="mode in VAULT_MODES"
                                :key="mode"
                                :value="mode"
                                :data-testid="`export-vault-${mode}`"
                            >
                                {{ text.vault.modes[mode] }}
                            </n-radio>
                        </n-flex>
                    </n-radio-group>
                    <n-text depth="3" data-testid="export-vault-hint">
                        {{ vaultUnlocked ? text.vault.hints[vaultMode] : text.vault.locked }}
                    </n-text>
                </n-flex>
                <n-flex align="center">
                    <n-button
                        type="primary"
                        :loading="busy === 'export'"
                        :disabled="busy === 'import'"
                        data-testid="export-start"
                        @click="exportAll"
                    >
                        <template #icon>
                            <Icon name="lucide:download" />
                        </template>
                        {{ text.exportNow }}
                    </n-button>
                    <n-text v-if="busy === 'export'" depth="3" data-testid="export-progress">{{ progress }}</n-text>
                </n-flex>
                <n-alert v-if="exportSummary.length > 0" type="success" :bordered="false" data-testid="export-summary">
                    <n-flex vertical size="small">
                        <span v-for="line in exportSummary" :key="line">{{ line }}</span>
                    </n-flex>
                </n-alert>
            </n-flex>
        </n-card>

        <n-card :title="text.importTitle" size="small">
            <n-flex vertical :size="16">
                <n-text depth="3">{{ text.importIntro }}</n-text>
                <n-flex align="center">
                    <n-button :disabled="busy !== null" data-testid="import-zip" @click="pickZip">
                        <template #icon>
                            <Icon name="lucide:package-open" />
                        </template>
                        {{ text.importZip }}
                    </n-button>
                    <n-button :disabled="busy !== null" data-testid="import-files" @click="pickFiles">
                        <template #icon>
                            <Icon name="lucide:file-text" />
                        </template>
                        {{ text.importFiles }}
                    </n-button>
                    <n-button :disabled="busy !== null" data-testid="import-folder" @click="pickFolder">
                        <template #icon>
                            <Icon name="lucide:folder-open" />
                        </template>
                        {{ text.importFolder }}
                    </n-button>
                    <n-spin v-if="busy === 'import'" size="small" />
                    <n-text v-if="busy === 'import'" depth="3" data-testid="import-progress">{{ progress }}</n-text>
                </n-flex>
                <n-text depth="3">{{ text.importFolderHint }}</n-text>
            </n-flex>
        </n-card>

        <n-modal
            :show="result.show"
            preset="card"
            :title="text.reportTitle"
            style="max-width: 560px"
            data-testid="import-result"
            @update:show="closeResult"
        >
            <n-flex vertical>
                <n-text v-for="line in result.lines" :key="line" data-testid="import-result-line">{{ line }}</n-text>
                <n-list v-if="result.failed.length > 0" size="small" bordered>
                    <n-list-item v-for="item in result.failed" :key="item.title + item.reason">
                        <n-thing :title="item.title" :description="item.reason" />
                    </n-list-item>
                </n-list>
                <n-list v-if="result.skippedAttachments.length > 0" size="small" bordered>
                    <n-list-item v-for="name in result.skippedAttachments" :key="name">{{ name }}</n-list-item>
                </n-list>
            </n-flex>
            <template #footer>
                <n-flex justify="end">
                    <n-button type="primary" data-testid="import-result-close" @click="closeResult">
                        {{ text.close }}
                    </n-button>
                </n-flex>
            </template>
        </n-modal>
        <n-modal
            :show="secretDialog.show"
            preset="dialog"
            type="info"
            :title="text.vault.secretTitle"
            :positive-text="secretDialog.busy ? text.vault.deriving : text.vault.submit"
            :negative-text="text.vault.skip"
            :loading="secretDialog.busy"
            :mask-closable="false"
            :closable="false"
            :close-on-esc="false"
            :on-positive-click="onSecretConfirm"
            data-testid="import-vault-secret"
            @negative-click="skipSecret"
        >
            <n-flex vertical>
                <n-text>{{ text.vault.secretIntro }}</n-text>
                <n-form-item
                    :label="secretDialog.mode === 'password' ? text.vault.password : text.vault.recoveryKey"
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
                        :input-props="{ autocomplete: 'off', name: 'import-vault-password' }"
                        data-testid="import-vault-password"
                        @keydown.enter.prevent="submitSecret"
                    />
                    <n-input
                        v-else
                        v-model:value="secretDialog.value"
                        type="textarea"
                        :autosize="{ minRows: 3, maxRows: 4 }"
                        :disabled="secretDialog.busy"
                        :input-props="{ autocomplete: 'off', name: 'import-vault-recovery-key', spellcheck: false }"
                        data-testid="import-vault-recovery-key"
                    />
                </n-form-item>
                <n-flex>
                    <n-button
                        text
                        :disabled="secretDialog.busy"
                        data-testid="import-vault-switch"
                        @click="switchSecretMode"
                    >
                        {{ secretDialog.mode === 'password' ? text.vault.useRecovery : text.vault.usePassword }}
                    </n-button>
                </n-flex>
            </n-flex>
        </n-modal>
    </SettingsPane>
</template>
