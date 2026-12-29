<!-- 移动端 设置 · 限额：每日预算、保存与同步的节奏、回收站保留期、数据库容量。修改需要再次验证。 -->
<script setup lang="ts">
import { SETTINGS_TEXT } from '../core/texts';
import { useLimitsSection } from '../core/useSettingsSections';
import NumberCell from './NumberCell.vue';
import PaneNote from './PaneNote.vue';
import SettingsPane from './SettingsPane.vue';

const { text, loaded, groups, values, saving, save } = useLimitsSection();
</script>

<template>
    <SettingsPane :loading="!loaded" test-id="settings-limits">
        <van-form v-if="loaded" :disabled="saving" @submit="save">
            <PaneNote>{{ text.intro }}</PaneNote>
            <van-cell-group v-for="group in groups" :key="group.title" inset :title="group.title">
                <NumberCell
                    v-for="field in group.fields"
                    :key="field.key"
                    v-model="values[field.key]"
                    :title="field.label"
                    :label="field.hint"
                    :min="field.min"
                    :max="field.max"
                    :disabled="saving"
                    :test-id="`limit-${field.key}`"
                />
            </van-cell-group>
            <van-row justify="center" style="margin-top: 24px">
                <van-col span="22">
                    <van-button
                        round
                        block
                        type="primary"
                        native-type="submit"
                        :loading="saving"
                        data-testid="limits-save"
                    >
                        {{ SETTINGS_TEXT.save }}
                    </van-button>
                </van-col>
            </van-row>
        </van-form>
    </SettingsPane>
</template>
