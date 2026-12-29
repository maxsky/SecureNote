<!-- 移动端 设置 · 安全 · 主密码：修改主密码。修改后其它设备都会被登出。 -->
<script setup lang="ts">
import { usePasswordSection } from '../core/useSettingsSections';
import PaneAlert from '../../shell/ui-mobile/PaneAlert.vue';
import PaneNote from './PaneNote.vue';
import SettingsPane from './SettingsPane.vue';

const { text, placeholder, form, fieldErrors, errorMessage, submitting, submit } = usePasswordSection();
</script>

<template>
    <SettingsPane test-id="settings-password">
        <PaneNote>{{ text.intro }}</PaneNote>
        <PaneAlert v-if="errorMessage" tone="error" data-testid="form-error">{{ errorMessage }}</PaneAlert>
        <van-form :disabled="submitting" @submit="submit">
            <van-cell-group inset style="margin-top: 12px">
                <van-field
                    v-model="form.current"
                    type="password"
                    name="current-password"
                    autocomplete="current-password"
                    :label="text.current"
                    :error-message="fieldErrors.current"
                    data-testid="current-password"
                />
                <van-field
                    v-model="form.password"
                    type="password"
                    name="new-password"
                    autocomplete="new-password"
                    :label="text.password"
                    :placeholder="placeholder"
                    :error-message="fieldErrors.password"
                    data-testid="new-password"
                />
                <van-field
                    v-model="form.passwordConfirm"
                    type="password"
                    name="new-password-confirm"
                    autocomplete="new-password"
                    :label="text.confirm"
                    :error-message="fieldErrors.passwordConfirm"
                    data-testid="new-password-confirm"
                />
            </van-cell-group>
            <van-row justify="center" style="margin-top: 24px">
                <van-col span="22">
                    <van-button
                        round
                        block
                        type="primary"
                        native-type="submit"
                        :loading="submitting"
                        data-testid="password-submit"
                    >
                        {{ text.submit }}
                    </van-button>
                </van-col>
            </van-row>
        </van-form>
    </SettingsPane>
</template>
