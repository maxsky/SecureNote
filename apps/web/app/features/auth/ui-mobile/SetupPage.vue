<!-- 移动的认领页。 -->
<script setup lang="ts">
import PaneAlert from '../../shell/ui-mobile/PaneAlert.vue';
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
const openRegionHelp = () => window.open(regions?.helpUrl, '_blank', 'noopener,noreferrer');
</script>

<template>
    <van-nav-bar :title="text.title" fixed placeholder safe-area-inset-top data-testid="setup-page" />
    <van-form :disabled="submitting" @submit="submit">
        <!-- 提示条放在 van-space 外面：它按位置给子元素套容器，中间插入或移走一项会让后面的输入框全部重建 -->
        <PaneAlert v-if="errorMessage" tone="error" data-testid="form-error">{{ errorMessage }}</PaneAlert>
        <van-space direction="vertical" fill :size="16">
            <!-- 界面语言：初次使用时在这里选，认领时存进服务器。换语言要重新载入页面，所以放在最上面 -->
            <van-cell-group inset :title="text.language">
                <van-cell center :label="text.languageHint">
                    <template #title>
                        <van-radio-group
                            :model-value="language"
                            direction="horizontal"
                            data-testid="setup-language"
                            @update:model-value="changeLanguage"
                        >
                            <van-radio v-for="option in languages" :key="option.value" :name="option.value">
                                {{ option.label }}
                            </van-radio>
                        </van-radio-group>
                    </template>
                </van-cell>
            </van-cell-group>
            <van-cell-group inset :title="text.intro">
                <van-field
                    v-model="form.setupToken"
                    type="password"
                    name="setup-token"
                    autocomplete="off"
                    :label="text.setupToken"
                    :placeholder="text.setupTokenPlaceholder"
                    :error-message="fieldErrors.setupToken"
                    data-testid="setup-token"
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
                <van-cell :title="text.passwordHint" :border="false" />
            </van-cell-group>
            <!-- 存储区域：建好以后改不了，认领之前让人看一眼。帮助在新标签页里打开，不离开认领页 -->
            <van-cell-group v-if="regions" inset data-testid="setup-regions">
                <van-cell :title="regionsText.database" :value="regions.database" data-testid="region-database">
                    <template #icon>
                        <Icon name="lucide:database" style="margin-right: 8px" />
                    </template>
                </van-cell>
                <van-cell
                    :title="regionsText.attachments"
                    :value="regions.attachments"
                    data-testid="region-attachments"
                >
                    <template #icon>
                        <Icon name="lucide:paperclip" style="margin-right: 8px" />
                    </template>
                </van-cell>
                <van-cell :title="regionsText.help" :label="regionsText.hint" is-link center @click="openRegionHelp" />
            </van-cell-group>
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
