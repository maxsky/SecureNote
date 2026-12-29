<!--
    创建私密笔记本的向导：设置二级密码 → 保存恢复密钥 → 确认抄对了。
    最后一步通过之后才向服务端提交；提交要求再次验证身份时，在这里弹出主密码的输入框。
-->
<script setup lang="ts">
import ReauthDialog from '../../settings/ui-desktop/ReauthDialog.vue';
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
    <n-card :title="text.title" style="max-width: 560px" data-testid="vault-create">
        <template #header-extra>
            <Icon name="lucide:lock-keyhole" size="20" />
        </template>
        <n-flex vertical size="large">
            <n-steps :current="stepIndex" size="small">
                <n-step :title="text.steps.password" />
                <n-step :title="text.steps.recovery" />
                <n-step :title="text.steps.confirm" />
            </n-steps>
            <n-alert v-if="errorMessage" type="error" :bordered="false" data-testid="vault-create-error">
                {{ errorMessage }}
            </n-alert>

            <n-form v-if="step === 'password'" :disabled="busy" @submit.prevent="submitPassword">
                <n-flex vertical>
                    <n-text v-for="paragraph in text.intro" :key="paragraph" depth="3">{{ paragraph }}</n-text>
                    <n-form-item
                        :label="text.password"
                        :validation-status="fieldErrors.password ? 'error' : undefined"
                        :feedback="fieldErrors.password"
                    >
                        <n-input
                            v-model:value="form.password"
                            type="password"
                            show-password-on="click"
                            :placeholder="text.passwordPlaceholder"
                            :input-props="{ autocomplete: 'new-password', name: 'vault-new-password' }"
                            data-testid="vault-new-password"
                        />
                    </n-form-item>
                    <n-flex v-if="form.password !== ''" align="center" :wrap="false" data-testid="vault-strength">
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
                        :label="text.passwordConfirm"
                        :validation-status="fieldErrors.passwordConfirm ? 'error' : undefined"
                        :feedback="fieldErrors.passwordConfirm"
                    >
                        <n-input
                            v-model:value="form.passwordConfirm"
                            type="password"
                            show-password-on="click"
                            :input-props="{ autocomplete: 'new-password', name: 'vault-new-password-confirm' }"
                            data-testid="vault-new-password-confirm"
                        />
                    </n-form-item>
                    <n-button type="primary" block attr-type="submit" :loading="busy" data-testid="vault-create-next">
                        {{ busy ? text.deriving : text.next }}
                    </n-button>
                </n-flex>
            </n-form>

            <n-flex v-else-if="step === 'recovery'" vertical>
                <n-alert type="warning" :bordered="false">{{ text.recoveryIntro }}</n-alert>
                <RecoveryKeyPanel :recovery-key="recoveryKey" />
                <n-checkbox v-model:checked="saved" data-testid="recovery-saved">{{ text.saved }}</n-checkbox>
                <n-flex justify="end">
                    <n-button data-testid="vault-create-cancel" @click="cancel">{{ text.cancel }}</n-button>
                    <n-button
                        type="primary"
                        :disabled="!saved"
                        data-testid="vault-create-to-confirm"
                        @click="toConfirm"
                    >
                        {{ text.next }}
                    </n-button>
                </n-flex>
            </n-flex>

            <n-form v-else :disabled="busy" @submit.prevent="finish">
                <n-flex vertical>
                    <n-text depth="3">{{ text.confirmIntro }}</n-text>
                    <RecoveryKeyConfirm
                        v-model:inputs="inputs"
                        :picks="picks"
                        :wrong="wrong"
                        :disabled="busy"
                        @submit="finish"
                    />
                    <n-flex justify="end">
                        <n-button :disabled="busy" data-testid="vault-create-back" @click="backToRecovery">
                            {{ text.back }}
                        </n-button>
                        <n-button type="primary" attr-type="submit" :loading="busy" data-testid="vault-create-finish">
                            {{ busy ? text.creating : text.finish }}
                        </n-button>
                    </n-flex>
                </n-flex>
            </n-form>
        </n-flex>
    </n-card>
    <ReauthDialog
        :dialog="reauthDialog"
        @update:password="reauthDialog.password = $event"
        @submit="submitReauth"
        @cancel="cancelReauth"
    />
</template>
