<!-- 移动的重置主密码页。 -->
<script setup lang="ts">
import PaneAlert from '../../shell/ui-mobile/PaneAlert.vue';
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
    <van-nav-bar
        :title="text.title"
        :left-text="text.backToLogin"
        left-arrow
        :left-disabled="submitting"
        fixed
        placeholder
        safe-area-inset-top
        data-testid="recover-page"
        @click-left="backToLogin"
    />
    <van-form :disabled="submitting" @submit="submit">
        <!-- 提示条放在 van-space 外面：它按位置给子元素套容器，中间插入或移走一项会让后面的输入框全部重建 -->
        <PaneAlert v-if="errorMessage" tone="error" data-testid="form-error">{{ errorMessage }}</PaneAlert>
        <van-space direction="vertical" fill :size="16">
            <van-cell-group inset :title="text.intro">
                <van-field
                    v-model="form.resetToken"
                    type="password"
                    name="reset-token"
                    autocomplete="off"
                    :label="text.resetToken"
                    :placeholder="text.resetTokenPlaceholder"
                    :error-message="fieldErrors.resetToken"
                    data-testid="reset-token"
                />
                <van-field
                    v-model="form.password"
                    type="password"
                    name="new-password"
                    autocomplete="new-password"
                    :label="text.password"
                    :placeholder="text.passwordPlaceholder"
                    :error-message="fieldErrors.password"
                    data-testid="password"
                />
                <van-field
                    v-model="form.passwordConfirm"
                    type="password"
                    name="new-password-confirm"
                    autocomplete="new-password"
                    :label="text.passwordConfirm"
                    :placeholder="text.passwordConfirmPlaceholder"
                    :error-message="fieldErrors.passwordConfirm"
                    data-testid="password-confirm"
                />
            </van-cell-group>
            <van-cell-group inset :border="false">
                <van-cell :title="text.hint" :border="false" />
            </van-cell-group>
            <!-- 人机验证：主人在设置里开启了才有。Cloudflare 的小部件要一个空的元素来挂 -->
            <van-row v-show="turnstileRequired" justify="center" data-testid="turnstile">
                <div ref="turnstileBox" />
                <van-notice-bar v-if="turnstileFailed" wrapable :scrollable="false" :text="turnstileText.loadFailed" />
            </van-row>
            <van-row justify="center">
                <van-col span="22">
                    <van-button
                        round
                        block
                        type="primary"
                        native-type="submit"
                        :loading="submitting"
                        :loading-text="stageText ?? undefined"
                        data-testid="submit"
                    >
                        {{ text.submit }}
                    </van-button>
                </van-col>
            </van-row>
        </van-space>
    </van-form>
</template>
