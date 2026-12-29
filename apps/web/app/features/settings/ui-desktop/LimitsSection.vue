<!-- 设置 · 限额：每日预算、保存与同步的节奏、回收站保留期、数据库容量。修改需要再次验证。 -->
<script setup lang="ts">
import SettingsPane from './SettingsPane.vue';
import { SETTINGS_TEXT } from '../core/texts';
import { useLimitsSection } from '../core/useSettingsSections';

const saveText = SETTINGS_TEXT.save;
const { text, loaded, groups, values, saving, save } = useLimitsSection();
</script>

<template>
    <SettingsPane narrow :loading="!loaded" test-id="settings-limits">
        <n-form v-if="loaded" label-placement="top" :disabled="saving" @submit.prevent="save">
            <n-flex vertical :size="24">
                <n-text depth="3">{{ text.intro }}</n-text>
                <n-card v-for="group in groups" :key="group.title" size="small" :title="group.title">
                    <n-form-item
                        v-for="field in group.fields"
                        :key="field.key"
                        :label="field.label"
                        :feedback="field.hint"
                    >
                        <n-input-number
                            v-model:value="values[field.key]"
                            :min="field.min"
                            :max="field.max"
                            :precision="0"
                            :show-button="false"
                            style="width: 100%"
                            :data-testid="`limit-${field.key}`"
                        />
                    </n-form-item>
                </n-card>
                <n-flex>
                    <n-button type="primary" attr-type="submit" :loading="saving" data-testid="limits-save">
                        {{ saveText }}
                    </n-button>
                </n-flex>
            </n-flex>
        </n-form>
    </SettingsPane>
</template>
