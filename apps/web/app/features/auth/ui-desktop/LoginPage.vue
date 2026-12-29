<!-- 桌面的登录页。 -->
<script setup lang="ts">
import IconLine from '../../shell/ui-desktop/IconLine.vue';
import { useLoginPage } from '../core/useLoginPage';

const {
    text,
    appTitle,
    origin,
    passkeyText,
    turnstileText,
    turnstileRequired,
    turnstileBox,
    turnstileFailed,
    form,
    fieldErrors,
    errorMessage,
    keptNotice,
    submitting,
    stageText,
    submit,
    openRecover,
    passkeyAvailable,
    passkeyBusy,
    submitPasskey,
} = useLoginPage();
</script>

<template>
    <n-layout position="absolute" content-style="padding: 64px 24px">
        <n-flex justify="center">
            <n-card :title="`${appTitle} · ${text.title}`" style="max-width: 440px" data-testid="login-page">
                <template #header-extra>
                    <Icon name="lucide:lock" size="20" />
                </template>
                <n-form :disabled="submitting" @submit.prevent="submit">
                    <n-flex vertical>
                        <IconLine icon="lucide:globe" data-testid="login-origin">
                            {{ text.origin }}：{{ origin }}
                        </IconLine>
                        <n-text depth="3">{{ text.intro }}</n-text>
                        <!-- 上次登录失效时留在这台设备上、还没存到服务器的笔记 -->
                        <n-alert v-if="keptNotice" type="info" :bordered="false" data-testid="login-kept">
                            {{ keptNotice }}
                        </n-alert>
                        <n-alert v-if="errorMessage" type="error" :bordered="false" data-testid="form-error">
                            {{ errorMessage }}
                        </n-alert>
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
                                :input-props="{ autocomplete: 'current-password', name: 'password' }"
                                data-testid="password"
                            />
                        </n-form-item>
                        <!-- 人机验证：主人在设置里开启了才有。Cloudflare 的小部件要一个空的元素来挂 -->
                        <n-flex v-show="turnstileRequired" vertical align="center" size="small" data-testid="turnstile">
                            <div ref="turnstileBox" />
                            <n-text v-if="turnstileFailed" type="error">{{ turnstileText.loadFailed }}</n-text>
                        </n-flex>
                        <n-button
                            type="primary"
                            block
                            attr-type="submit"
                            :loading="submitting && !passkeyBusy"
                            :disabled="passkeyBusy"
                            data-testid="submit"
                        >
                            {{ stageText ?? text.submit }}
                        </n-button>
                        <n-button
                            v-if="passkeyAvailable"
                            block
                            :loading="passkeyBusy"
                            :disabled="submitting && !passkeyBusy"
                            data-testid="passkey-login"
                            @click="submitPasskey"
                        >
                            <template #icon>
                                <Icon name="lucide:key-round" />
                            </template>
                            {{ passkeyText }}
                        </n-button>
                        <n-flex justify="center">
                            <n-button text :disabled="submitting" data-testid="forgot-password" @click="openRecover">
                                {{ text.forgot }}
                            </n-button>
                        </n-flex>
                    </n-flex>
                </n-form>
            </n-card>
        </n-flex>
    </n-layout>
</template>
