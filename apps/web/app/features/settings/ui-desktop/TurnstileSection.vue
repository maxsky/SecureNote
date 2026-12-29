<!-- 设置 · 安全 · 人机验证：主人自己选择开不开。开启前用填的密钥当场验证一次，对了才保存。 -->
<script setup lang="ts">
import FormActions from './FormActions.vue';
import SettingsPane from './SettingsPane.vue';
import { SHELL_TEXT } from '../../shell/core/texts';
import { useTurnstileSection } from '../core/useTurnstileSection';

const {
    text,
    status,
    loadError,
    reload,
    form,
    testing,
    widgetBox,
    widgetFailed,
    busy,
    error,
    editing,
    startEditing,
    startTest,
    cancelTest,
    disable,
    hostname,
} = useTurnstileSection();
</script>

<template>
    <SettingsPane narrow test-id="settings-turnstile">
        <n-alert v-if="loadError" type="error" :bordered="false">
            <n-flex justify="space-between" align="center">
                {{ loadError }}
                <n-button text type="primary" @click="reload">{{ SHELL_TEXT.retry }}</n-button>
            </n-flex>
        </n-alert>
        <n-text depth="3">{{ text.intro }}</n-text>

        <template v-if="status">
            <n-alert
                :type="status.enabled ? 'success' : 'default'"
                :title="status.enabled ? text.enabledState : text.disabledState"
                :bordered="false"
                data-testid="turnstile-state"
            >
                <n-flex vertical size="small">
                    <span v-if="status.enabled && status.site_key">{{ text.enabledHint(status.site_key) }}</span>
                    <n-flex v-if="status.enabled && !editing">
                        <n-button size="small" data-testid="turnstile-change" @click="startEditing">
                            {{ text.change }}
                        </n-button>
                        <n-button size="small" type="error" ghost data-testid="turnstile-disable" @click="disable">
                            {{ text.disable }}
                        </n-button>
                    </n-flex>
                </n-flex>
            </n-alert>

            <n-card v-if="!status.enabled || editing" size="small" data-testid="turnstile-form">
                <n-flex vertical :size="16">
                    <n-ol>
                        <n-li>{{ text.howTo[0] }}</n-li>
                        <n-li>
                            {{ text.howTo[1] }}<n-text code>{{ hostname }}</n-text>
                        </n-li>
                        <n-li>{{ text.howTo[2] }}</n-li>
                        <n-li>{{ text.howTo[3] }}</n-li>
                    </n-ol>
                    <n-form label-placement="top" :disabled="testing" @submit.prevent="startTest">
                        <n-form-item :label="text.siteKey">
                            <n-input
                                v-model:value="form.siteKey"
                                :input-props="{ autocomplete: 'off', spellcheck: false }"
                                data-testid="turnstile-site-key"
                            />
                        </n-form-item>
                        <n-form-item :label="text.secretKey" :feedback="text.secretHint">
                            <n-input
                                v-model:value="form.secretKey"
                                type="password"
                                show-password-on="click"
                                :input-props="{ autocomplete: 'off' }"
                                data-testid="turnstile-secret-key"
                            />
                        </n-form-item>
                        <FormActions>
                            <n-button type="primary" attr-type="submit" :loading="busy" data-testid="turnstile-test">
                                {{ text.test }}
                            </n-button>
                            <n-button v-if="testing || editing" :disabled="busy" @click="cancelTest">
                                {{ text.cancel }}
                            </n-button>
                        </FormActions>
                    </n-form>
                    <n-flex v-show="testing" vertical size="small" data-testid="turnstile-widget">
                        <n-text depth="3">{{ text.testing }}</n-text>
                        <!-- Cloudflare 的小部件要一个空的元素来挂 -->
                        <div ref="widgetBox" />
                        <n-text v-if="widgetFailed" type="error">{{ text.loadFailed }}</n-text>
                    </n-flex>
                    <n-alert v-if="error" type="error" :bordered="false" data-testid="turnstile-error">
                        {{ error }}
                    </n-alert>
                </n-flex>
            </n-card>
        </template>
        <n-spin v-else-if="!loadError" style="padding: 48px 0" />
    </SettingsPane>
</template>
