<!-- 桌面的重置主密码页。 -->
<script setup lang="ts">
import { useRecoverPage } from '../core/useRecoverPage';

const {
    text,
    form,
    fieldErrors,
    errorMessage,
    submitting,
    stageText,
    submit,
    backToLogin,
    turnstileText,
    turnstileRequired,
    turnstileBox,
    turnstileFailed,
} = useRecoverPage();
</script>

<template>
    <n-layout position="absolute" content-style="padding: 64px 24px">
        <n-flex justify="center">
            <n-card :title="text.title" style="max-width: 440px" data-testid="recover-page">
                <template #header-extra>
                    <Icon name="lucide:key-round" size="20" />
                </template>
                <n-form :disabled="submitting" @submit.prevent="submit">
                    <n-flex vertical>
                        <n-text depth="3">{{ text.intro }}</n-text>
                        <n-alert v-if="errorMessage" type="error" :bordered="false" data-testid="form-error">
                            {{ errorMessage }}
                        </n-alert>
                        <n-form-item
                            :label="text.resetToken"
                            :validation-status="fieldErrors.resetToken ? 'error' : undefined"
                            :feedback="fieldErrors.resetToken"
                        >
                            <n-input
                                v-model:value="form.resetToken"
                                type="password"
                                show-password-on="click"
                                :placeholder="text.resetTokenPlaceholder"
                                :input-props="{ autocomplete: 'off', name: 'reset-token' }"
                                data-testid="reset-token"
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
                                :placeholder="text.passwordPlaceholder"
                                :input-props="{ autocomplete: 'new-password', name: 'new-password' }"
                                data-testid="password"
                            />
                        </n-form-item>
                        <n-form-item
                            :label="text.passwordConfirm"
                            :validation-status="fieldErrors.passwordConfirm ? 'error' : undefined"
                            :feedback="fieldErrors.passwordConfirm"
                        >
                            <n-input
                                v-model:value="form.passwordConfirm"
                                type="password"
                                show-password-on="click"
                                :placeholder="text.passwordConfirmPlaceholder"
                                :input-props="{ autocomplete: 'new-password', name: 'new-password-confirm' }"
                                data-testid="password-confirm"
                            />
                        </n-form-item>
                        <n-text depth="3">{{ text.hint }}</n-text>
                        <!-- 人机验证：主人在设置里开启了才有。Cloudflare 的小部件要一个空的元素来挂 -->
                        <n-flex v-show="turnstileRequired" vertical align="center" size="small" data-testid="turnstile">
                            <div ref="turnstileBox" />
                            <n-text v-if="turnstileFailed" type="error">{{ turnstileText.loadFailed }}</n-text>
                        </n-flex>
                        <n-button type="primary" block attr-type="submit" :loading="submitting" data-testid="submit">
                            {{ stageText ?? text.submit }}
                        </n-button>
                        <n-flex justify="center">
                            <n-button text :disabled="submitting" data-testid="back-to-login" @click="backToLogin">
                                {{ text.backToLogin }}
                            </n-button>
                        </n-flex>
                    </n-flex>
                </n-form>
            </n-card>
        </n-flex>
    </n-layout>
</template>
