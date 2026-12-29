<!--
    移动端创建私密笔记本的向导：设置二级密码 → 保存恢复密钥 → 确认抄对了。
    最后一步通过之后才向服务端提交；提交要求再次验证身份时，在这里弹出主密码的输入框。
    逻辑和桌面是同一份（core/useVaultCreate.ts）。
-->
<script setup lang="ts">
import PaneAlert from '../../shell/ui-mobile/PaneAlert.vue';
import PaneNote from '../../settings/ui-mobile/PaneNote.vue';
import ReauthDialog from '../../settings/ui-mobile/ReauthDialog.vue';
import { toneColor } from '../../shell/ui-mobile/tone';
import { useVaultCreate } from '../core/useVaultCreate';
import RecoveryKeyConfirm from './RecoveryKeyConfirm.vue';
import RecoveryKeyPanel from './RecoveryKeyPanel.vue';

const {
    text,
    passwordText,
    step,
    stepIndex,
    form,
    fieldErrors,
    errorMessage,
    busy,
    strength,
    submitPassword,
    recoveryKey,
    saved,
    toConfirm,
    backToRecovery,
    confirmation,
    finish,
    cancel,
    reauthDialog,
    submitReauth,
    cancelReauth,
} = useVaultCreate();

const { picks, inputs, wrong } = confirmation;
</script>

<template>
    <van-space direction="vertical" fill :size="0" style="padding-bottom: 16px" data-testid="vault-create">
        <van-steps :active="stepIndex">
            <van-step>{{ text.steps.password }}</van-step>
            <van-step>{{ text.steps.recovery }}</van-step>
            <van-step>{{ text.steps.confirm }}</van-step>
        </van-steps>
        <PaneAlert v-if="errorMessage" tone="error" data-testid="vault-create-error">{{ errorMessage }}</PaneAlert>

        <van-form v-if="step === 'password'" :disabled="busy" @submit="submitPassword">
            <PaneNote :lines="text.intro" />
            <van-cell-group inset>
                <van-field
                    v-model="form.password"
                    type="password"
                    :label="text.password"
                    :placeholder="text.passwordPlaceholder"
                    name="vault-new-password"
                    autocomplete="new-password"
                    :error-message="fieldErrors.password"
                    data-testid="vault-new-password"
                />
                <van-cell
                    v-if="form.password !== ''"
                    :title="`${passwordText.strengthLabel}：${strength.label}`"
                    title-style="flex: none; margin-right: 12px; color: var(--van-text-color-2)"
                    center
                    data-testid="vault-strength"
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
                    v-model="form.passwordConfirm"
                    type="password"
                    :label="text.passwordConfirm"
                    name="vault-new-password-confirm"
                    autocomplete="new-password"
                    :error-message="fieldErrors.passwordConfirm"
                    data-testid="vault-new-password-confirm"
                />
            </van-cell-group>
            <van-row justify="center" style="margin-top: 16px">
                <van-col span="22">
                    <van-button
                        round
                        block
                        type="primary"
                        native-type="submit"
                        :loading="busy"
                        :loading-text="text.deriving"
                        data-testid="vault-create-next"
                    >
                        {{ text.next }}
                    </van-button>
                </van-col>
            </van-row>
        </van-form>

        <template v-else-if="step === 'recovery'">
            <PaneAlert tone="warning">{{ text.recoveryIntro }}</PaneAlert>
            <RecoveryKeyPanel :recovery-key="recoveryKey" />
            <van-cell-group inset style="margin-top: 12px">
                <van-cell center>
                    <template #title>
                        <van-checkbox v-model="saved" shape="square" data-testid="recovery-saved">
                            {{ text.saved }}
                        </van-checkbox>
                    </template>
                </van-cell>
            </van-cell-group>
            <van-row justify="center" :gutter="12" style="margin-top: 16px">
                <van-col span="11">
                    <van-button round block data-testid="vault-create-cancel" @click="cancel">
                        {{ text.cancel }}
                    </van-button>
                </van-col>
                <van-col span="11">
                    <van-button
                        round
                        block
                        type="primary"
                        :disabled="!saved"
                        data-testid="vault-create-to-confirm"
                        @click="toConfirm"
                    >
                        {{ text.next }}
                    </van-button>
                </van-col>
            </van-row>
        </template>

        <van-form v-else :disabled="busy" @submit="finish">
            <PaneNote>{{ text.confirmIntro }}</PaneNote>
            <RecoveryKeyConfirm
                v-model:inputs="inputs"
                :picks="picks"
                :wrong="wrong"
                :disabled="busy"
                @submit="finish"
            />
            <van-row justify="center" :gutter="12" style="margin-top: 16px">
                <van-col span="11">
                    <van-button round block :disabled="busy" data-testid="vault-create-back" @click="backToRecovery">
                        {{ text.back }}
                    </van-button>
                </van-col>
                <van-col span="11">
                    <van-button
                        round
                        block
                        type="primary"
                        native-type="submit"
                        :loading="busy"
                        :loading-text="text.creating"
                        data-testid="vault-create-finish"
                    >
                        {{ text.finish }}
                    </van-button>
                </van-col>
            </van-row>
        </van-form>
    </van-space>
    <ReauthDialog
        :dialog="reauthDialog"
        @update:password="reauthDialog.password = $event"
        @submit="submitReauth"
        @cancel="cancelReauth"
    />
</template>
