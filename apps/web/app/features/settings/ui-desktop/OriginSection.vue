<!-- 设置 · 访问地址：绑定了自己的域名之后，把实例的访问地址改过去。 -->
<script setup lang="ts">
import FormActions from './FormActions.vue';
import SettingsPane from './SettingsPane.vue';
import { useOriginSection } from '../core/useOriginSection';

const { text, current, input, target, error, busy, submit } = useOriginSection();
</script>

<template>
    <SettingsPane narrow test-id="settings-origin">
        <n-text depth="3">{{ text.intro }}</n-text>
        <n-alert type="info" :bordered="false" :title="text.current">
            <n-text code data-testid="origin-current">{{ current }}</n-text>
        </n-alert>
        <n-card size="small" :title="text.change">
            <n-flex vertical :size="16">
                <n-ol>
                    <n-li v-for="step in text.steps" :key="step">{{ step }}</n-li>
                </n-ol>
                <n-form label-placement="top" :disabled="busy" @submit.prevent="submit">
                    <n-form-item :label="text.newOrigin" :feedback="target ? text.willBe(target) : text.example">
                        <n-input
                            v-model:value="input"
                            :placeholder="text.placeholder"
                            :input-props="{ autocomplete: 'off', spellcheck: false }"
                            data-testid="origin-input"
                        />
                    </n-form-item>
                    <FormActions>
                        <n-button type="warning" attr-type="submit" :loading="busy" data-testid="origin-submit">
                            {{ text.confirm }}
                        </n-button>
                    </FormActions>
                </n-form>
                <n-alert v-if="error" type="error" :bordered="false" data-testid="origin-error">{{ error }}</n-alert>
            </n-flex>
        </n-card>
    </SettingsPane>
</template>
