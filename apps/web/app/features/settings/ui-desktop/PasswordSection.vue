<!-- 设置 · 安全 · 主密码：修改主密码。修改后其它设备都会被登出。 -->
<script setup lang="ts">
import FormActions from './FormActions.vue';
import { usePasswordSection } from '../core/useSettingsSections';
import SettingsPane from './SettingsPane.vue';

const { text, placeholder, form, fieldErrors, errorMessage, submitting, submit } = usePasswordSection();
</script>

<template>
    <SettingsPane narrow test-id="settings-password">
        <n-text depth="3">{{ text.intro }}</n-text>
        <n-alert v-if="errorMessage" type="error" :bordered="false" data-testid="form-error">
            {{ errorMessage }}
        </n-alert>
        <n-form label-placement="top" :disabled="submitting" @submit.prevent="submit">
            <n-form-item
                :label="text.current"
                :validation-status="fieldErrors.current ? 'error' : undefined"
                :feedback="fieldErrors.current"
            >
                <n-input
                    v-model:value="form.current"
                    type="password"
                    show-password-on="click"
                    :input-props="{ autocomplete: 'current-password', name: 'current-password' }"
                    data-testid="current-password"
                />
            </n-form-item>
            <n-form-item
                :label="text.password"
                :validation-status="fieldErrors.password ? 'error' : undefined"
                :feedback="fieldErrors.password"
            >
                <n-input
                    v-model:value="form.password"
                    type="password"
                    show-password-on="click"
                    :placeholder="placeholder"
                    :input-props="{ autocomplete: 'new-password', name: 'new-password' }"
                    data-testid="new-password"
                />
            </n-form-item>
            <n-form-item
                :label="text.confirm"
                :validation-status="fieldErrors.passwordConfirm ? 'error' : undefined"
                :feedback="fieldErrors.passwordConfirm"
            >
                <n-input
                    v-model:value="form.passwordConfirm"
                    type="password"
                    show-password-on="click"
                    :input-props="{ autocomplete: 'new-password', name: 'new-password-confirm' }"
                    data-testid="new-password-confirm"
                />
            </n-form-item>
            <FormActions>
                <n-button type="primary" attr-type="submit" :loading="submitting" data-testid="password-submit">
                    {{ text.submit }}
                </n-button>
            </FormActions>
        </n-form>
    </SettingsPane>
</template>
