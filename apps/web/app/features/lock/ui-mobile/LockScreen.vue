<!-- 移动的锁屏界面。页面上原来的内容由外框藏起来（v-show），解锁后原样回来。 -->
<script setup lang="ts">
import { useLockScreen } from '../core/useLockScreen';

const {
    text,
    reasonText,
    deviceName,
    origin,
    form,
    fieldError,
    errorMessage,
    busy,
    passkeyAvailable,
    submit,
    unlockWithPasskey,
    logout,
} = useLockScreen();
</script>

<template>
    <van-nav-bar :title="`SecureNote · ${text.title}`" fixed placeholder safe-area-inset-top />
    <!-- 测试标识在表单上：它装着锁屏的全部内容（导航栏固定在顶上，占位的那一块不算） -->
    <van-form :disabled="busy !== null" data-testid="lock-screen" @submit="submit">
        <van-notice-bar
            v-if="errorMessage"
            wrapable
            :scrollable="false"
            color="var(--van-danger-color)"
            background="var(--van-background-2)"
            data-testid="lock-error"
        >
            {{ errorMessage }}
        </van-notice-bar>
        <van-space direction="vertical" fill :size="16">
            <van-cell-group inset>
                <template #title>
                    <span v-if="reasonText" data-testid="lock-reason">{{ reasonText }}</span>
                    <template v-else>{{ text.intro }}</template>
                </template>
                <van-cell :title="text.device" :value="deviceName" />
                <van-cell :title="text.origin" :label="origin" />
            </van-cell-group>
            <van-cell-group inset>
                <van-field
                    v-model="form.password"
                    type="password"
                    name="password"
                    autocomplete="current-password"
                    :label="text.password"
                    :error-message="fieldError ?? undefined"
                    data-testid="lock-password"
                />
            </van-cell-group>
            <van-row justify="center">
                <van-col span="22">
                    <van-button
                        round
                        block
                        type="primary"
                        native-type="submit"
                        :loading="busy === 'password'"
                        :loading-text="text.unlocking"
                        data-testid="lock-unlock"
                    >
                        {{ text.unlock }}
                    </van-button>
                </van-col>
            </van-row>
            <van-row v-if="passkeyAvailable" justify="center">
                <van-col span="22">
                    <van-button
                        round
                        block
                        native-type="button"
                        :loading="busy === 'passkey'"
                        data-testid="lock-passkey"
                        @click="unlockWithPasskey"
                    >
                        {{ text.passkey }}
                    </van-button>
                </van-col>
            </van-row>
            <van-row justify="center">
                <van-button size="small" plain hairline native-type="button" data-testid="lock-logout" @click="logout">
                    {{ text.logout }}
                </van-button>
            </van-row>
        </van-space>
    </van-form>
</template>
