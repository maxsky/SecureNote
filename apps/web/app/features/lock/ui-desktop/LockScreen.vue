<!-- 桌面的锁屏界面。盖住整个页面；页面上原来的内容由外框藏起来（v-show），解锁后原样回来。 -->
<script setup lang="ts">
import IconLine from '../../shell/ui-desktop/IconLine.vue';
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
    <n-layout position="absolute" content-style="padding: 64px 24px" data-testid="lock-screen">
        <n-flex justify="center">
            <n-card :title="`SecureNote · ${text.title}`" style="max-width: 440px">
                <template #header-extra>
                    <Icon name="lucide:lock" size="20" />
                </template>
                <n-form :disabled="busy !== null" @submit.prevent="submit">
                    <n-flex vertical>
                        <n-text v-if="reasonText" depth="3" data-testid="lock-reason">{{ reasonText }}</n-text>
                        <IconLine icon="lucide:monitor">{{ text.device }}：{{ deviceName }}</IconLine>
                        <IconLine icon="lucide:globe">{{ text.origin }}：{{ origin }}</IconLine>
                        <n-alert v-if="errorMessage" type="error" :bordered="false" data-testid="lock-error">
                            {{ errorMessage }}
                        </n-alert>
                        <n-form-item
                            :label="text.password"
                            :validation-status="fieldError ? 'error' : undefined"
                            :feedback="fieldError ?? undefined"
                        >
                            <n-input
                                v-model:value="form.password"
                                type="password"
                                show-password-on="click"
                                autofocus
                                :input-props="{ autocomplete: 'current-password', name: 'password' }"
                                data-testid="lock-password"
                            />
                        </n-form-item>
                        <n-button
                            type="primary"
                            block
                            attr-type="submit"
                            :loading="busy === 'password'"
                            data-testid="lock-unlock"
                        >
                            {{ busy === 'password' ? text.unlocking : text.unlock }}
                        </n-button>
                        <n-tooltip v-if="passkeyAvailable">
                            <template #trigger>
                                <n-button
                                    block
                                    :loading="busy === 'passkey'"
                                    data-testid="lock-passkey"
                                    @click="unlockWithPasskey"
                                >
                                    <template #icon>
                                        <Icon name="lucide:key-round" />
                                    </template>
                                    {{ text.passkey }}
                                </n-button>
                            </template>
                            {{ text.passkeyHint }}
                        </n-tooltip>
                        <n-flex justify="center">
                            <n-button text :loading="busy === 'logout'" data-testid="lock-logout" @click="logout">
                                {{ text.logout }}
                            </n-button>
                        </n-flex>
                    </n-flex>
                </n-form>
            </n-card>
        </n-flex>
    </n-layout>
</template>
