<!-- 移动的登录页。 -->
<script setup lang="ts">
import PaneAlert from '../../shell/ui-mobile/PaneAlert.vue';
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
    <van-nav-bar
        :title="`${appTitle} · ${text.title}`"
        fixed
        placeholder
        safe-area-inset-top
        data-testid="login-page"
    />
    <van-form :disabled="submitting" @submit="submit">
        <!-- 提示条放在 van-space 外面：它按位置给子元素套容器，中间插入或移走一项会让后面的输入框全部重建 -->
        <!-- 上次登录失效时留在这台设备上、还没存到服务器的笔记 -->
        <PaneAlert v-if="keptNotice" tone="info" data-testid="login-kept">{{ keptNotice }}</PaneAlert>
        <PaneAlert v-if="errorMessage" tone="error" data-testid="form-error">{{ errorMessage }}</PaneAlert>
        <!-- 第一张卡片没有分组标题，不留上边距就会贴着导航栏 -->
        <van-space direction="vertical" fill :size="16" style="margin-top: 16px">
            <van-cell-group inset>
                <van-cell :title="text.origin" :label="origin" data-testid="login-origin">
                    <template #icon>
                        <Icon name="lucide:globe" style="margin-right: 8px" />
                    </template>
                </van-cell>
            </van-cell-group>
            <van-cell-group inset :title="text.intro">
                <van-field
                    v-model="form.password"
                    type="password"
                    name="password"
                    autocomplete="current-password"
                    :label="text.password"
                    :placeholder="text.passwordPlaceholder"
                    :error-message="fieldErrors.password"
                    data-testid="password"
                />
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
                        :loading="submitting && !passkeyBusy"
                        :disabled="passkeyBusy"
                        :loading-text="stageText ?? undefined"
                        data-testid="submit"
                    >
                        {{ text.submit }}
                    </van-button>
                </van-col>
            </van-row>
            <van-row v-if="passkeyAvailable" justify="center">
                <van-col span="22">
                    <van-button
                        round
                        block
                        native-type="button"
                        :loading="passkeyBusy"
                        :disabled="submitting && !passkeyBusy"
                        data-testid="passkey-login"
                        @click="submitPasskey"
                    >
                        <template #icon>
                            <Icon name="lucide:key-round" />
                        </template>
                        {{ passkeyText }}
                    </van-button>
                </van-col>
            </van-row>
            <!-- 一个链接样子的按钮：Vant 的按钮没有「不带边框」的写法，只能把边框色设成透明 -->
            <van-row justify="center">
                <van-button
                    type="primary"
                    plain
                    size="small"
                    style="border-color: transparent"
                    :disabled="submitting"
                    data-testid="forgot-password"
                    @click="openRecover"
                >
                    {{ text.forgot }}
                </van-button>
            </van-row>
        </van-space>
    </van-form>
</template>
