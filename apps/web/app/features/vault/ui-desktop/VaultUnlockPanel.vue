<!-- 解锁界面：输入二级密码，改用恢复密钥，或者用 Passkey。派生密钥和解密期间按钮上显示进行到哪一步。 -->
<script setup lang="ts">
import { useVaultUnlock } from '../core/useVaultUnlock';

const {
    text,
    form,
    fieldError,
    errorMessage,
    submitting,
    method,
    stageText,
    reasonText,
    switchMode,
    submit,
    canUsePasskey,
    unlockWithPasskey,
    forgotAll,
} = useVaultUnlock();
</script>

<template>
    <n-card :title="text.title" style="max-width: 440px" data-testid="vault-unlock">
        <template #header-extra>
            <Icon name="lucide:lock" size="20" />
        </template>
        <n-form :disabled="submitting" @submit.prevent="submit">
            <n-flex vertical>
                <n-alert v-if="reasonText" type="info" :bordered="false" data-testid="vault-lock-reason">
                    {{ reasonText }}
                </n-alert>
                <n-text depth="3">{{ form.mode === 'password' ? text.intro : text.recoveryIntro }}</n-text>
                <n-alert v-if="errorMessage" type="error" :bordered="false" data-testid="vault-unlock-error">
                    {{ errorMessage }}
                </n-alert>
                <n-form-item
                    v-if="form.mode === 'password'"
                    :label="text.password"
                    :validation-status="fieldError ? 'error' : undefined"
                    :feedback="fieldError ?? undefined"
                >
                    <n-input
                        v-model:value="form.password"
                        type="password"
                        show-password-on="click"
                        autofocus
                        :input-props="{ autocomplete: 'off', name: 'vault-password' }"
                        data-testid="vault-password"
                    />
                </n-form-item>
                <n-form-item
                    v-else
                    :label="text.recoveryKey"
                    :validation-status="fieldError ? 'error' : undefined"
                    :feedback="fieldError ?? undefined"
                >
                    <n-input
                        v-model:value="form.recoveryKey"
                        type="textarea"
                        :autosize="{ minRows: 3, maxRows: 4 }"
                        :placeholder="text.recoveryPlaceholder"
                        :input-props="{ autocomplete: 'off', name: 'vault-recovery-key', spellcheck: false }"
                        data-testid="vault-recovery-key"
                    />
                </n-form-item>
                <n-button
                    type="primary"
                    block
                    attr-type="submit"
                    :loading="submitting && method === 'form'"
                    :disabled="submitting && method !== 'form'"
                    data-testid="vault-unlock-submit"
                >
                    {{ (method === 'form' ? stageText : null) ?? text.submit }}
                </n-button>
                <n-tooltip v-if="canUsePasskey" :width="260">
                    <template #trigger>
                        <n-button
                            block
                            :loading="submitting && method === 'passkey'"
                            :disabled="submitting && method !== 'passkey'"
                            data-testid="vault-unlock-passkey"
                            @click="unlockWithPasskey"
                        >
                            <template #icon>
                                <Icon name="lucide:key-round" />
                            </template>
                            {{ (method === 'passkey' ? stageText : null) ?? text.usePasskey }}
                        </n-button>
                    </template>
                    {{ text.passkeyHint }}
                </n-tooltip>
                <n-flex justify="center">
                    <n-button
                        text
                        :disabled="submitting"
                        data-testid="vault-unlock-switch"
                        @click="switchMode(form.mode === 'password' ? 'recovery' : 'password')"
                    >
                        {{ form.mode === 'password' ? text.useRecovery : text.usePassword }}
                    </n-button>
                </n-flex>
                <n-flex v-if="form.mode === 'recovery'" justify="center">
                    <n-button text :disabled="submitting" data-testid="vault-unlock-forgot" @click="forgotAll">
                        <n-text depth="3">{{ text.forgotAll }}</n-text>
                    </n-button>
                </n-flex>
            </n-flex>
        </n-form>
    </n-card>
</template>
