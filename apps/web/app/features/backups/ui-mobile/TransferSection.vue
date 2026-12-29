<!--
    移动端 设置 · 导出与导入：把全部笔记打成 ZIP 下载；导入导出包或者 Markdown 文件。
    私密笔记本已经创建时，导出多一组选项（不导出、加密导出、明文导出）；导入加密导出的包时要输入导出时的二级密码。
    没有「导入文件夹」：iOS 的浏览器不能选文件夹（docs/14-web-client.md 第 4.2 节）。
-->
<script setup lang="ts">
import HintCell from '../../settings/ui-mobile/HintCell.vue';
import PaneAlert from '../../shell/ui-mobile/PaneAlert.vue';
import PaneNote from '../../settings/ui-mobile/PaneNote.vue';
import SettingsPane from '../../settings/ui-mobile/SettingsPane.vue';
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

/** 二级密码的对话框：确定由视图模型解开之后关掉；取消是跳过私密的部分 */
function beforeSecretClose(action: string): boolean {
    if (action === 'confirm') {
        void submitSecret();
        return false;
    }
    if (secretDialog.busy) return false;
    skipSecret();
    return true;
}
</script>

<template>
    <SettingsPane test-id="settings-transfer">
        <van-cell-group inset :title="text.exportTitle">
            <HintCell :text="text.exportIntro" />
            <van-cell
                :title="text.includeAttachments"
                :label="attachmentsEnabled ? text.includeAttachmentsHint : text.attachmentsDisabled"
                center
            >
                <template #right-icon>
                    <van-switch
                        v-model="includeAttachments"
                        :disabled="!attachmentsEnabled || busy !== null"
                        style="margin-left: 12px; flex: none"
                        data-testid="export-attachments"
                    />
                </template>
            </van-cell>
        </van-cell-group>
        <van-cell-group v-if="vaultExists" inset :title="text.vault.title" data-testid="export-vault">
            <van-radio-group v-model="vaultMode" :disabled="!vaultUnlocked || busy !== null">
                <van-cell
                    v-for="mode in VAULT_MODES"
                    :key="mode"
                    :title="text.vault.modes[mode]"
                    clickable
                    :data-testid="`export-vault-${mode}`"
                    @click="vaultUnlocked && busy === null && (vaultMode = mode)"
                >
                    <template #right-icon><van-radio :name="mode" /></template>
                </van-cell>
            </van-radio-group>
        </van-cell-group>
        <PaneNote v-if="vaultExists" data-testid="export-vault-hint">
            {{ vaultUnlocked ? text.vault.hints[vaultMode] : text.vault.locked }}
        </PaneNote>
        <van-row justify="center" style="margin-top: 16px">
            <van-col span="22">
                <van-button
                    round
                    block
                    type="primary"
                    :loading="busy === 'export'"
                    :disabled="busy === 'import'"
                    data-testid="export-start"
                    @click="exportAll"
                >
                    <template #icon><Icon name="lucide:download" /></template>
                    {{ text.exportNow }}
                </van-button>
            </van-col>
        </van-row>
        <PaneNote v-if="busy === 'export'" data-testid="export-progress">{{ progress }}</PaneNote>
        <PaneAlert v-if="exportSummary.length > 0" tone="success" data-testid="export-summary">
            <template v-for="(line, index) in exportSummary" :key="line"><br v-if="index > 0" />{{ line }}</template>
        </PaneAlert>

        <van-cell-group inset :title="text.importTitle">
            <HintCell :text="text.importIntro" />
            <van-cell
                :title="text.importZip"
                is-link
                :clickable="busy === null"
                data-testid="import-zip"
                @click="busy === null && pickZip()"
            >
                <template #icon><Icon name="lucide:package-open" size="18" style="margin-right: 12px" /></template>
            </van-cell>
            <van-cell
                :title="text.importFiles"
                is-link
                :clickable="busy === null"
                data-testid="import-files"
                @click="busy === null && pickFiles()"
            >
                <template #icon><Icon name="lucide:file-text" size="18" style="margin-right: 12px" /></template>
            </van-cell>
        </van-cell-group>
        <PaneNote v-if="busy === 'import'" data-testid="import-progress">{{ progress }}</PaneNote>

        <!-- 导入的结果 -->
        <van-dialog
            :show="result.show"
            :title="text.reportTitle"
            :show-confirm-button="false"
            data-testid="import-result"
        >
            <van-cell-group :border="false" style="max-height: 50vh; overflow-y: auto; margin-bottom: 8px">
                <van-cell v-for="line in result.lines" :key="line" :border="false">
                    <template #title
                        ><span data-testid="import-result-line">{{ line }}</span></template
                    >
                </van-cell>
                <van-cell
                    v-for="item in result.failed"
                    :key="item.title + item.reason"
                    :title="item.title"
                    :label="item.reason"
                />
                <van-cell v-for="name in result.skippedAttachments" :key="name" :title="name" />
            </van-cell-group>
            <van-row justify="center" style="padding: 0 16px 16px">
                <van-col span="24">
                    <van-button round block type="primary" data-testid="import-result-close" @click="closeResult">
                        {{ text.close }}
                    </van-button>
                </van-col>
            </van-row>
        </van-dialog>

        <!-- 导入加密导出的包：输入导出时的二级密码（或者恢复密钥） -->
        <van-dialog
            :show="secretDialog.show"
            :title="text.vault.secretTitle"
            show-cancel-button
            :confirm-button-text="secretDialog.busy ? text.vault.deriving : text.vault.submit"
            :cancel-button-text="text.vault.skip"
            :confirm-button-disabled="secretDialog.busy"
            :before-close="beforeSecretClose"
            data-testid="import-vault-secret"
        >
            <div class="van-dialog__message van-dialog__message--has-title">{{ text.vault.secretIntro }}</div>
            <van-cell-group inset style="margin: 0 0 8px">
                <van-field
                    v-if="secretDialog.mode === 'password'"
                    v-model="secretDialog.value"
                    type="password"
                    :label="text.vault.password"
                    label-align="top"
                    :disabled="secretDialog.busy"
                    :error-message="secretDialog.error ?? undefined"
                    name="import-vault-password"
                    autocomplete="off"
                    autofocus
                    data-testid="import-vault-password"
                    @keydown.enter.prevent="submitSecret"
                />
                <van-field
                    v-else
                    v-model="secretDialog.value"
                    type="textarea"
                    rows="3"
                    autosize
                    :label="text.vault.recoveryKey"
                    label-align="top"
                    :disabled="secretDialog.busy"
                    :error-message="secretDialog.error ?? undefined"
                    name="import-vault-recovery-key"
                    autocomplete="off"
                    :spellcheck="false"
                    data-testid="import-vault-recovery-key"
                />
            </van-cell-group>
            <van-row justify="center" style="padding-bottom: 12px">
                <van-button
                    size="small"
                    :disabled="secretDialog.busy"
                    data-testid="import-vault-switch"
                    @click="switchSecretMode"
                >
                    {{ secretDialog.mode === 'password' ? text.vault.useRecovery : text.vault.usePassword }}
                </van-button>
            </van-row>
        </van-dialog>
    </SettingsPane>
</template>
