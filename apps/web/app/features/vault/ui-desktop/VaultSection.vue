<!--
    设置 · 安全 · 私密笔记本：没创建时说明它是什么并给出创建入口；
    创建之后可以修改二级密码、重新生成恢复密钥（都要先解锁），以及删除（只能删除空的）和重建（整个清空）。
-->
<script setup lang="ts">
import FormActions from '../../settings/ui-desktop/FormActions.vue';
import SettingsPane from '../../settings/ui-desktop/SettingsPane.vue';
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
</script>

<template>
    <SettingsPane narrow test-id="settings-vault">
        <n-alert v-if="loadError" type="error" :bordered="false">
            <n-flex justify="space-between" align="center">
                {{ loadError }}
                <n-button text type="primary" @click="reload">{{ text.retry }}</n-button>
            </n-flex>
        </n-alert>

        <!-- 还没有创建：说明它是什么，给出创建入口 -->
        <template v-if="phase === 'absent'">
            <n-text v-for="paragraph in text.what" :key="paragraph" depth="3">{{ paragraph }}</n-text>
            <n-flex>
                <n-button type="primary" data-testid="vault-section-create" @click="openVault">
                    <template #icon>
                        <Icon name="lucide:lock-keyhole" />
                    </template>
                    {{ text.create }}
                </n-button>
            </n-flex>
        </template>

        <template v-else-if="phase === 'locked' || phase === 'unlocked'">
            <n-flex vertical size="small">
                <n-flex align="center" size="small">
                    <n-tag
                        :type="phase === 'unlocked' ? 'warning' : 'default'"
                        :bordered="false"
                        data-testid="vault-section-state"
                    >
                        <template #icon>
                            <Icon v-if="phase === 'unlocked'" name="lucide:lock-keyhole-open" />
                            <Icon v-else name="lucide:lock" />
                        </template>
                        {{ phase === 'unlocked' ? text.stateUnlocked : text.stateLocked }}
                    </n-tag>
                    <n-button size="small" data-testid="vault-section-open" @click="openVault">
                        {{ text.open }}
                    </n-button>
                    <n-button v-if="phase === 'unlocked'" size="small" data-testid="vault-section-lock" @click="lock">
                        {{ text.lock }}
                    </n-button>
                </n-flex>
                <n-text v-for="line in info" :key="line" depth="3">{{ line }}</n-text>
            </n-flex>

            <n-alert v-if="phase === 'locked'" type="info" :bordered="false" data-testid="vault-section-locked">
                <n-flex justify="space-between" align="center">
                    {{ text.needUnlock }}
                    <n-button text type="primary" @click="openVault">{{ text.unlock }}</n-button>
                </n-flex>
            </n-alert>

            <template v-else>
                <n-card size="small" :title="text.changePassword">
                    <n-flex vertical :size="16">
                        <n-text depth="3">{{ text.changeIntro }}</n-text>
                        <n-alert v-if="passwordError" type="error" :bordered="false">{{ passwordError }}</n-alert>
                        <n-form
                            label-placement="top"
                            :disabled="changing"
                            data-testid="vault-change-password"
                            @submit.prevent="changePassword"
                        >
                            <n-form-item
                                :label="passwordForm.method === 'password' ? text.current : recoveryText.recoveryKey"
                                :validation-status="passwordErrors.current ? 'error' : undefined"
                                :feedback="passwordErrors.current"
                            >
                                <n-input
                                    v-if="passwordForm.method === 'recovery'"
                                    v-model:value="passwordForm.current"
                                    type="textarea"
                                    :autosize="{ minRows: 3, maxRows: 4 }"
                                    :placeholder="recoveryText.recoveryPlaceholder"
                                    :input-props="{
                                        autocomplete: 'off',
                                        name: 'vault-change-recovery-key',
                                        spellcheck: false,
                                    }"
                                    data-testid="vault-change-recovery-key"
                                />
                                <n-input
                                    v-else
                                    v-model:value="passwordForm.current"
                                    type="password"
                                    show-password-on="click"
                                    :input-props="{ autocomplete: 'off', name: 'vault-current-password' }"
                                    data-testid="vault-current-password"
                                />
                            </n-form-item>
                            <n-flex style="margin: 8px 0 16px">
                                <n-button
                                    text
                                    type="primary"
                                    :disabled="changing"
                                    data-testid="vault-change-switch"
                                    @click="switchCurrent"
                                >
                                    {{ passwordForm.method === 'password' ? text.useRecovery : text.useCurrent }}
                                </n-button>
                            </n-flex>
                            <n-form-item
                                :label="text.newPassword"
                                :validation-status="passwordErrors.password ? 'error' : undefined"
                                :feedback="passwordErrors.password"
                            >
                                <n-input
                                    v-model:value="passwordForm.password"
                                    type="password"
                                    show-password-on="click"
                                    :input-props="{ autocomplete: 'new-password', name: 'vault-new-password' }"
                                    data-testid="vault-new-password"
                                />
                            </n-form-item>
                            <n-flex
                                v-if="passwordForm.password !== ''"
                                align="center"
                                :wrap="false"
                                style="margin: 8px 0"
                            >
                                <n-text depth="3" style="white-space: nowrap">
                                    {{ passwordText.strengthLabel }}：{{ strength.label }}
                                </n-text>
                                <n-progress
                                    type="line"
                                    :percentage="strength.percent"
                                    :status="strength.tone"
                                    :show-indicator="false"
                                />
                            </n-flex>
                            <n-form-item
                                :label="text.newPasswordConfirm"
                                :validation-status="passwordErrors.passwordConfirm ? 'error' : undefined"
                                :feedback="passwordErrors.passwordConfirm"
                            >
                                <n-input
                                    v-model:value="passwordForm.passwordConfirm"
                                    type="password"
                                    show-password-on="click"
                                    :input-props="{ autocomplete: 'new-password', name: 'vault-new-password-confirm' }"
                                    data-testid="vault-new-password-confirm"
                                />
                            </n-form-item>
                            <FormActions>
                                <n-button
                                    type="primary"
                                    attr-type="submit"
                                    :loading="changing"
                                    data-testid="vault-change-submit"
                                >
                                    {{ text.change }}
                                </n-button>
                            </FormActions>
                        </n-form>
                    </n-flex>
                </n-card>

                <n-card size="small" :title="text.regenerate" data-testid="vault-regenerate">
                    <n-flex vertical :size="16">
                        <n-alert v-if="regenerate.error" type="error" :bordered="false">
                            {{ regenerate.error }}
                        </n-alert>
                        <template v-if="regenerate.step === 'idle'">
                            <n-text depth="3">{{ text.regenerateIntro }}</n-text>
                            <n-flex>
                                <n-button data-testid="vault-regenerate-start" @click="startRegenerate">
                                    <template #icon>
                                        <Icon name="lucide:key-round" />
                                    </template>
                                    {{ text.regenerateStart }}
                                </n-button>
                            </n-flex>
                        </template>
                        <template v-else-if="regenerate.step === 'verify'">
                            <n-text depth="3">{{ text.regenerateVerify }}</n-text>
                            <n-form
                                label-placement="top"
                                :disabled="regenerate.busy"
                                @submit.prevent="verifyRegenerate"
                            >
                                <n-form-item :label="text.current">
                                    <n-input
                                        v-model:value="regenerate.current"
                                        type="password"
                                        show-password-on="click"
                                        :input-props="{ autocomplete: 'off', name: 'vault-regenerate-password' }"
                                        data-testid="vault-regenerate-password"
                                    />
                                </n-form-item>
                                <FormActions justify="end">
                                    <n-button :disabled="regenerate.busy" @click="cancelRegenerate">
                                        {{ text.cancel }}
                                    </n-button>
                                    <n-button
                                        type="primary"
                                        attr-type="submit"
                                        :loading="regenerate.busy"
                                        data-testid="vault-regenerate-verify"
                                    >
                                        {{ text.regenerateNext }}
                                    </n-button>
                                </FormActions>
                            </n-form>
                        </template>
                        <template v-else-if="regenerate.step === 'show'">
                            <n-alert type="warning" :bordered="false">{{ text.regenerateShow }}</n-alert>
                            <RecoveryKeyPanel :recovery-key="recoveryKey" />
                            <n-checkbox v-model:checked="saved" data-testid="recovery-saved">
                                {{ text.saved }}
                            </n-checkbox>
                            <n-flex justify="end">
                                <n-button @click="cancelRegenerate">{{ text.cancel }}</n-button>
                                <n-button
                                    type="primary"
                                    :disabled="!saved"
                                    data-testid="vault-regenerate-to-confirm"
                                    @click="toConfirm"
                                >
                                    {{ text.regenerateNext }}
                                </n-button>
                            </n-flex>
                        </template>
                        <n-form v-else :disabled="regenerate.busy" @submit.prevent="finishRegenerate">
                            <n-flex vertical>
                                <n-text depth="3">{{ text.confirmIntro }}</n-text>
                                <RecoveryKeyConfirm
                                    v-model:inputs="inputs"
                                    :picks="picks"
                                    :wrong="wrong"
                                    :disabled="regenerate.busy"
                                    @submit="finishRegenerate"
                                />
                                <n-flex justify="end">
                                    <n-button :disabled="regenerate.busy" @click="backToShow">
                                        {{ text.back }}
                                    </n-button>
                                    <n-button
                                        type="primary"
                                        attr-type="submit"
                                        :loading="regenerate.busy"
                                        data-testid="vault-regenerate-finish"
                                    >
                                        {{ text.regenerateFinish }}
                                    </n-button>
                                </n-flex>
                            </n-flex>
                        </n-form>
                    </n-flex>
                </n-card>
            </template>

            <!-- 删除（只能删除空的）与重建（整个清空）是两条路，都不要求解锁 -->
            <n-card size="small" :title="text.danger" data-testid="vault-danger">
                <n-flex vertical :size="16">
                    <n-flex vertical size="small">
                        <n-text strong>{{ text.removeTitle }}</n-text>
                        <n-text depth="3">{{ text.removeIntro }}</n-text>
                        <n-flex>
                            <n-button :loading="removing" data-testid="vault-remove" @click="removeVault">
                                {{ text.remove }}
                            </n-button>
                        </n-flex>
                    </n-flex>
                    <n-flex vertical size="small">
                        <n-text strong>{{ text.resetTitle }}</n-text>
                        <n-text depth="3">{{ text.resetIntro }}</n-text>
                        <n-flex>
                            <n-button type="error" ghost data-testid="vault-reset" @click="openReset">
                                {{ text.reset }}
                            </n-button>
                        </n-flex>
                    </n-flex>
                </n-flex>
            </n-card>
        </template>
        <n-spin v-else-if="!loadError" style="padding: 48px 0" />

        <n-modal
            :show="resetDialog.show"
            preset="dialog"
            type="error"
            :title="text.resetTitle"
            :closable="!resetDialog.running"
            :mask-closable="false"
            data-testid="vault-reset-dialog"
            @update:show="closeReset"
        >
            <n-form @submit.prevent="runReset">
                <n-flex vertical>
                    <n-alert type="error" :bordered="false" :show-icon="false">
                        <n-flex vertical size="small">
                            <span v-for="line in text.resetWarning" :key="line">{{ line }}</span>
                        </n-flex>
                    </n-alert>
                    <n-form-item :label="text.resetPhraseLabel(text.resetPhrase)" :show-feedback="false">
                        <n-input
                            v-model:value="resetDialog.phrase"
                            :disabled="resetDialog.running"
                            :input-props="{ autocomplete: 'off', spellcheck: false }"
                            data-testid="vault-reset-phrase"
                        />
                    </n-form-item>
                    <n-text v-if="resetDialog.running && resetDialog.left" depth="3" data-testid="vault-reset-left">
                        {{ text.resetLeft(resetDialog.left.notes, resetDialog.left.folders) }}
                    </n-text>
                    <n-alert v-if="resetDialog.error" type="error" :bordered="false" data-testid="vault-reset-error">
                        {{ resetDialog.error }}
                    </n-alert>
                    <n-flex justify="end">
                        <n-button :disabled="resetDialog.running" @click="closeReset">{{ text.cancel }}</n-button>
                        <n-button
                            type="error"
                            attr-type="submit"
                            :disabled="!resetReady"
                            :loading="resetDialog.running"
                            data-testid="vault-reset-run"
                        >
                            {{ resetDialog.running ? text.resetRunning : text.resetRun }}
                        </n-button>
                    </n-flex>
                </n-flex>
            </n-form>
        </n-modal>
    </SettingsPane>
</template>
