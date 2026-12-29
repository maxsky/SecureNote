<!-- 移动端 设置 · 访问地址：绑定了自己的域名之后，把实例的访问地址改过去。 -->
<script setup lang="ts">
import { useOriginSection } from '../core/useOriginSection';
import PaneAlert from '../../shell/ui-mobile/PaneAlert.vue';
import PaneNote from './PaneNote.vue';
import SettingsPane from './SettingsPane.vue';

const { text, current, input, target, error, busy, submit } = useOriginSection();
</script>

<template>
    <SettingsPane test-id="settings-origin">
        <PaneNote>{{ text.intro }}</PaneNote>
        <van-cell-group inset>
            <van-cell :title="text.current">
                <template #label>
                    <span style="word-break: break-all" data-testid="origin-current">{{ current }}</span>
                </template>
            </van-cell>
        </van-cell-group>

        <van-cell-group inset :title="text.change">
            <van-form :disabled="busy" @submit="submit">
                <van-field
                    v-model="input"
                    :label="text.newOrigin"
                    :placeholder="text.placeholder"
                    name="origin"
                    type="url"
                    autocomplete="off"
                    :spellcheck="false"
                    data-testid="origin-input"
                />
            </van-form>
        </van-cell-group>
        <PaneNote>{{ target ? text.willBe(target) : text.example }}</PaneNote>
        <PaneNote :lines="text.steps" numbered />
        <PaneAlert v-if="error" tone="error" data-testid="origin-error">{{ error }}</PaneAlert>
        <van-row justify="center" style="margin-top: 16px">
            <van-col span="22">
                <van-button round block type="warning" :loading="busy" data-testid="origin-submit" @click="submit">
                    {{ text.confirm }}
                </van-button>
            </van-col>
        </van-row>
    </SettingsPane>
</template>
