<!--
    移动端的解锁界面：输入二级密码，改用恢复密钥，或者用 Passkey。派生密钥和解密期间按钮上显示进行到哪一步。
    逻辑和桌面是同一份（core/useVaultUnlock.ts）。
-->
<script setup lang="ts">
import PaneAlert from '../../shell/ui-mobile/PaneAlert.vue';
import PaneNote from '../../settings/ui-mobile/PaneNote.vue';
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
    <van-form :disabled="submitting" data-testid="vault-unlock" @submit="submit">
        <PaneAlert v-if="reasonText" tone="info" data-testid="vault-lock-reason">{{ reasonText }}</PaneAlert>
        <van-cell-group inset :title="text.title">
            <van-field
                v-if="form.mode === 'password'"
                v-model="form.password"
                type="password"
                :label="text.password"
                name="vault-password"
                autocomplete="off"
                :error-message="fieldError ?? undefined"
                data-testid="vault-password"
            />
            <van-field
                v-else
                v-model="form.recoveryKey"
                type="textarea"
                rows="3"
                autosize
                :label="text.recoveryKey"
                label-align="top"
                :placeholder="text.recoveryPlaceholder"
                name="vault-recovery-key"
                autocomplete="off"
                autocapitalize="characters"
                :spellcheck="false"
                :error-message="fieldError ?? undefined"
                data-testid="vault-recovery-key"
            />
        </van-cell-group>
        <PaneNote>{{ form.mode === 'password' ? text.intro : text.recoveryIntro }}</PaneNote>
        <PaneAlert v-if="errorMessage" tone="error" data-testid="vault-unlock-error">{{ errorMessage }}</PaneAlert>

        <!-- 两个文字按钮（换一种办法、都找不到了）去掉 Vant 朴素按钮的边框和底色，看起来是链接 -->
        <van-space direction="vertical" fill :size="12" style="padding: 16px">
            <van-button
                round
                block
                type="primary"
                native-type="submit"
                :loading="submitting && method === 'form'"
                :loading-text="stageText ?? undefined"
                :disabled="submitting && method !== 'form'"
                data-testid="vault-unlock-submit"
            >
                {{ text.submit }}
            </van-button>
            <template v-if="canUsePasskey">
                <van-button
                    round
                    block
                    :loading="submitting && method === 'passkey'"
                    :loading-text="stageText ?? undefined"
                    :disabled="submitting && method !== 'passkey'"
                    data-testid="vault-unlock-passkey"
                    @click="unlockWithPasskey"
                >
                    <template #icon><Icon name="lucide:key-round" /></template>
                    {{ text.usePasskey }}
                </van-button>
                <!-- 手机上没有悬停提示：桌面写在提示里的说明放在按钮下面 -->
                <PaneNote style="padding: 0; text-align: center">{{ text.passkeyHint }}</PaneNote>
            </template>
            <van-button
                block
                plain
                type="primary"
                style="border: none; background: transparent"
                :disabled="submitting"
                data-testid="vault-unlock-switch"
                @click="switchMode(form.mode === 'password' ? 'recovery' : 'password')"
            >
                {{ form.mode === 'password' ? text.useRecovery : text.usePassword }}
            </van-button>
            <van-button
                v-if="form.mode === 'recovery'"
                block
                plain
                :disabled="submitting"
                style="border: none; background: transparent; color: var(--van-text-color-3)"
                data-testid="vault-unlock-forgot"
                @click="forgotAll"
            >
                {{ text.forgotAll }}
            </van-button>
        </van-space>
    </van-form>
</template>
