<!-- 桌面的认领页。 -->
<script setup lang="ts">
import IconLine from '../../shell/ui-desktop/IconLine.vue';
import { useSetupPage } from '../core/useSetupPage';

const {
    text,
    regionsText,
    regions,
    form,
    fieldErrors,
    errorMessage,
    submitting,
    stageText,
    submit,
    languages,
    language,
    changeLanguage,
} = useSetupPage();
</script>

<template>
    <n-layout position="absolute" content-style="padding: 64px 24px">
        <n-flex justify="center">
            <n-card :title="text.title" style="max-width: 440px" data-testid="setup-page">
                <template #header-extra>
                    <Icon name="lucide:key-round" size="20" />
                </template>
                <n-form :disabled="submitting" @submit.prevent="submit">
                    <n-flex vertical>
                        <n-text depth="3">{{ text.intro }}</n-text>
                        <n-alert v-if="errorMessage" type="error" :bordered="false" data-testid="form-error">
                            {{ errorMessage }}
                        </n-alert>
                        <!-- 界面语言：初次使用时在这里选，认领时存进服务器。换语言要重新载入页面，所以放在最上面 -->
                        <n-form-item :label="text.language" :feedback="text.languageHint">
                            <n-radio-group
                                :value="language"
                                name="language"
                                data-testid="setup-language"
                                @update:value="changeLanguage"
                            >
                                <n-radio-button v-for="option in languages" :key="option.value" :value="option.value">
                                    {{ option.label }}
                                </n-radio-button>
                            </n-radio-group>
                        </n-form-item>
                        <n-form-item
                            :label="text.setupToken"
                            :validation-status="fieldErrors.setupToken ? 'error' : undefined"
                            :feedback="fieldErrors.setupToken"
                        >
                            <n-input
                                v-model:value="form.setupToken"
                                type="password"
                                show-password-on="click"
                                :placeholder="text.setupTokenPlaceholder"
                                :input-props="{ autocomplete: 'off', name: 'setup-token' }"
                                data-testid="setup-token"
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
                        <n-text depth="3">{{ text.passwordHint }}</n-text>
                        <!-- 存储区域：建好以后改不了，认领之前让人看一眼 -->
                        <n-card v-if="regions" embedded size="small" :bordered="false" data-testid="setup-regions">
                            <n-flex vertical size="small">
                                <n-flex justify="space-between">
                                    <IconLine icon="lucide:database">{{ regionsText.database }}</IconLine>
                                    <n-text data-testid="region-database">{{ regions.database }}</n-text>
                                </n-flex>
                                <n-flex justify="space-between">
                                    <IconLine icon="lucide:paperclip">{{ regionsText.attachments }}</IconLine>
                                    <n-text data-testid="region-attachments">{{ regions.attachments }}</n-text>
                                </n-flex>
                                <n-text depth="3" style="font-size: 12px">
                                    {{ regionsText.hint }}
                                    <n-a :href="regions.helpUrl" target="_blank" rel="noopener noreferrer">{{
                                        regionsText.help
                                    }}</n-a>
                                </n-text>
                            </n-flex>
                        </n-card>
                        <n-button type="primary" block attr-type="submit" :loading="submitting" data-testid="submit">
                            {{ stageText ?? text.submit }}
                        </n-button>
                    </n-flex>
                </n-form>
            </n-card>
        </n-flex>
    </n-layout>
</template>
