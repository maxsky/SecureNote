<!--
    移动端 设置 · 安全 · 私密笔记本：没创建时说明它是什么并给出创建入口；
    创建之后可以修改二级密码、重新生成恢复密钥（都要先解锁），以及删除（只能删除空的）和重建（整个清空）。
    逻辑和桌面是同一份（core/useVaultSection.ts）。
-->
<script setup lang="ts">
import HintCell from '../../settings/ui-mobile/HintCell.vue';
import PaneAlert from '../../shell/ui-mobile/PaneAlert.vue';
import PaneNote from '../../settings/ui-mobile/PaneNote.vue';
import SettingsPane from '../../settings/ui-mobile/SettingsPane.vue';
import { toneColor } from '../../shell/ui-mobile/tone';
import { useVaultSection } from '../core/useVaultSection';
import RecoveryKeyConfirm from './RecoveryKeyConfirm.vue';
import RecoveryKeyPanel from './RecoveryKeyPanel.vue';

const {
    text,
    passwordText,
    phase,
    loadError,
    reload,
    info,
    openVault,
    lock,
    passwordForm,
    passwordErrors,
    passwordError,
    changing,
    strength,
    changePassword,
    switchCurrent,
    recoveryText,
    regenerate,
    recoveryKey,
    saved,
    confirmation,
    startRegenerate,
    verifyRegenerate,
    toConfirm,
    backToShow,
    finishRegenerate,
    cancelRegenerate,
    removing,
    removeVault,
    resetDialog,
    resetReady,
    openReset,
    closeReset,
    runReset,
} = useVaultSection();

const { picks, inputs, wrong } = confirmation;

/** 重建的对话框：确定由视图模型做完之后关掉，这里一律先不关 */
function beforeResetClose(action: string): boolean {
    if (action === 'confirm') {
        void runReset();
        return false;
    }
    if (resetDialog.running) return false;
    closeReset();
    return true;
}
</script>

<template>
    <SettingsPane
        :loading="phase !== 'absent' && phase !== 'locked' && phase !== 'unlocked' && !loadError"
        test-id="settings-vault"
    >
        <PaneAlert v-if="loadError" tone="error">
            {{ loadError }}
            <van-button size="mini" type="primary" plain style="margin-left: 8px" @click="reload">
                {{ text.retry }}
            </van-button>
        </PaneAlert>

        <!-- 还没有创建：说明它是什么，给出创建入口 -->
        <template v-if="phase === 'absent'">
            <PaneNote :lines="text.what" />
            <van-row justify="center" style="margin-top: 8px">
                <van-col span="22">
                    <van-button round block type="primary" data-testid="vault-section-create" @click="openVault">
                        <template #icon><Icon name="lucide:lock-keyhole" /></template>
                        {{ text.create }}
                    </van-button>
                </van-col>
            </van-row>
        </template>

        <template v-else-if="phase === 'locked' || phase === 'unlocked'">
            <van-cell-group inset style="margin-top: 12px">
                <van-cell center>
                    <template #title>
                        <van-tag
                            :type="phase === 'unlocked' ? 'warning' : 'default'"
                            size="medium"
                            data-testid="vault-section-state"
                        >
                            <Icon
                                :name="phase === 'unlocked' ? 'lucide:lock-keyhole-open' : 'lucide:lock'"
                                style="margin-right: 4px"
                            />
                            {{ phase === 'unlocked' ? text.stateUnlocked : text.stateLocked }}
                        </van-tag>
                    </template>
                    <template #right-icon>
                        <van-space :size="8">
                            <van-button size="small" data-testid="vault-section-open" @click="openVault">
                                {{ text.open }}
                            </van-button>
                            <van-button
                                v-if="phase === 'unlocked'"
                                size="small"
                                data-testid="vault-section-lock"
                                @click="lock"
                            >
                                {{ text.lock }}
                            </van-button>
                        </van-space>
                    </template>
                </van-cell>
            </van-cell-group>
            <PaneNote :lines="info" />

            <PaneAlert v-if="phase === 'locked'" tone="info" data-testid="vault-section-locked">
                {{ text.needUnlock }}
                <van-button size="mini" type="primary" plain style="margin-left: 8px" @click="openVault">
                    {{ text.unlock }}
                </van-button>
            </PaneAlert>

            <template v-else>
                <!-- 修改二级密码 -->
                <van-form :disabled="changing" data-testid="vault-change-password" @submit="changePassword">
                    <van-cell-group inset :title="text.changePassword">
                        <van-field
                            v-if="passwordForm.method === 'recovery'"
                            v-model="passwordForm.current"
                            type="textarea"
                            autosize
                            :rows="2"
                            :label="recoveryText.recoveryKey"
                            label-width="7em"
                            :placeholder="recoveryText.recoveryPlaceholder"
                            name="vault-change-recovery-key"
                            autocomplete="off"
                            :error-message="passwordErrors.current"
                            data-testid="vault-change-recovery-key"
                        />
                        <van-field
                            v-else
                            v-model="passwordForm.current"
                            type="password"
                            :label="text.current"
                            label-width="7em"
                            name="vault-current-password"
                            autocomplete="off"
                            :error-message="passwordErrors.current"
                            data-testid="vault-current-password"
                        />
                        <van-cell
                            clickable
                            :title="passwordForm.method === 'password' ? text.useRecovery : text.useCurrent"
                            title-style="color: var(--van-primary-color)"
                            data-testid="vault-change-switch"
                            @click="switchCurrent"
                        />
                        <van-field
                            v-model="passwordForm.password"
                            type="password"
                            :label="text.newPassword"
                            label-width="7em"
                            name="vault-new-password"
                            autocomplete="new-password"
                            :error-message="passwordErrors.password"
                            data-testid="vault-new-password"
                        />
                        <van-cell
                            v-if="passwordForm.password !== ''"
                            :title="`${passwordText.strengthLabel}：${strength.label}`"
                            title-style="flex: none; margin-right: 12px; color: var(--van-text-color-2)"
                            center
                        >
                            <van-progress
                                track-color="var(--van-border-color)"
                                :percentage="strength.percent"
                                :color="toneColor(strength.tone)"
                                :show-pivot="false"
                                stroke-width="6"
                            />
                        </van-cell>
                        <van-field
                            v-model="passwordForm.passwordConfirm"
                            type="password"
                            :label="text.newPasswordConfirm"
                            label-width="7em"
                            name="vault-new-password-confirm"
                            autocomplete="new-password"
                            :error-message="passwordErrors.passwordConfirm"
                            data-testid="vault-new-password-confirm"
                        />
                    </van-cell-group>
                    <PaneNote>{{ text.changeIntro }}</PaneNote>
                    <PaneAlert v-if="passwordError" tone="error">{{ passwordError }}</PaneAlert>
                    <van-row justify="center" style="margin-top: 12px">
                        <van-col span="22">
                            <van-button
                                round
                                block
                                type="primary"
                                native-type="submit"
                                :loading="changing"
                                data-testid="vault-change-submit"
                            >
                                {{ text.change }}
                            </van-button>
                        </van-col>
                    </van-row>
                </van-form>

                <!-- 重新生成恢复密钥：验证二级密码 → 显示新的 → 抄写确认 -->
                <van-cell-group inset :title="text.regenerate" data-testid="vault-regenerate">
                    <template v-if="regenerate.step === 'idle'">
                        <HintCell :text="text.regenerateIntro" />
                        <van-cell>
                            <template #title>
                                <van-button size="small" data-testid="vault-regenerate-start" @click="startRegenerate">
                                    <template #icon><Icon name="lucide:key-round" /></template>
                                    {{ text.regenerateStart }}
                                </van-button>
                            </template>
                        </van-cell>
                    </template>
                    <van-form
                        v-else-if="regenerate.step === 'verify'"
                        :disabled="regenerate.busy"
                        @submit="verifyRegenerate"
                    >
                        <HintCell :text="text.regenerateVerify" />
                        <van-field
                            v-model="regenerate.current"
                            type="password"
                            :label="text.current"
                            label-width="7em"
                            name="vault-regenerate-password"
                            autocomplete="off"
                            data-testid="vault-regenerate-password"
                        />
                        <van-cell>
                            <template #title>
                                <van-space :size="8">
                                    <van-button
                                        size="small"
                                        type="primary"
                                        native-type="submit"
                                        :loading="regenerate.busy"
                                        data-testid="vault-regenerate-verify"
                                    >
                                        {{ text.regenerateNext }}
                                    </van-button>
                                    <van-button size="small" :disabled="regenerate.busy" @click="cancelRegenerate">
                                        {{ text.cancel }}
                                    </van-button>
                                </van-space>
                            </template>
                        </van-cell>
                    </van-form>
                    <template v-else-if="regenerate.step === 'show'">
                        <HintCell>
                            <span style="color: var(--van-warning-color)">{{ text.regenerateShow }}</span>
                        </HintCell>
                    </template>
                    <HintCell v-else :text="text.confirmIntro" />
                </van-cell-group>
                <template v-if="regenerate.step === 'show'">
                    <RecoveryKeyPanel :recovery-key="recoveryKey" />
                    <van-cell-group inset style="margin-top: 12px">
                        <van-cell center>
                            <template #title>
                                <van-checkbox v-model="saved" shape="square" data-testid="recovery-saved">
                                    {{ text.saved }}
                                </van-checkbox>
                            </template>
                        </van-cell>
                        <van-cell>
                            <template #title>
                                <van-space :size="8">
                                    <van-button
                                        size="small"
                                        type="primary"
                                        :disabled="!saved"
                                        data-testid="vault-regenerate-to-confirm"
                                        @click="toConfirm"
                                    >
                                        {{ text.regenerateNext }}
                                    </van-button>
                                    <van-button size="small" @click="cancelRegenerate">{{ text.cancel }}</van-button>
                                </van-space>
                            </template>
                        </van-cell>
                    </van-cell-group>
                </template>
                <template v-else-if="regenerate.step === 'confirm'">
                    <van-form :disabled="regenerate.busy" @submit="finishRegenerate">
                        <RecoveryKeyConfirm
                            v-model:inputs="inputs"
                            :picks="picks"
                            :wrong="wrong"
                            :disabled="regenerate.busy"
                            style="margin-top: 12px"
                            @submit="finishRegenerate"
                        />
                        <van-row justify="center" :gutter="12" style="margin-top: 12px">
                            <van-col span="11">
                                <van-button round block :disabled="regenerate.busy" @click="backToShow">
                                    {{ text.back }}
                                </van-button>
                            </van-col>
                            <van-col span="11">
                                <van-button
                                    round
                                    block
                                    type="primary"
                                    native-type="submit"
                                    :loading="regenerate.busy"
                                    data-testid="vault-regenerate-finish"
                                >
                                    {{ text.regenerateFinish }}
                                </van-button>
                            </van-col>
                        </van-row>
                    </van-form>
                </template>
                <PaneAlert v-if="regenerate.error" tone="error">{{ regenerate.error }}</PaneAlert>
            </template>

            <!-- 删除（只能删除空的）与重建（整个清空）是两条路，都不要求解锁 -->
            <van-cell-group inset :title="text.danger" data-testid="vault-danger">
                <van-cell :title="text.removeTitle" :label="text.removeIntro">
                    <template #right-icon>
                        <van-button
                            size="small"
                            :loading="removing"
                            style="margin-left: 12px; align-self: center"
                            data-testid="vault-remove"
                            @click="removeVault"
                        >
                            {{ text.remove }}
                        </van-button>
                    </template>
                </van-cell>
                <van-cell :title="text.resetTitle" :label="text.resetIntro">
                    <template #right-icon>
                        <van-button
                            size="small"
                            type="danger"
                            plain
                            style="margin-left: 12px; align-self: center"
                            data-testid="vault-reset"
                            @click="openReset"
                        >
                            {{ text.reset }}
                        </van-button>
                    </template>
                </van-cell>
            </van-cell-group>
        </template>

        <van-dialog
            :show="resetDialog.show"
            :title="text.resetTitle"
            show-cancel-button
            :confirm-button-text="resetDialog.running ? text.resetRunning : text.resetRun"
            confirm-button-color="var(--van-danger-color)"
            :cancel-button-text="text.cancel"
            :confirm-button-disabled="!resetReady || resetDialog.running"
            :before-close="beforeResetClose"
            data-testid="vault-reset-dialog"
        >
            <div class="van-dialog__message van-dialog__message--has-title" style="color: var(--van-danger-color)">
                <p v-for="line in text.resetWarning" :key="line" style="margin: 0 0 4px">{{ line }}</p>
            </div>
            <van-cell-group inset style="margin: 0 0 16px">
                <van-field
                    v-model="resetDialog.phrase"
                    :label="text.resetPhraseLabel(text.resetPhrase)"
                    label-align="top"
                    :disabled="resetDialog.running"
                    name="vault-reset-phrase"
                    autocomplete="off"
                    :spellcheck="false"
                    data-testid="vault-reset-phrase"
                />
            </van-cell-group>
            <PaneNote v-if="resetDialog.running && resetDialog.left" data-testid="vault-reset-left">
                {{ text.resetLeft(resetDialog.left.notes, resetDialog.left.folders) }}
            </PaneNote>
            <PaneAlert
                v-if="resetDialog.error"
                tone="error"
                style="margin: 0 16px 16px"
                data-testid="vault-reset-error"
            >
                {{ resetDialog.error }}
            </PaneAlert>
        </van-dialog>
    </SettingsPane>
</template>
