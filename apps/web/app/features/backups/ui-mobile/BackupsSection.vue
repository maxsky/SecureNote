<!--
    移动端 设置 · 备份：定期备份的设置、备份列表、立即备份、浏览与恢复、下载、删除。需要实例启用了附件存储。
    浏览一份备份从底部弹出（几乎占满屏幕）：筛选、勾选，最下面是恢复的三种方式。逻辑和桌面是同一份（core/useBackupsSection.ts）。
-->
<script setup lang="ts">
import IconButton from '../../shell/ui-mobile/IconButton.vue';
import NumberCell from '../../settings/ui-mobile/NumberCell.vue';
import PaneAlert from '../../shell/ui-mobile/PaneAlert.vue';
import PaneNote from '../../settings/ui-mobile/PaneNote.vue';
import SettingsPane from '../../settings/ui-mobile/SettingsPane.vue';
import { SETTINGS_TEXT } from '../../settings/core/texts';
import { tagType } from '../../shell/ui-mobile/tone';
import VaultUnlockPanel from '../../vault/ui-mobile/VaultUnlockPanel.vue';
import { useBackupsSection } from '../core/useBackupsSection';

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

/** 恢复进行中或者还在读取备份时，三个按钮都不能点 */
const blocked = () => !!browser.restoring || !!browser.loading;

/** 点一行的任何地方都是勾选或取消 */
function toggle(id: string): void {
    browser.checked = browser.checked.includes(id)
        ? browser.checked.filter((checked) => checked !== id)
        : [...browser.checked, id];
}

function toggleVault(id: string, broken: boolean): void {
    if (broken) return;
    vaultChecked.value = vaultChecked.value.includes(id)
        ? vaultChecked.value.filter((checked) => checked !== id)
        : [...vaultChecked.value, id];
}

/** 备份时的密码的对话框：确定由视图模型解开之后关掉 */
function beforeSecretClose(action: string): boolean {
    if (action === 'confirm') {
        void submitSecret();
        return false;
    }
    if (secretDialog.busy) return false;
    cancelSecret();
    return true;
}
</script>

<template>
    <SettingsPane :loading="loading && !loaded" test-id="settings-backups">
        <PaneAlert v-if="!available" tone="info" :title="text.disabledTitle" data-testid="backups-disabled">
            {{ text.disabledMessage }}
        </PaneAlert>
        <template v-else-if="loaded">
            <van-form :disabled="saving" @submit="saveSettings">
                <van-cell-group inset :title="text.settings">
                    <van-cell :title="text.enabled" center>
                        <template #right-icon>
                            <van-switch v-model="form.enabled" data-testid="backup-enabled" />
                        </template>
                    </van-cell>
                    <NumberCell
                        v-model="form.intervalDays"
                        :title="text.interval"
                        :label="text.range(intervalRange.min, intervalRange.max)"
                        :min="intervalRange.min"
                        :max="intervalRange.max"
                        buttons
                        :disabled="saving"
                        test-id="backup-interval"
                    />
                    <NumberCell
                        v-model="form.keep"
                        :title="text.keep"
                        :label="text.keepHint"
                        :min="keepRange.min"
                        :max="keepRange.max"
                        buttons
                        :disabled="saving"
                        test-id="backup-keep"
                    />
                    <van-cell :title="text.retain" :label="text.retainHint" center>
                        <template #right-icon>
                            <van-switch
                                v-model="form.retain"
                                style="margin-left: 12px; flex: none"
                                data-testid="backup-retain"
                            />
                        </template>
                    </van-cell>
                </van-cell-group>
                <van-row justify="center" style="margin-top: 16px">
                    <van-col span="22">
                        <van-button
                            round
                            block
                            type="primary"
                            native-type="submit"
                            :loading="saving"
                            data-testid="backup-save"
                        >
                            {{ SETTINGS_TEXT.save }}
                        </van-button>
                    </van-col>
                </van-row>
            </van-form>

            <van-cell-group inset :title="text.list">
                <van-cell :label="`${nextLabel}。${totalLabel}。`" center>
                    <template #title>
                        <van-button
                            size="small"
                            type="primary"
                            :loading="starting || running"
                            data-testid="backup-start"
                            @click="startNow"
                        >
                            <template #icon><Icon name="lucide:archive" /></template>
                            {{ text.startNow }}
                        </van-button>
                    </template>
                </van-cell>
                <van-cell
                    v-if="backups.length === 0"
                    :title="text.empty"
                    title-style="color: var(--van-text-color-3)"
                />
                <template v-else>
                    <van-cell
                        v-for="backup in backups"
                        :key="backup.id"
                        :title="`${backup.time} · ${backup.trigger}`"
                        data-testid="backup-item"
                    >
                        <template #value>
                            <van-tag :type="tagType(backup.tone)" :data-status="backup.status">
                                {{ backup.statusLabel }}
                            </van-tag>
                        </template>
                        <template #label>
                            <template v-if="backup.size">
                                {{ text.size }} {{ backup.size }} · {{ text.notes }} {{ backup.notes }}
                            </template>
                            <van-space :size="8" wrap style="margin-top: 8px; display: flex">
                                <template v-if="backup.status === 'complete'">
                                    <van-button
                                        size="small"
                                        data-testid="backup-browse"
                                        @click="browse(backup.id, backup.startedAt)"
                                    >
                                        {{ text.browse }}
                                    </van-button>
                                    <van-button
                                        size="small"
                                        :loading="downloading === backup.id"
                                        data-testid="backup-download"
                                        @click="download(backup.id, backup.startedAt)"
                                    >
                                        {{ text.download }}
                                    </van-button>
                                </template>
                                <van-button
                                    size="small"
                                    type="danger"
                                    plain
                                    data-testid="backup-remove"
                                    @click="remove(backup.id, backup.startedAt)"
                                >
                                    {{ text.remove }}
                                </van-button>
                            </van-space>
                        </template>
                    </van-cell>
                    <van-cell
                        v-if="backups.length > 1"
                        :title="text.removeAll"
                        title-style="color: var(--van-danger-color)"
                        clickable
                        @click="removeAll"
                    />
                </template>
            </van-cell-group>
            <PaneNote>{{ text.limits }}</PaneNote>
        </template>

        <!-- 浏览一份备份：Vant 没有带勾选的表格，这里是可以勾选的列表 -->
        <van-popup
            v-model:show="browser.show"
            position="bottom"
            round
            :close-on-click-overlay="false"
            safe-area-inset-bottom
            style="height: 92%; display: flex; flex-direction: column"
            data-testid="backup-browser"
        >
            <van-nav-bar :title="browserTitle" :border="false">
                <template #right>
                    <IconButton
                        icon="lucide:x"
                        :size="20"
                        :label="text.browser.close"
                        style="color: var(--van-nav-bar-icon-color)"
                        data-testid="backup-browser-close"
                        @click="browser.show = false"
                    />
                </template>
            </van-nav-bar>
            <PaneNote v-if="browser.loading">
                {{ text.browser.loading(browser.loading.done, browser.loading.total) }}
            </PaneNote>
            <template v-else>
                <van-search
                    v-model="browser.filter"
                    :placeholder="text.browser.search"
                    name="backup-filter"
                    autocomplete="off"
                    shape="round"
                />
                <!-- 列表在中间自己滚动，下面的按钮一直看得见 -->
                <van-checkbox-group
                    v-model="browser.checked"
                    style="flex: 1; min-height: 0; overflow-y: auto"
                    data-testid="backup-notes"
                >
                    <van-cell
                        v-for="row in rows"
                        :key="row.id"
                        :title="row.title"
                        :label="`${row.folder} · ${row.updatedLabel}`"
                        clickable
                        data-testid="backup-note"
                        @click="toggle(row.id)"
                    >
                        <template #icon>
                            <van-checkbox :name="row.id" shape="square" style="margin-right: 12px" @click.stop />
                        </template>
                    </van-cell>
                    <!-- 私密笔记本单独一组：锁着时只有篇数和「解锁」，解开之后和上面一样能选 -->
                    <template v-if="vaultState !== 'none'">
                        <van-cell
                            :title="vaultText.title"
                            :value="vaultText.count(vaultCount)"
                            data-testid="backup-vault-group"
                        >
                            <template #icon>
                                <Icon name="lucide:lock" size="16" style="margin-right: 8px; align-self: center" />
                            </template>
                        </van-cell>
                        <van-checkbox-group v-if="vaultState === 'open'" v-model="vaultChecked">
                            <van-cell
                                v-for="row in vaultRows"
                                :key="row.id"
                                :title="row.title"
                                :label="`${row.folder} · ${row.updatedLabel}`"
                                :clickable="!row.broken"
                                data-testid="backup-vault-note"
                                @click="toggleVault(row.id, row.broken)"
                            >
                                <template #icon>
                                    <van-checkbox
                                        :name="row.id"
                                        shape="square"
                                        :disabled="row.broken"
                                        style="margin-right: 12px"
                                        @click.stop
                                    />
                                </template>
                            </van-cell>
                        </van-checkbox-group>
                        <van-cell
                            v-if="vaultState === 'open' && vaultRebuilt"
                            :title="vaultText.rebuiltNote"
                            title-style="color: var(--van-text-color-2); font-size: var(--van-cell-label-font-size)"
                            data-testid="backup-vault-rebuilt"
                        />
                        <van-cell v-if="vaultState !== 'open'" data-testid="backup-vault-state">
                            <template #title>
                                <span v-if="vaultState === 'absent'">{{ vaultText.absent(vaultCount) }}</span>
                                <span v-else-if="vaultState === 'locked'">{{ vaultText.locked(vaultCount) }}</span>
                                <span v-else-if="vaultState === 'opening'">{{ vaultText.opening }}</span>
                                <span v-else-if="vaultState === 'needs_secret'">
                                    {{ vaultText.needsSecret(vaultCount) }}
                                </span>
                                <span v-else>{{ vaultText.unavailable(vaultCount) }}</span>
                            </template>
                            <template #label>
                                <van-button
                                    v-if="vaultState === 'locked'"
                                    size="small"
                                    type="primary"
                                    round
                                    style="margin-top: 8px"
                                    data-testid="backup-vault-unlock"
                                    @click="unlockDialog = true"
                                >
                                    {{ vaultText.unlock }}
                                </van-button>
                                <van-button
                                    v-else-if="vaultState === 'needs_secret'"
                                    size="small"
                                    type="primary"
                                    round
                                    style="margin-top: 8px"
                                    data-testid="backup-vault-secret"
                                    @click="askSecret"
                                >
                                    {{ vaultText.enterSecret }}
                                </van-button>
                            </template>
                        </van-cell>
                    </template>
                    <!-- 验证码器（格式 3 起）：网页碰不到它，只能让服务端从备份里原样写回，之后在 App 里解锁。
                         和私密笔记本一样单独一组，放在能滚动的列表里，不挤占下面的按钮 -->
                    <template v-if="otpItems > 0">
                        <van-cell :title="text.browser.otp.title" data-testid="backup-otp-group">
                            <template #icon>
                                <Icon
                                    name="lucide:shield-check"
                                    size="16"
                                    style="margin-right: 8px; align-self: center"
                                />
                            </template>
                        </van-cell>
                        <van-cell data-testid="backup-otp">
                            <template #title>
                                <span>{{ text.browser.otp.note(otpItems) }}</span>
                            </template>
                            <template #label>
                                <van-button
                                    size="small"
                                    type="primary"
                                    round
                                    style="margin-top: 8px"
                                    :loading="browser.otpRestoring !== null"
                                    :disabled="!!browser.restoring"
                                    data-testid="backup-otp-restore"
                                    @click="restoreOtp"
                                >
                                    {{ text.browser.otp.restore }}
                                </van-button>
                            </template>
                        </van-cell>
                    </template>
                </van-checkbox-group>
                <van-cell-group v-if="browser.report" inset :title="text.report.title" data-testid="restore-report">
                    <van-cell v-if="browser.report.restored" :title="text.report.restored(browser.report.restored)" />
                    <van-cell v-if="browser.report.copies" :title="text.report.copies(browser.report.copies)" />
                    <van-cell v-if="browser.report.folders" :title="text.report.folders(browser.report.folders)" />
                    <van-cell
                        v-if="
                            browser.report.vault.restored || browser.report.vault.copies || browser.report.vault.folders
                        "
                        :title="
                            text.report.vault(
                                browser.report.vault.restored,
                                browser.report.vault.copies,
                                browser.report.vault.folders,
                            )
                        "
                        data-testid="restore-report-vault"
                    />
                    <van-cell
                        v-if="browser.report.skippedTrashed"
                        :title="text.report.skippedTrashed(browser.report.skippedTrashed)"
                    />
                    <van-cell
                        v-if="browser.report.skippedVault"
                        :title="text.report.skippedVault(browser.report.skippedVault)"
                    />
                    <van-cell
                        v-if="browser.report.missingAttachments.length"
                        :title="text.report.missing(browser.report.missingAttachments.length)"
                        data-testid="restore-missing-hint"
                    >
                        <template #label>
                            {{ browser.report.missingAttachments.join('、') }}<br />{{ text.report.missingHint }}
                        </template>
                    </van-cell>
                    <template v-if="browser.report.failed.length">
                        <van-cell
                            :title="text.report.failed(browser.report.failed.length)"
                            title-style="color: var(--van-danger-color)"
                        />
                        <van-cell
                            v-for="item in browser.report.failed"
                            :key="item.title + item.reason"
                            :title="item.title || text.browser.untitled"
                            :label="item.reason"
                        />
                    </template>
                </van-cell-group>
            </template>
            <PaneNote>
                {{
                    browser.restoring
                        ? text.browser.progress(browser.restoring.done, browser.restoring.total)
                        : text.browser.selected(checkedCount)
                }}
            </PaneNote>
            <!-- 「覆盖现有的同一篇」字多，三个按钮放不进一行：两个一行，整体恢复单独一行 -->
            <van-row :gutter="8" style="padding: 0 16px 8px">
                <van-col span="12">
                    <van-button
                        block
                        round
                        :disabled="checkedCount === 0 || blocked()"
                        data-testid="restore-copy"
                        @click="restore('copy', false)"
                    >
                        {{ text.browser.asCopy }}
                    </van-button>
                </van-col>
                <van-col span="12">
                    <van-button
                        block
                        round
                        :disabled="checkedCount === 0 || blocked()"
                        data-testid="restore-overwrite"
                        @click="restore('overwrite', false)"
                    >
                        {{ text.browser.overwrite }}
                    </van-button>
                </van-col>
            </van-row>
            <van-row style="padding: 0 16px 12px">
                <van-col span="24">
                    <van-button
                        block
                        round
                        type="warning"
                        :disabled="blocked()"
                        :loading="!!browser.restoring"
                        data-testid="restore-all"
                        @click="restore('overwrite', true)"
                    >
                        {{ text.browser.whole }}
                    </van-button>
                </van-col>
            </van-row>
        </van-popup>

        <!-- 在这里解锁私密笔记本：解锁之后自己收起，浏览窗口里私密的那一组随之解开 -->
        <van-popup
            v-model:show="unlockDialog"
            position="bottom"
            round
            destroy-on-close
            safe-area-inset-bottom
            style="padding: 16px 0"
            data-testid="backup-vault-unlock-dialog"
        >
            <VaultUnlockPanel />
        </van-popup>

        <!-- 备份之后重建过私密笔记本：输入备份时的二级密码（或者恢复密钥） -->
        <van-dialog
            :show="secretDialog.show"
            :title="vaultText.secretTitle"
            show-cancel-button
            :confirm-button-text="secretDialog.busy ? vaultText.deriving : vaultText.submit"
            :cancel-button-text="vaultText.cancel"
            :confirm-button-disabled="secretDialog.busy"
            :before-close="beforeSecretClose"
            data-testid="backup-vault-secret-dialog"
        >
            <div class="van-dialog__message van-dialog__message--has-title">{{ vaultText.secretIntro }}</div>
            <van-cell-group inset style="margin: 0 0 8px">
                <van-field
                    v-if="secretDialog.mode === 'password'"
                    v-model="secretDialog.value"
                    type="password"
                    :label="vaultText.password"
                    label-align="top"
                    :disabled="secretDialog.busy"
                    :error-message="secretDialog.error ?? undefined"
                    name="backup-vault-password"
                    autocomplete="off"
                    autofocus
                    data-testid="backup-vault-password"
                    @keydown.enter.prevent="submitSecret"
                />
                <van-field
                    v-else
                    v-model="secretDialog.value"
                    type="textarea"
                    rows="3"
                    autosize
                    :label="vaultText.recoveryKey"
                    label-align="top"
                    :disabled="secretDialog.busy"
                    :error-message="secretDialog.error ?? undefined"
                    name="backup-vault-recovery-key"
                    autocomplete="off"
                    :spellcheck="false"
                    data-testid="backup-vault-recovery-key"
                />
            </van-cell-group>
            <van-row justify="center" style="padding-bottom: 12px">
                <van-button
                    size="small"
                    :disabled="secretDialog.busy"
                    data-testid="backup-vault-switch"
                    @click="switchSecretMode"
                >
                    {{ secretDialog.mode === 'password' ? vaultText.useRecovery : vaultText.usePassword }}
                </van-button>
            </van-row>
        </van-dialog>
    </SettingsPane>
</template>
